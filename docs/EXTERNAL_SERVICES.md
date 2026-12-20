# Clausen — External Services, Accounts & Credentials Inventory

Every entry below is grounded in Clausen's actual source code. No unimplemented SDKs or imaginary providers are listed as working.

## Summary Matrix

| Service | Feature | Free Tier | Paid Required? | Code Status |
| :--- | :--- | :--- | :--- | :--- |
| **Railway** | Hosting (`api`, `frontend`, `postgres` + volume) | Yes (`$5/mo` credit, 1 project, max 3 services, `0.5 GB` RAM, `0.5 GB` volume) | Only above free limits | Configured (`backend/railway.toml`, `frontend/railway.toml`) |
| **Railway Bucket / Cloudflare R2** | Persistent S3 document storage | Yes (Railway: 1 bucket / `10 GB`; R2: `10 GB` + free egress) | Only above `10 GB` | Implemented (`S3StorageAdapter`) |
| **Cloudflare Workers** | Scheduled cron calling `/api/v1/internal/jobs/drain` | Yes (`5` cron triggers/account, `100k` req/day) | No | Configured (`infra/cloudflare-cron-worker/`) |
| **Resend** | Transactional email (primary) | Yes (`3,000`/mo, `100`/day, up to `3` domains) | Only above limits | Implemented (`email.py`) |
| **Brevo** | Transactional email (optional fallback / SMTP) | Yes (`300`/day with Brevo branding) | Only above limits | Implemented (`email.py`) |
| **Groq** | AI Q&A, extraction, playbooks, drafting | Yes (`30 RPM`, `1,000 RPD`, `8,000 TPM`, `200,000 TPD` typical) | Only above limits | Implemented (`ai_providers.py`) |
| **Google Cloud OAuth** | "Continue with Google" login | Yes | No | Implemented (`auth/router.py`), optional |
| **Custom Domain & DNS** | HTTPS domain, email SPF/DKIM, WebDAV Word trust | No (registrar fees apply) | Yes (~$8–15/yr) | Manual setup |
| **DocuSign / Leegality / Digio / eMudhra** | Live legally binding e-signatures | Sandbox free; production paid | Yes (for prod) | **Not implemented** (webhook shell + local Sandbox only) |
| **External Embeddings API** | Semantic pgvector embeddings | Provider-dependent | Varies | **Not implemented** (deterministic 768-dim local fallback) |
| **Redis / Valkey** | Distributed rate limits, cache, Celery queue | Deferred initially | No (initial) | **Deferred** (`REDIS_ENABLED=false`) |
| **Sentry / GlitchTip** | Error tracking & uptime monitoring | Free tiers available | No (optional) | **Not implemented** |
| **Cloudflare Turnstile / CAPTCHA** | Bot protection on login/register | Free tier available | No (optional) | **Not implemented** |
| **unpkg.com CDN** | `pdfjs-dist` Web Worker script (`PdfViewerClient.jsx`) | Free public CDN | No | Active external dependency |

---

## Detailed Service Breakdown

### 1. Railway (Hosting & PostgreSQL)
- **Why needed:** Hosts the FastAPI backend, Next.js frontend, and PostgreSQL database (with `pgvector` extension on a persistent volume).
- **Free tier (verified against `docs.railway.com`):** `$0/mo` with `$5/mo` usage credit (resets monthly), `1` project, up to `3` services, `1 vCPU` / `0.5 GB RAM` per service, `1 GB` ephemeral disk, `1` persistent volume (`0.5 GB`), `1` object storage bucket (`10 GB`). Sleeps after `5–10 min` outbound inactivity.
- **Account / Docs:** https://railway.com · https://docs.railway.com/reference/pricing/plans
- **Credentials / Env vars:** Railway auto-injects `DATABASE_URL` (rewrite `postgresql://` → `postgresql+psycopg://` for SQLAlchemy) and `PORT`.
- **Dashboard setup:** Create project, attach PostgreSQL + persistent volume, create `api` and `frontend` services, configure env vars, verify `pgvector` extension is enabled on PostgreSQL.

### 2. Persistent Object Storage (Railway Bucket or Cloudflare R2)
- **Why needed:** Stores contract PDFs, DOCX files, uploaded templates, generated drafts, WebDAV versions, signature PDFs, and report exports. **Never** use Railway's ephemeral disk.
- **Free tier:**
  - **Railway Bucket:** `1` bucket up to `10 GB` inside Railway Free.
  - **Cloudflare R2:** `10 GB`/mo storage, `1M` Class A ops, `10M` Class B ops, zero egress fees (https://developers.cloudflare.com/r2/pricing/).
- **Credentials to obtain:** S3 access key ID, secret access key, bucket name, region, endpoint URL.
- **Env vars:** `STORAGE_BACKEND=s3`, `S3_ENDPOINT_URL`, `S3_PUBLIC_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION`.
- **Dashboard setup:** Keep the bucket **private** (no public read access). Configure CORS only for your frontend origin if using direct browser presigned uploads. Enable bucket versioning if available.

### 3. Transactional Email (Resend and/or Brevo)
- **Why needed:** Sends email verification links, password resets, organization invitations, approval notifications, and renewal reminders.
- **Free tier:**
  - **Resend:** `3,000` emails/mo, `100`/day, up to `3` verified domains (https://resend.com/pricing).
  - **Brevo:** `300` emails/day via HTTP API or SMTP relay (https://www.brevo.com/pricing/).
- **Credentials to obtain:** API key (`RESEND_API_KEY` and/or `BREVO_API_KEY`), or SMTP credentials if using `EMAIL_PROVIDER=smtp`.
- **Env vars:** `EMAIL_PROVIDER`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `RESEND_API_KEY`, `BREVO_API_KEY`, `SMTP_*`.
- **Dashboard setup:** Add your domain and configure SPF, DKIM, and DMARC DNS records before sending to external recipients.

### 4. AI Model Provider (Groq — Optional)
- **Why needed:** Powers AI Review Q&A, metadata extraction, playbook evaluation, and clause drafting. If omitted, Clausen runs on `LocalHeuristicLLMAdapter` (zero-cost deterministic fallback).
- **Free tier:** Groq Console offers a `$0` free tier with org-level rate limits (typically `30 RPM`, `1,000 RPD`, `8,000 TPM`, `200,000 TPD` on standard models; verify live limits under **Settings → Limits** at https://console.groq.com).
- **Credentials to obtain:** API key from https://console.groq.com/keys.
- **Env vars:** `AI_DEFAULT_LLM_PROVIDER=groq`, `AI_DEFAULT_CHAT_MODEL=openai/gpt-oss-20b`, `AI_DEFAULT_EXTRACTION_MODEL=openai/gpt-oss-120b`, `GROQ_API_KEY`.
- **Note:** Tenants can also enter their own encrypted API keys inside the Clausen **Integrations** UI (stored with AES-256-GCM).

### 5. Cloudflare Cron Worker (Optional — Recommended for Railway Free)
- **Why needed:** Because Railway Free services sleep and have no Celery worker running, an external cron periodically triggers `POST /api/v1/internal/jobs/drain` to process queued emails, renewal sweeps, and SLA escalations.
- **Free tier:** `5` Cron Triggers/account, `100,000` req/day (https://developers.cloudflare.com/workers/platform/limits/).
- **Dashboard setup:** Deploy `infra/cloudflare-cron-worker/`, set `API_BASE_URL` in `wrangler.toml`, and store `INTERNAL_CRON_SECRET` via `npx wrangler secret put INTERNAL_CRON_SECRET`. *(Alternative: a free GitHub Actions scheduled workflow.)*

### 6. Google OAuth (Optional)
- **Why needed:** Enables "Continue with Google" sign-in (`/api/v1/auth/oauth/google/start` & `/callback`).
- **Free tier:** Free via Google Cloud Console (https://console.cloud.google.com/apis/credentials).
- **Env vars:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- **Dashboard setup:** Create OAuth 2.0 Web Client, add authorized JavaScript origin (`https://<frontend-domain>`) and redirect URI (`https://<frontend-domain>/auth/google/callback` or your configured backend callback route).

### 7. Custom Domain & DNS (Required for Production Email & Best WebDAV Compatibility)
- **Why needed:** Verifying email sending domains (SPF/DKIM/DMARC), clean `https://app.<domain>` / `https://api.<domain>` cookies (`COOKIE_SECURE=true`), and trustworthy HTTPS WebDAV URLs for Microsoft Word.
- **Cost:** Registrar purchase required (typically `$8–15/year`). Free DNS hosting is available via Cloudflare DNS.

### 8. External E-Signature Providers (Not Yet Implemented for Live API)
- **Actual code status:** `SandboxSignatureAdapter` is fully functional for testing sequential/parallel signing, webhooks, signed PDF generation, and audit certificates (marked `SANDBOX / NON-BINDING TEST SIGNATURE`). `ExternalHttpSignatureAdapter` in `backend/app/modules/signatures/adapters.py` only implements HMAC webhook verification and **does NOT yet send outbound HTTP requests to DocuSign, Leegality, Digio, or eMudhra APIs**.
- **Required before enabling real signatures:** Implement provider-specific REST/OAuth clients, register developer/production accounts, obtain API keys + webhook HMAC secrets, and configure callback URLs (`/api/v1/webhooks/signatures/{provider_code}`).

### 9. External Note — PDF.js Worker CDN
- `frontend/src/components/documents/PdfViewerClient.jsx` currently loads `pdf.worker.min.mjs` from `https://unpkg.com`. For air-gapped or strict-CSP production environments, copy `pdf.worker.min.mjs` into `frontend/public/` and point `workerSrc` to `/pdf.worker.min.mjs`.
