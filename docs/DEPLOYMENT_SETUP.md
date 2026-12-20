# Clausen — Railway Deployment & Manual Setup Guide

Follow this checklist in order to deploy Clausen on **Railway's Free plan** (`1` project, `3` services, `0.5 GB` persistent volume, `10 GB` object storage bucket, zero Redis cost).

## Phase 1 — Generate Production Secrets (Local Machine)

Run locally and store outputs directly in Railway Service → Variables (**never commit or paste into chat**):

```bash
# JWT signing secret
python3 -c "import secrets; print(secrets.token_urlsafe(48))"

# AES-256-GCM master encryption key (MFA secrets + integration vault)
python3 -c "import secrets; print(secrets.token_urlsafe(32))"

# Internal cron drainer shared secret
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

## Phase 2 — Provision Railway Services

1. Create an account at https://railway.com and create **1 new project**.
2. **PostgreSQL service:** Add PostgreSQL (`pgvector/pgvector:pg16` image or Railway Postgres template with `pgvector` enabled). Confirm a **persistent volume** is mounted (up to `0.5 GB` on Free).
3. **Object Storage:**
   - Option A: Add a **Railway Bucket** (`10 GB` free) inside the project.
   - Option B: Create a **Cloudflare R2** bucket (`10 GB` free, zero egress) at https://dash.cloudflare.com.
   - Keep the bucket **private** (disable public URL access).
4. **API service (`api`):** Connect your GitHub repo (`crazycodeop/Clausen`), set **Root Directory** to `backend`, Config path to `backend/railway.toml`.
5. **Frontend service (`frontend`):** Connect the same repo, set **Root Directory** to `frontend`, Config path to `frontend/railway.toml`.

## Phase 3 — Configure Environment Variables

### On `api` service:
- `ENVIRONMENT=production`
- `RUNTIME_MODE=hosted_light`
- `CAPABILITY_HEAVY_DOC_PROCESSING=false`
- `REDIS_ENABLED=false`
- `DATABASE_URL` = Railway Postgres URL converted to `postgresql+psycopg://...`
- `PUBLIC_API_URL` = `https://<your-api-domain>`
- `FRONTEND_URL` = `https://<your-frontend-domain>`
- `CORS_ORIGINS` = `["https://<your-frontend-domain>"]`
- `COOKIE_SECURE=true` (set `COOKIE_SAMESITE=none` if frontend & API use different registrable domains; `lax` if on subdomains like `app.example.com` and `api.example.com`)
- `JWT_SECRET_KEY`, `INTEGRATION_ENCRYPTION_KEY`, `INTERNAL_CRON_SECRET`
- `STORAGE_BACKEND=s3`, `S3_ENDPOINT_URL`, `S3_PUBLIC_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION`
- `EMAIL_PROVIDER=resend` (or `brevo`), `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME=Clausen`, `RESEND_API_KEY` (or `BREVO_API_KEY`)
- Optional: `GROQ_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`

### On `frontend` service:
- `NEXT_PUBLIC_API_URL=https://<your-api-domain>/api/v1`
- `NEXT_PUBLIC_SITE_URL=https://<your-frontend-domain>`
- `NODE_OPTIONS=--max-old-space-size=384`

## Phase 4 — Domain, DNS & Email Sender Verification

1. Purchase a custom domain (optional for initial test, **recommended for production cookies, email deliverability, and Word WebDAV trust**).
2. Add `app.<yourdomain>` to Railway `frontend` and `api.<yourdomain>` to Railway `api`; add the CNAME records shown by Railway to your DNS provider.
3. Verify your sending domain in **Resend** (or **Brevo**) by adding the SPF, DKIM, and DMARC DNS records they provide.

## Phase 5 — Background Job Scheduler (No Redis / No Celery)

Railway Free sleeps after `5–10 min` idle and has no Celery worker container. Deploy the optional Cloudflare Cron Worker (`infra/cloudflare-cron-worker/`):

```bash
cd infra/cloudflare-cron-worker
# Update API_BASE_URL in wrangler.toml to https://<your-api-domain>/api/v1
npx wrangler secret put INTERNAL_CRON_SECRET
npx wrangler deploy
```

*(Alternative: trigger `POST https://<your-api-domain>/api/v1/internal/jobs/drain` with header `X-Internal-Cron-Secret` from a GitHub Actions scheduled workflow.)*

## Phase 6 — Post-Deploy Verification

1. `GET https://<api-domain>/api/v1/health` → `200 OK`, `"redis_enabled": false`.
2. `GET https://<api-domain>/api/v1/health/ready` → `200 OK`, `database.ok: true`, `storage.ok: true`, `redis.status: "deferred"`.
3. Register a test user, confirm verification email arrives from your verified domain, sign in, upload a DOCX template, create a contract from it, and test WebDAV (see `docs/WEBDAV_SETUP.md`).

For backup/restore commands and known Railway Free plan limits, see `docs/RAILWAY_DEPLOYMENT.md`.
