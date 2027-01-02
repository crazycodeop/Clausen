# Production Deployment Guide

## 1. Required Environment Variables
Set these in your deployment platform (never commit real values; see `.env.example`):

| Variable | Requirement in `production` |
|---|---|
| `ENVIRONMENT` | `production` |
| `DATABASE_URL` | PostgreSQL (+ `pgvector`) URL using a strong password |
| `JWT_SECRET_KEY` | Random secret ≥ 32 chars |
| `INTEGRATION_ENCRYPTION_KEY` | Random secret ≥ 32 chars (AES-256-GCM key) |
| `INTEGRATION_ENCRYPTION_PREVIOUS_KEYS` | Optional comma-separated retired keys during rotation |
| `INTERNAL_CRON_SECRET` | Random secret ≥ 16 chars (authenticates `/api/v1/internal/jobs/drain`) |
| `CORS_ORIGINS` | Exact HTTPS origin JSON list (no `*`) |
| `FRONTEND_URL` / `PUBLIC_API_URL` | Exact HTTPS URLs |
| `COOKIE_SECURE` | `true` |
| `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME` | Non-default private S3-compatible bucket credentials |
| `EMAIL_PROVIDER` + SMTP/Resend/Brevo keys | Production transactional email provider |
| `GROQ_API_KEY` | Optional AI provider default (can also be configured per org) |

## 2. Database Migrations
Always run migrations before serving new code:
```bash
alembic upgrade head
```
Never edit already-applied migrations; add a new revision for every schema change.

## 3. Startup Behavior
- When `ENVIRONMENT=production`, FastAPI automatically disables `/docs`, `/redoc`, and `/api/v1/openapi.json`, enforces HSTS and security headers, and fails fast if any mandatory secret is weak or defaulted.
- Configure your scheduler/cron to call `POST /api/v1/internal/jobs/drain` with `X-Internal-Cron-Secret` every 1–5 minutes (for email outbox retries, renewal reminders, and SLA escalations).
- Verify `GET /api/v1/health` returns `200 OK` after rollout.

## 4. Storage CORS & Bucket Policy
- Keep object storage buckets **private** (served exclusively through short-lived presigned URLs).
- Restrict bucket CORS origins to your exact production frontend domain (`GET`/`PUT` only).
