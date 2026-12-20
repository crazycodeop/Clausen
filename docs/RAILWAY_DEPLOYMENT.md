# Railway Free Plan Deployment & Backup Guide

This guide covers deploying Clausen on **Railway's Free plan** with zero Redis cost, persistent PostgreSQL storage, S3-compatible document storage, and a clean upgrade path to managed production infrastructure.

## Verified Railway Free Plan Limits

Verified against official Railway documentation (`docs.railway.com`, 2026):

| Resource | Railway Free Limit |
| :--- | :--- |
| Monthly usage credit | **$5 / month** ($0/mo, no rollover, no credit card) |
| Projects | **1 project** |
| Services per project | **Up to 3 services** |
| CPU per service | Up to **1 vCPU** |
| RAM per service | Up to **0.5 GB (500 MB)** |
| Ephemeral disk | **1 GB** (do NOT store documents here) |
| Persistent volume | **1 volume up to 0.5 GB** |
| Object storage bucket | **1 bucket up to 10 GB** |
| Idle sleep behavior | Sleeps after **5–10 min** of outbound inactivity; wakes on incoming request |

## Initial 3-Service Architecture (No Redis)

1. **`postgres`** — Railway PostgreSQL service using the **1 persistent volume (0.5 GB)**. Stores all tenants, users, contracts, counterparties, templates, document metadata, WebDAV locks, audit logs, outbox events, and `background_jobs`.
2. **`api`** — FastAPI backend (`backend/railway.toml`), `RUNTIME_MODE=hosted_light`, `REDIS_ENABLED=false`. Runs `alembic upgrade head` on start, handles WebDAV editing, and exposes `/api/v1/internal/jobs/drain` for scheduled background processing.
3. **`frontend`** — Next.js frontend (`frontend/railway.toml`), built independently.

**Object Storage:** Attach a **Railway Bucket** (up to 10 GB free) or any S3-compatible bucket (Cloudflare R2, Backblaze B2, AWS S3) via `S3_ENDPOINT_URL`, `S3_PUBLIC_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, and `S3_REGION`.

## Deployment Steps

1. Create a new Railway project and add:
   - **PostgreSQL** service (uses the free persistent volume).
   - **Object Storage Bucket** (or configure external R2/S3 credentials).
   - **API service** pointing to repo root with config path `backend/railway.toml` and root directory `backend`.
   - **Frontend service** pointing to repo root with config path `frontend/railway.toml` and root directory `frontend`.
2. Configure environment variables on **`api`** (copy keys from `.env.example`):
   - `ENVIRONMENT=production`
   - `RUNTIME_MODE=hosted_light`
   - `REDIS_ENABLED=false`
   - `DATABASE_URL` (rewrite Railway's `postgresql://...` to `postgresql+psycopg://...`)
   - `PUBLIC_API_URL` (public HTTPS URL of the API service, required for WebDAV)
   - `FRONTEND_URL` & `CORS_ORIGINS` (JSON array with frontend HTTPS URL)
   - `JWT_SECRET_KEY`, `INTEGRATION_ENCRYPTION_KEY`, `INTERNAL_CRON_SECRET` (cryptographically random values)
   - `COOKIE_SECURE=true`
   - `S3_*` credentials pointing to your bucket
   - `EMAIL_PROVIDER=resend` + `RESEND_API_KEY` + `EMAIL_FROM_ADDRESS`
3. Configure environment variables on **`frontend`**:
   - `NEXT_PUBLIC_API_URL=https://<your-api-domain>/api/v1`
   - `NEXT_PUBLIC_SITE_URL=https://<your-frontend-domain>`
   - `NODE_OPTIONS=--max-old-space-size=384` (stays comfortably inside 0.5 GB RAM)
4. Trigger deployments and verify:
   - `GET https://<your-api-domain>/api/v1/health` returns `200 OK` with `"redis_enabled": false`.
   - `GET https://<your-api-domain>/api/v1/health/ready` returns `200 OK` with `database.ok: true`, `storage.ok: true`, `redis.status: "deferred"`.
5. **Do NOT add keep-alive pings.** Let services sleep naturally to conserve the $5/mo credit. Configure an external cron (e.g. Cloudflare Cron Worker or GitHub Actions schedule every 15–60 min) to `POST /api/v1/internal/jobs/drain` with `X-Internal-Cron-Secret` to process queued emails, renewal sweeps, and escalations.

## Backup & Recovery Procedure

> **A Railway persistent volume is NOT a backup.** Perform automated off-platform backups before storing customer data.

### PostgreSQL Logical Backup

```bash
# Run from CI (GitHub Actions schedule) or operator workstation
pg_dump "$DATABASE_URL_LIBPQ" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="clausen_$(date -u +%Y%m%dT%H%M%SZ).dump"

# Encrypt before storing off-platform (example using age or gpg)
gpg --symmetric --cipher-algo AES256 clausen_*.dump
```

Upload encrypted dumps to a separate S3 bucket / cloud storage account with retention rules (e.g. 30 daily, 12 monthly).

### Object Storage Backup

- Enable bucket versioning on your S3/R2 bucket to protect against accidental deletion.
- Periodically mirror objects to a secondary bucket or off-platform backup location (`rclone sync s3:clm-documents backup:clm-documents-backup`).

### Restore Drill (Verify Periodically)

```bash
# 1. Provision a clean PostgreSQL 16 database with pgvector extension
createdb clausen_restore_test

# 2. Restore dump
pg_restore --no-owner --no-privileges --dbname="$RESTORE_DATABASE_URL" clausen_backup.dump

# 3. Run Alembic verification & smoke test row counts
alembic upgrade head
psql "$RESTORE_DATABASE_URL" -c "SELECT count(*) FROM organizations; SELECT count(*) FROM contracts; SELECT count(*) FROM document_versions;"
```

## Known Railway Free Plan Limitations

Be explicit about what Railway Free **cannot** guarantee:

1. **0.5 GB RAM per service:** Large OCR / Tesseract / heavy PDF processing is disabled in `hosted_light` mode. Upgrade or offload heavy extraction when needed.
2. **0.5 GB PostgreSQL volume cap:** Sufficient for initial tenants and metadata, NOT for storing raw document binaries or long-term multi-GB growth. All binaries live in object storage.
3. **Sleeping & cold starts (5–10 min idle):** First request after inactivity takes a few seconds while PostgreSQL and API wake. `wait_for_db_ready()` and `pool_pre_ping=True` handle reconnection automatically.
4. **No automated managed backups:** You must schedule external `pg_dump` backups.
5. **Single-replica rate limiting without Redis:** When `REDIS_ENABLED=false`, rate limiting falls back to an in-process sliding window. Enable `REDIS_ENABLED=true` + `REDIS_URL` before running multiple API replicas.
6. **Always-on background worker deferred:** Instead of a separate Celery container, durable jobs live in `background_jobs` and execute via `/api/v1/internal/jobs/drain`.
7. **Credit cap ($5/mo):** Sustained traffic will exhaust the free credit and require upgrading to Railway Hobby/Pro or moving to managed PostgreSQL/Redis/S3 using the exact same env vars.
