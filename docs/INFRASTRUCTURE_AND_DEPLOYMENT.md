# Infrastructure, Free-Tier Constraints & Deployment Plan

**Document Status:** Phase 0 Baseline  
**Target Budget:** **$0 / month** for initial development, staging, and hosted testing—with seamless local parity via Docker Compose.

---

## 1. Local Development Environment (Docker Compose)

Local development runs the **complete `full` runtime** with zero cloud dependencies:

```yaml
# Planned compose services (Phase 1)
services:
  postgres:    # pgvector/pgvector:pg16 (port 5432, persistent volume)
  redis:       # redis:7-alpine (port 6379)
  minio:       # rustfs/rustfs (S3-compatible API :9000, Web Console :9001) + boto3 bucket init
  mailpit:     # axllent/mailpit (local SMTP :1025 + Web UI :8025 for testing emails!)
  api:         # FastAPI + Uvicorn (--reload, port 8000)
  worker:      # Celery Worker + Tesseract + LibreOffice + pypdf
  beat:        # Celery Beat (scheduled renewal/outbox/cleanup tasks)
  frontend:    # Node 22 + Next.js dev server (port 3000)
```

### Local Toolchain Notes (Verified on Host)
- Host has **Docker 29.10.2**, **Git 2.53.0**, and **Python 3.14.4**; `node`/`npm` is not globally installed on host PATH.
- Running `frontend`, `api`, and `worker` inside Docker Compose guarantees identical Node 22 LTS and Python 3.12/3.13 environments for all contributors without host dependency conflicts (while still supporting native host `.venv` + `pytest` when preferred).

---

## 2. Zero-Cost Hosted Architecture ($0 / Month)

| Component | Provider | Verified Free-Tier Limits | Configuration Strategy |
| :--- | :--- | :--- | :--- |
| **Frontend (Next.js App Router)** | **Cloudflare Workers (`@opennextjs/cloudflare`)** *(or Cloudflare Pages SSG)* | Workers Free: **3 MiB gzipped bundle**, **10 ms CPU/req**, 100k req/day. Pages: unlimited static assets, 500 builds/mo. | Prerender `(marketing)` SEO pages via SSG + R2 cache interception (`< 10 ms` CPU); keep `pdfjs-dist`, TipTap, and `@xyflow/react` strictly client-side (`ssr: false`) to stay under the 3 MiB Worker bundle limit. *(Alternatively, use `output: 'standalone'` on Render/Docker, or `output: 'export'` on Cloudflare Pages if dynamic SSR is unneeded).* **Note:** Vercel Hobby free tier prohibits commercial SaaS use. |
| **Backend API** | **Render Web Service** | 512 MB RAM, 750 hrs/mo, **sleeps after 15 min idle (50-60s cold start)**, **NO free workers** | `RUNTIME_MODE=hosted_light`. Bounded connection pool (`pool_size=5`), capped Argon2 concurrency, heavy OCR/LibreOffice disabled (`CAPABILITY_HEAVY_DOC_PROCESSING=false`). |
| **PostgreSQL + Vector** | **Neon** | 1 GB storage, 100 CU-hrs/mo, scales to zero after 5 min, native `pgvector` | Use pooled `-pooler` URL with `psycopg` + `SET LOCAL` RLS; clean up transient job/log rows periodically to stay well under 1 GB. |
| **Object Storage** | **Cloudflare R2** | 10 GB-mo storage, $0 egress, 1M Class A / 10M Class B ops/mo | CORS configured for the hosted Next.js origin so browser presigned PUT/GET works directly. |
| **Redis** | **Upstash** | 250 MB storage, 500,000 commands/mo, 10 GB bandwidth | Used strictly for rate limiting, OAuth state, and short-TTL caches—**NEVER for idle Celery polling** in free hosted mode. |
| **Scheduled Tasks** | **Cloudflare Workers** | 5 Cron Triggers/account, 100k req/day, 10 ms CPU/invocation | Single Worker script on `*/10 * * * *` (and daily renewal sweep) calling `POST https://<api>/api/v1/internal/jobs/drain` with `X-Internal-Cron-Signature` HMAC header. |
| **Email** | **Resend + Brevo** | Resend: 100/day, 3,000/mo. Brevo: 300/day (~9k/mo) | Resend primary (clean API, zero provider branding); Brevo secondary failover if daily limit reached. |
| **AI Inference** | **Groq API** | Free tier ~8,000 TPM, 10–30 RPM, 100–1,000 RPD; no embeddings | Map-reduce chunking + token-bucket pacing + optional external free embedding API + `tsvector` hybrid fallback. |

---

## 3. Explicit Free-Tier Operational Warnings

1. **Cold Starts:** Render Free spins down after 15 minutes of inactivity (~50s wake-up). The frontend `apiClient` displays a helpful *"Waking up workspace server..."* status if an initial ping takes >4 seconds, and retries idempotent `GET` requests cleanly.
2. **Never Store Data on Render Free DB:** Render's free PostgreSQL expires after 30 days. All persistent hosted testing uses **Neon** exclusively.
3. **Cron Limitations:** Cloudflare Workers Cron Triggers have a 10 ms CPU cap (network wait time waiting for `fetch()` doesn't count as CPU, though long responses risk subrequest limits) and no built-in retries. Therefore `/internal/jobs/drain` processes a small bounded batch (e.g., max 10 outbox items / 2 docs per tick) in `< 5` seconds and returns JSON telemetry.
4. **Upgrade Path to Production ($15–$50/mo):** Moving from zero-cost testing to commercial production simply requires flipping `RUNTIME_MODE=full`: deploy the exact same Docker image as a Render Starter Web ($7/mo) + Celery Worker ($7/mo), upgrade Neon Launch & Upstash Pay-As-You-Go—**zero code rewrite required**.

---

## 4. Phase 14 Deployment Blueprints & Runbooks (Implemented)

- **Render Web API Blueprint:** [render.yaml](../render.yaml) — configures `pactforge-clm-api` using `backend/Dockerfile` in `RUNTIME_MODE=hosted_light` with `CAPABILITY_HEAVY_DOC_PROCESSING=false`, automatic `alembic upgrade head`, and `/api/v1/health/ready` readiness probing.
- **Cloudflare Frontend Worker Config:** [frontend/wrangler.jsonc](../frontend/wrangler.jsonc) — configures `@opennextjs/cloudflare` deployment with `nodejs_compat`, static asset binding, and `next.config.mjs` keeping heavy client bundles (`pdfjs-dist`, TipTap, `@xyflow/react`) strictly browser-only.
- **Cloudflare Scheduled Drain Worker:** [infra/cloudflare-cron-worker/wrangler.toml](../infra/cloudflare-cron-worker/wrangler.toml) & [infra/cloudflare-cron-worker/src/index.js](../infra/cloudflare-cron-worker/src/index.js) — runs every 10 minutes (`*/10 * * * *`) calling `POST /api/v1/internal/jobs/drain` authenticated by `X-Internal-Cron-Secret`.
- **GitHub Actions CI/CD:** [.github/workflows/ci.yml](../.github/workflows/ci.yml) — runs `ruff check` + `ruff format --check`, full `alembic upgrade head -> downgrade base -> upgrade head` roundtrip on `pgvector/pgvector:pg16`, `pytest --cov=app`, `eslint`, `vitest run`, and `next build`.
