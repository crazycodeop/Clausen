# Technical Approach & Feasibility Analysis

**Document Status:** Phase 0 Baseline  
**Purpose:** Evaluates stack compatibility, verifies real-world free-tier infrastructure limits, documents technical risks, and defines practical engineering mitigations.

---

## 1. Verified Technology Stack

The requested technology stack has been evaluated for stability, ecosystem maturity, license compatibility (open-source), and zero-cost hosting fit:

| Layer | Technology | Target Baseline | Rationale & Notes |
| :--- | :--- | :--- | :--- |
| **Frontend Core** | Next.js (App Router) + React + JavaScript | Next.js 16.x (App Router, Turbopack), React 19.x | Full SSR/SSG Metadata API, OpenGraph, `sitemap.js`, `robots.js`, and structured JSON-LD for public SEO pages (`(marketing)`), combined with `'use client'` workspace views. Uses JavaScript (`jsconfig.json`) + JSDoc for rapid iteration without TS overhead. |
| **Styling & UI** | Tailwind CSS + Radix UI | Tailwind CSS 4.x (`@tailwindcss/postcss`), Radix Primitives | Accessible headless primitives (Dialog, Popover, Dropdown, Tabs, Command/Combobox) paired with custom design tokens for Linear/Notion-grade polish. |
| **Routing & Data Fetching** | Next.js App Router + TanStack Query | Next.js Navigation, TanStack Query v5 | File-system App Router (`(marketing)`, `(auth)`, `(app)`) for SEO + declarative client-state caching, optimistic updates, skeleton states, and pagination in workspace views. |
| **Editors & Viewers** | TipTap + PDF.js | TipTap 3.x (ProseMirror), `pdfjs-dist` | Loaded inside `'use client'` + `next/dynamic(..., { ssr: false })` boundaries to prevent SSR `window`/`DOMMatrix` errors. |
| **Workflow Canvas** | React Flow (`@xyflow/react`) | Latest `@xyflow/react` | MIT-licensed node-edge visual workflow builder; lightweight, customizable nodes, works seamlessly in React JS. |
| **Backend API** | Python + FastAPI + Pydantic v2 | Python 3.12/3.13 (Docker), FastAPI 0.115+/0.167+, Pydantic 2.x | High-throughput async/sync API, OpenAPI schema generation, strict request/response validation. *(Note: Docker runtime pinned to Python 3.12 or 3.13 for broad wheel availability across `python-docx`, `lxml`, `cryptography`, `celery`, and `pytesseract`—avoiding bleeding-edge 3.14 wheel gaps).* |
| **ORM & Migrations** | SQLAlchemy 2.0 + Alembic | SQLAlchemy 2.0/2.1 (`asyncio` + `psycopg` v3), Alembic | Type-safe mapped columns, async DB access with `psycopg` (supports both sync Celery and async FastAPI cleanly), deterministic migrations. |
| **Database & Search** | PostgreSQL 16+ + `pgvector` | PostgreSQL 16/17 + `pgvector` | Relational integrity, composite FKs, Row-Level Security (RLS), `tsvector` full-text search, and `pgvector` HNSW/IVFFlat vector search in one engine. |
| **Cache & Queue** | Redis + Celery | Redis 7 / Upstash Redis, Celery 5.x | Rate limiting, short-lived state/locks, Celery broker & task execution locally/VPS; paired with DB-backed outbox & job queue for serverless/free-tier resilience. |
| **Object Storage** | S3-Compatible (`boto3`) | MinIO (local) / Cloudflare R2 (hosted) | Zero egress fees on R2; presigned PUT/GET URLs keep large documents off API container memory. |
| **Document Processing** | `pypdf`, `python-docx`, `docxtpl`, Tesseract, LibreOffice | System packages in Docker worker | Clean extraction, DOCX template rendering, OCR, and DOCX->PDF conversion. |
| **AI Providers** | `httpx` OpenAI-compatible client + Groq | Groq API + pluggable Embedding/LLM adapters | Zero vendor lock-in; raw `httpx` or official lightweight SDK behind `AIProviderAdapter`. |
| **Testing** | Pytest, Vitest, React Testing Library, Playwright | Latest stable | Full backend, frontend, tenant isolation, and E2E coverage. |

---

## 2. Verified Free-Tier Infrastructure Constraints (2026 Research)

Researching the official limits of the target free-tier providers surfaced **critical architectural constraints** that directly shape our design:

| Provider | Free-Tier Limits (Verified) | Critical Constraints & Impact on Design |
| :--- | :--- | :--- |
| **Cloudflare Pages / Workers (`@opennextjs/cloudflare`)** | Pages: $0/mo unlimited static assets. Workers Free: **3 MiB gzipped bundle limit**, **10 ms CPU/invocation**, 100k req/day. | Next.js SEO marketing pages pre-rendered via SSG/R2 cache interception (`< 10 ms` CPU); heavy client libraries (`pdfjs-dist`, TipTap, `@xyflow/react`) kept strictly client-side (`ssr: false`) to stay within the 3 MiB Worker bundle limit. *(Note: Vercel Hobby free tier prohibits commercial SaaS use).* |
| **Cloudflare R2** | $0 egress fees; **10 GB-month storage**; 1M Class A ops (writes/lists)/mo; 10M Class B ops (reads)/mo. | Generous for dev/testing. Requires per-org storage quota enforcement and cleaning up orphaned uploads/unconfirmed presigned drafts. |
| **Neon PostgreSQL** | $0/mo; **1 GB storage/project**; **100 CU-hours/mo** (up to 2 CU); **auto-suspends after 5 min idle**; 10 branches; **native `pgvector` included free**. | 1 GB cap means we **must not store raw binary files or huge redundant text blobs unnecessarily**, and vector embeddings must be dimension-efficient (e.g., 768 dims or `halfvec` if supported, with HNSW index memory awareness). Cold wake takes ~500ms-1.5s. Connection pooling (`-pooler`) uses PgBouncer transaction mode -> **requires `SET LOCAL` inside transactions for RLS**. |
| **Render (Web Service)** | $0/mo; **512 MB RAM**; shared fractional CPU; 750 instance hrs/mo; **spins down after 15 min idle (50-60s cold start)**; **NO free background workers** ($7/mo min); **free Postgres expires after 30 days**. | **Huge findings:** (1) Never use Render's 30-day Postgres—always use Neon. (2) **512 MB RAM** cannot host PyTorch/local embedding models or heavy concurrent LibreOffice + Tesseract conversions without OOM kills. (3) **No free Celery worker** means hosted zero-cost mode cannot rely on a persistently running Celery daemon! |
| **Upstash Redis** | $0/mo; **250 MB storage**; **500,000 commands/mo**; 10 GB bandwidth/mo; TLS (`rediss://`). | **Critical warning:** Celery's default broker polling (`BRPOP` / heartbeats / gossip / fanout) can burn **hundreds of thousands to millions of Redis commands per day** even when idle! In hosted free mode, Celery must NOT poll Upstash continuously. Use Upstash strictly for rate-limiting, short-lived caching/ephemeral tokens, and optional low-polling queues—backed by PostgreSQL Outbox/Job tables. |
| **Resend / Brevo** | Resend: **3,000 emails/mo, 100/day**, 3 domains. Brevo: **300 emails/day** (~9,000/mo), Brevo branding on free tier. | Burst notifications (e.g., sending 150 renewal alerts at once) will hit the 100/day or 300/day cap. Requires a **dual-provider email adapter** (Resend primary + Brevo fallback or selectable) and **daily rate-aware outbox batching** with graceful deferral instead of losing emails. |
| **Groq API** | Free tier per-model limits: typically **10–30 RPM**, **100–1,000 RPD**, **8,000 TPM**, **200,000 TPD** (e.g., `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `qwen/qwen3.8-27b`; varies in console). **No native `/embeddings` endpoint on Groq.** | **Two major impacts:** (1) **8,000 TPM ceiling** means sending an entire 40-page contract in one prompt immediately fails with HTTP `429`! We MUST chunk documents cleanly (~1,500–2,500 tokens/chunk), run map-reduce / progressive extraction with token-budget throttling, and cache results. (2) **Groq has no embeddings API**—so semantic RAG requires an independent `EmbeddingProvider` interface (e.g., Gemini `text-embedding-004` / HF Inference / OpenAI-compatible) plus **hybrid lexical (`tsvector`) fallback** when no embedding provider is configured! |
| **Cloudflare Workers (Cron)** | $0/mo; **5 Cron Triggers/account**; **10 ms CPU time/invocation**; 100k req/day; no automatic retries. | Great for lightweight authenticated HTTP pings (e.g., every 15 mins to drain outbox/due renewals), provided the Render endpoint executes bounded, fast batches and returns `202 Accepted` or completes within HTTP timeout without blocking Worker CPU. |

---

## 3. Top Technical Risks & Architectural Mitigations

### Risk 1: Background Execution on Zero-Cost Hosting (No Free Render Worker + Upstash Command Cap)
- **Risk:** A traditional Celery + Redis architecture breaks on a $0 hosted setup because Render charges $7/mo minimum for background workers and Celery idle polling exhausts Upstash's 500k commands/month limit.
- **Mitigation (Dual-Mode Job Execution):**
  - Introduce a unified `JobDispatcher` abstraction backed by PostgreSQL tables (`outbox_events` and `background_jobs`).
  - **Mode A (`celery` — Local Docker / Paid Production):** API commits domain changes + `background_jobs`/`outbox_events` in the same DB transaction, then enqueues a Celery task ID to Redis. Dedicated Celery workers + Celery Beat process heavy OCR, LibreOffice PDF conversion, AI pipelines, and scheduled renewals.
  - **Mode B (`hosted_light` — $0 Render Free Tier):** API commits jobs to PostgreSQL. Lightweight immediate work (e.g., sending a single verification email) runs via FastAPI `BackgroundTasks` after response, while scheduled/queued jobs and retries are drained in small bounded batches by an authenticated internal endpoint (`POST /api/v1/internal/jobs/drain` protected by HMAC/bearer secret) triggered by a Cloudflare Worker Cron Trigger, or inline on-demand when needed. Heavy CPU/RAM tasks (large OCR / LibreOffice) check `RUNTIME_CAPABILITIES` and either queue for an external worker or fail gracefully with a clear `"Heavy document processing requires worker runtime"` status rather than OOM-crashing the 512 MB API container.

### Risk 2: Groq Free-Tier 8,000 TPM Limit & Missing Embeddings Endpoint
- **Risk:** Large contracts (10k–50k tokens) cannot fit in a single 8k TPM Groq free-tier request, and Groq does not host embedding models.
- **Mitigation:**
  - Strict separation of `LLMProvider` (default: Groq) and `EmbeddingProvider` (configurable OpenAI-compatible, Gemini free tier, HuggingFace Inference, or optional local ONNX in full Docker mode).
  - **Token-Budgeted Chunking & Map-Reduce Pipeline:** Extract text per page, split into ~1,500-token overlapping chunks, pace chunk requests via Redis/DB token-bucket rate limiter, and aggregate section summaries before final structured extraction.
  - **Hybrid RAG Search:** Combine PostgreSQL `tsvector` full-text search with `pgvector` cosine similarity using Reciprocal Rank Fusion (RRF). If embedding quota is exhausted or unconfigured, search automatically falls back to `tsvector` + keyword matching so AI Q&A never completely breaks.

### Risk 3: Render 512 MB Memory Limit with Document Processing
- **Risk:** Loading LibreOffice headless (`soffice`), Tesseract OCR on 50-page PDFs, or large file uploads into API memory will cause `OOMKilled` crashes on Render's 512 MB instance.
- **Mitigation:**
  - **Presigned Direct Uploads/Downloads:** Browsers upload and download directly to/from MinIO or Cloudflare R2 via presigned URLs. API memory never buffers large binaries.
  - **Streaming & Page-Bounded Processing:** PDF text extraction (`pypdf`) streams page-by-page; OCR/LibreOffice run in isolated subprocesses with hard file-size/page limits and `RLIMIT_AS` memory bounds, or run exclusively in the dedicated Docker `worker` service (`worker` profile).

### Risk 4: Neon PgBouncer Transaction Pooling vs. PostgreSQL RLS
- **Risk:** Neon's pooled connection string (`-pooler`) uses PgBouncer in **transaction pooling mode**. Session-level `SET app.current_organization_id` leaks across tenants or fails!
- **Mitigation:**
  - Always set tenant context inside an active database transaction using `SELECT set_config('app.current_organization_id', :org_id, true)` (`is_local=true`, equivalent to `SET LOCAL`), and pair RLS with mandatory SQLAlchemy query scoping + composite `(organization_id, id)` foreign keys.

### Risk 5: Multi-Tenant Data Leakage & Privilege Escalation
- **Risk:** Client-supplied `organization_id` headers/payloads, un-scoped background tasks, or stale permissions in JWTs.
- **Mitigation:**
  - Never trust client-supplied `organization_id` for authorization—resolve membership server-side from the authenticated user and route/header workspace selector verified against `organization_memberships`.
  - Keep JWT access tokens short-lived (15 min) with `token_version` / session validation on sensitive endpoints, and resolve live RBAC permissions from DB/cache per request.

### Risk 6: TipTap / DOCX Redlining Complexity
- **Risk:** Building full Microsoft Word Track Changes binary `.docx` XML manipulation from scratch is notoriously fragile and delays core CLM value.
- **Mitigation:**
  - Use **TipTap** for rich structured authoring/templates and web-based version comparison (ProseMirror / `diff-match-patch` structured text diff + anchored document annotations/comments), while using **`docxtpl` + LibreOffice** for clean `.docx` generation and `.pdf` rendering. Preserve uploaded `.docx` binaries verbatim in object storage as immutable document versions.

---

## 4. Key Architectural Decisions Summary

1. **Modular Monolith over Microservices:** Single FastAPI codebase organized by strict domain modules (`app/modules/*`), keeping transactional integrity, testing simplicity, and zero-cost single-container deployment intact.
2. **Dual-Mode Async Execution:** Celery + Redis in local Docker/production, backed by PostgreSQL Transactional Outbox + `background_jobs` so hosted free-tier mode degrades cleanly without silent job loss.
3. **Flexible Status vs. Legal Event Separation:** Business lifecycle statuses are user-configurable and reversible; approvals, signatures, and audit logs remain append-only immutable records.
4. **JavaScript Frontend with Next.js App Router:** Next.js 16 (JavaScript) + React 19 + Tailwind v4 + Radix UI + TanStack Query—delivering SSR/SSG SEO for public pages and fast client-interactive workspaces behind clean `'use client'` boundaries.
5. **Composite Tenant Keys + `SET LOCAL` RLS:** Defense-in-depth multi-tenancy enforced by both application repositories and PostgreSQL constraints.
