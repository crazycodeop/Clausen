# Clausen Free Tier Services Guide

This document lists **free-tier options only** for developing and testing Clausen without spending money. Every allowance below was checked against official provider documentation — verify current quotas before relying on them for production.

> **Important distinction:** Every service recommended below has a **permanent free tier** (not a limited-day free trial) or runs completely free in local Docker. Free-tier quotas can change at any time, and hosted free services often have sleeping or rate-limit restrictions.

## 1. Local Docker Services (Recommended for Development — $0, No Accounts)

| Component | Local Tool | Cost | Credit Card? | Sleeps / Expires? | Data Persists? |
| --- | --- | --- | --- | --- | --- |
| Primary Database | PostgreSQL 16 + pgvector (`pgvector/pgvector:pg16`) | $0 | No | No | Yes (`postgres_data` volume) |
| Document Storage | RustFS (`rustfs/rustfs:latest`, S3-compatible) | $0 | No | No | Yes (`minio_data` volume) |
| Email Testing | Mailpit (`axllent/mailpit:latest`) | $0 | No | No | In-memory while running |
| Cache / Celery Broker | Redis 7 (`redis:7-alpine`) | $0 | No | No | Yes (`redis_data` volume) |
| Background Jobs | PostgreSQL `background_jobs` + Celery worker | $0 | No | No | Yes (in PostgreSQL) |
| E-Signature | Built-in Sandbox Simulator | $0 | No | No | Yes (in PostgreSQL) |
| AI Fallback | Local deterministic heuristic extractor/reviewer | $0 | No | No | N/A |

You do **not** need cloud accounts for PostgreSQL, object storage, email, Redis, or e-signatures during local development.

## 2. Optional External Free-Tier Providers

Only create accounts for the specific external capabilities you want to test.

| Service | Purpose in Clausen | Official Link | Verified Free Allowance | Restrictions & Limits | Credit Card? | Sleeps / Expires? | Data Persists? | Dev Suitable? |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Groq** | Free LLM API for contract extraction & AI Review (`openai/gpt-oss-20b`, `openai/gpt-oss-120b`) | https://console.groq.com | $0 free tier | Org-level rate limits (approx. `30 RPM`, `1,000 RPD`, `8,000 TPM`, `200,000 TPD` on standard text models — verify exact model limits in console) | No | Does not expire; strict rate limits | Stateless API | Yes (recommended) |
| **Cloudflare Quick Tunnels (`cloudflared`)** | Temporary HTTPS URL for local WebDAV testing with Microsoft Word | https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/ | $0, unlimited quick testing, no account required | Random `*.trycloudflare.com` URL changes on every restart; no SLA; intended for dev/testing only | No | Stops when CLI process exits | Stateless tunnel | Yes (recommended) |
| **Resend** | Optional real transactional email delivery (HTTP API) | https://resend.com/pricing | `3,000` emails/month, `100` emails/day, up to `3` verified domains | Unverified domain mode restricts recipients to your account email; domain verification needs DNS records | No | Permanent free tier | Log retention limited | Yes |
| **Brevo** | Optional real transactional email delivery (SMTP or HTTP API) | https://www.brevo.com/pricing/ | `300` emails/day | Daily sending cap; includes Brevo branding on free emails | No | Permanent free tier | Standard account retention | Yes |
| **Cloudflare R2** | Optional cloud S3-compatible document storage | https://developers.cloudflare.com/r2/pricing/ | `10 GB`/month storage, `1M` Class A ops/mo, `10M` Class B ops/mo, **$0 egress fees** | Exceeding allowance bills usage if payment method is added | Usually requires card on file for R2 activation | Permanent free allowance | Yes | Optional (use local RustFS first) |
| **Google Cloud OAuth** | Optional "Sign in with Google" authentication | https://console.cloud.google.com | $0 for OAuth 2.0 client credentials | App in "Testing" mode allows up to 100 listed test users without Google verification | No (for OAuth only) | Does not expire | N/A | Optional |

## 3. Future Hosting Reference (Deferred — Do Not Configure Yet)

When you are ready to deploy later, [DEPLOYMENT_SETUP.md](./DEPLOYMENT_SETUP.md) covers **Railway Free**:

- `$0/mo`, `$5/mo` usage credit (no rollover, no credit card)
- 1 project, max 3 services, `1 vCPU` / `0.5 GB RAM` per service
- `1 GB` ephemeral disk, 1 persistent volume (`0.5 GB`), 1 bucket (`10 GB`)
- Sleeps after `5–10 minutes` of outbound inactivity
- Cloudflare Workers Free (`5` cron triggers, `100k` req/day, `10ms` CPU) can be used later to drain PostgreSQL background jobs.

## 4. Features NOT Implemented with External Providers

Be aware that no external free account will enable these because the outbound adapters are not yet built in Clausen:

- **Live E-Signature Providers (DocuSign, Leegality, Digio, eMudhra):** Outbound signing API calls are not implemented (`ExternalHttpSignatureAdapter` inherits `SandboxSignatureAdapter`; only the webhook HMAC verification shell exists). Use the built-in Sandbox simulator locally.
- **External Embeddings API:** No HTTP embedding provider is wired; Clausen uses deterministic 768-dim local vectors.
- **Error Tracking (Sentry / GlitchTip):** Not integrated in the codebase.
- **CAPTCHA (Turnstile / reCAPTCHA):** Not integrated in the codebase.
