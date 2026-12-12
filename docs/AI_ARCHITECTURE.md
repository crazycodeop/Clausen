# AI Contract Intelligence & RAG Architecture

**Document Status:** Phase 0 Baseline  
**Module:** `backend/app/modules/ai`, `backend/app/integrations/ai_providers`  
**Core Mandate:** Provider-agnostic, free-tier resilient (Groq default), human-verified, source-cited, zero hardcoded model names.

---

## 1. Provider Abstraction & Model Configuration

Because **Groq provides ultra-fast OpenAI-compatible LLM inference but does NOT natively host text embedding models**, our AI layer splits inference into two independent protocols:

```python
class LLMProviderAdapter(Protocol):
    async def chat_completion(
        self,
        messages: list[dict],
        model: str,
        response_schema: dict | None = None,
        temperature: float = 0.1,
        max_tokens: int = 2048,
    ) -> LLMResponse: ...

class EmbeddingProviderAdapter(Protocol):
    async def embed_texts(self, texts: list[str], model: str) -> list[list[float]]: ...
```

- **Default Platform LLM Config (via env vars, overridable per org in `ai_configurations`):**
  - `AI_DEFAULT_LLM_PROVIDER=groq`
  - `AI_DEFAULT_CHAT_MODEL` / `AI_DEFAULT_EXTRACTION_MODEL` configurable via settings/DB (never hardcoded in domain services).
  - Live model discovery supported via `GET /openai/v1/models` on OpenAI-compatible endpoints.
- **Embedding Config:**
  - Pluggable (`gemini`, `huggingface`, `openai_compat`, or `local_fastembed` in Docker worker mode with >=2 GB RAM; disabled on 512 MB Render free tier unless external API configured).

---

## 2. Token-Budgeted Processing for Free-Tier Limits

Groq's free tier enforces strict per-model limits (~**8,000 TPM sliding window**, 10–30 RPM, 100–1,000 RPD). Sending an unchunked 30-page MSA (20,000+ tokens) in one call will immediately fail with `429 Too Many Requests`.

### Mitigations Built Into `AIRateLimitCoordinator`
1. **Page-Aware Chunking:** Documents are segmented into `1,200–1,800` token chunks (`150` token overlap) respecting paragraph/heading boundaries and tracking exact `page_number` metadata.
2. **Sliding-Window Token Pacer:** Before dispatching a chunk call, the coordinator estimates input tokens + `max_tokens` against a Redis/DB sliding-window counter (`TPM` & `RPM` budget). If budget is tight, tasks pause/re-queue with jitter rather than hammering `429`.
3. **Map-Reduce Extraction & Summarization:**
   - **Map step:** Extract candidate entities/clauses/risks per chunk or 2-chunk window (`~3,000` tokens total per call).
   - **Reduce step:** Merge and deduplicate extracted JSON candidates into the final structured `ai_tasks.result_payload`.
4. **Graceful Quota Degradation:**
   - On `429` or exhausted monthly `ai_configurations.monthly_token_budget`: return `status = 'rate_limited'` with `retry_after_seconds`, display clear non-blocking banner in UI ("AI rate limit reached; queued for retry or try again in ~60s"), and keep manual contract workflows 100% functional.

---

## 3. Hybrid RAG Pipeline (`pgvector` + `tsvector`)

```mermaid
flowchart LR
    Query["User Question (Contract or Repo Scope)"]
    Embed["Embedding Adapter (if configured)"]
    Vector["pgvector HNSW Cosine Top-20\n(WHERE organization_id = :org)"]
    Lexical["PostgreSQL tsvector BM25/Rank Top-20\n(WHERE organization_id = :org)"]
    RRF["Reciprocal Rank Fusion (RRF) + Top-6 Rerank"]
    Prompt["Grounded Prompt with [Doc:Page] Tags"]
    LLM["LLM Provider (Groq / OpenAI-compat)"]
    Answer["Answer + Verified Page/Chunk Citations"]

    Query --> Embed --> Vector --> RRF
    Query --> Lexical --> RRF
    RRF --> Prompt --> LLM --> Answer
```

- **Why Hybrid Search?**
  1. Legal queries often contain exact clause IDs, defined terms, GSTINs, or statutory references where lexical `tsvector` beats pure semantic vectors.
  2. If an organization has not configured an embedding provider (or hits embedding API quota), Hybrid Search seamlessly degrades to **Lexical + Section-Heading RAG** without breaking Q&A!
- **pgvector Index Tuning:**
  - `document_embeddings.embedding` standardized at `VECTOR(768)` with `hnsw (embedding vector_cosine_ops)` and `pgvector` iterative scans enabled (`SET LOCAL hnsw.iterative_scan = strict_order;` on `pgvector >= 0.8/1.0`) so `WHERE organization_id = :org` never under-returns results in multi-tenant tables.

---

## 4. Core AI Capabilities & Human Verification

1. **Structured Contract Extraction (`extract_metadata`):**
   - Extracts title, contract number, parties, counterparties, effective/expiry/renewal dates, value, currency, governing law, renewal terms, and key obligations using JSON-schema-constrained structured output.
   - **Human-in-the-Loop Rule:** AI output NEVER silently overwrites existing contract metadata. Results sit in `ai_tasks.result_payload` (`verification_status = 'unreviewed'`) and appear in a side-by-side **Review & Apply Suggestions** drawer where users accept/reject individual fields.
2. **Contract Analysis & Comparison:**
   - Executive summary, clause classification, missing standard clause detection, risk severity tagging, and semantic comparison across versions or against templates.
3. **AI Drafting & Clause Rewriting:**
   - Drafts full agreements from briefs + org clause library context, rewrites clauses (e.g., "Make Mutual", "Limit Liability to 12 Months Fees"), and drafts amendment language.
4. **AI Playbooks:**
   - Evaluates uploaded/draft contracts rule-by-rule against `ai_playbook_rules` (`preferred_position`, `fallback_position`, `severity`), producing grounded `pass | warn | fail` findings with exact contract quote, page citation, and suggested redline text.
5. **Prompt Versioning & Usage Telemetry:**
   - Every system/task prompt is versioned in `ai_prompts` (`prompt_key`, `version`). Every execution logs `provider_used`, `model_used`, `prompt_version`, `input_tokens`, and `output_tokens` on `ai_tasks` and increments `ai_configurations.tokens_used_current_month`.
