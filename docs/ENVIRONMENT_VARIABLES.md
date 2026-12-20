# Clausen — Environment Variables Reference

Every variable listed here is actually read by Clausen's backend (`backend/app/core/config.py`) or frontend (`frontend/src/`). See `.env.example` for copyable placeholders.

> **Never paste real secrets into chat or commit `.env` to Git.** Enter production secrets directly in the Railway dashboard (Service → Variables).

## 1. Application

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `APP_NAME` | Backend | Optional | `Clausen` | Service name reported by OpenAPI & `/api/v1/health`. |
| `ENVIRONMENT` | Backend | Yes (prod) | `development` | `development \| staging \| production \| test`. Set `production` on Railway. |
| `LOG_LEVEL` | Backend | Optional | `INFO` | Structured log verbosity. |
| `API_V1_PREFIX` | Backend | Optional | `/api/v1` | FastAPI API prefix. |
| `PUBLIC_API_URL` | Backend | **Yes (WebDAV)** | `http://localhost:8000` | Public HTTPS backend URL used to build WebDAV editing links. |
| `FRONTEND_URL` | Backend | Yes | `http://localhost:3000` | Used in verification/reset/invitation email links. |
| `CORS_ORIGINS` | Backend | Yes | `["http://localhost:3000"]` | JSON array of allowed browser origins. |
| `NEXT_PUBLIC_API_URL` | Frontend | Yes | `http://localhost:8000/api/v1` | Public API URL called from browser. Rebuild frontend after changing. |
| `INTERNAL_API_URL` | Frontend | Optional | `http://localhost:8000/api/v1` | Server-side fetch base URL (e.g. `http://api:8000/api/v1` in Docker). |
| `NEXT_PUBLIC_SITE_URL` | Frontend | Optional | `http://localhost:3000` | Base URL for `sitemap.xml`, `robots.txt`, and OpenGraph metadata. |

## 2. Database (PostgreSQL)

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Backend | **Yes** | local dev URL | Async SQLAlchemy URL using `postgresql+psycopg://...` scheme. Convert Railway's `postgresql://` value. |
| `DB_POOL_SIZE` | Backend | Optional | `3` | Max steady connections (ignored when `NullPool` is active in `hosted_light`). |
| `DB_MAX_OVERFLOW` | Backend | Optional | `3` | Extra burst connections above `DB_POOL_SIZE`. |
| `DB_POOL_TIMEOUT` | Backend | Optional | `15` | Seconds waiting for a pooled connection. |
| `DB_POOL_RECYCLE` | Backend | Optional | `300` | Recycle idle connections after N seconds. |
| `DB_CONNECT_TIMEOUT` | Backend | Optional | `10` | Psycopg connect timeout (seconds). |
| `DB_RETRY_ATTEMPTS` | Backend | Optional | `3` | Startup wake-from-sleep retry attempts. |
| `POSTGRES_DB` / `USER` / `PASSWORD` / `HOST_PORT` | Local Docker | Local only | dev values | Used by `docker-compose.yml` only. |

## 3. Authentication & Security

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `JWT_SECRET_KEY` | Backend | **Yes (prod)** | dev placeholder | HS256 signing key (`python3 -c "import secrets; print(secrets.token_urlsafe(48))"`). |
| `JWT_ACCESS_TOKEN_EXPIRE_MINUTES` | Backend | Optional | `15` | Short-lived access token TTL. |
| `JWT_REFRESH_TOKEN_EXPIRE_DAYS` | Backend | Optional | `30` | Rotating refresh cookie TTL. |
| `COOKIE_SECURE` | Backend | **Yes (prod)** | `false` | Set `true` over HTTPS in production. |
| `COOKIE_SAMESITE` | Backend | Optional | `lax` | Use `none` only if frontend/API are on different registrable domains (requires `COOKIE_SECURE=true`). |
| `REFRESH_COOKIE_NAME` | Backend | Optional | `pactforge_refresh_token` | HTTP-only refresh cookie name. |
| `INTEGRATION_ENCRYPTION_KEY` | Backend | **Yes (prod)** | dev placeholder | AES-256-GCM master key for MFA secrets & tenant integration vault. **Rotating requires re-encrypting stored secrets.** |
| `INTERNAL_CRON_SECRET` | Backend + Cron | **Yes (prod)** | dev placeholder | Header secret `X-Internal-Cron-Secret` guarding `POST /api/v1/internal/jobs/drain`. |
| `GOOGLE_CLIENT_ID` | Backend | Optional | unset | Google Cloud OAuth 2.0 client ID. |
| `GOOGLE_CLIENT_SECRET` | Backend | Optional | unset | Google Cloud OAuth 2.0 client secret. |
| `GOOGLE_REDIRECT_URI` | Backend | Optional | localhost callback | Authorized callback URL registered in Google Cloud Console. |

## 4. Document Storage (S3-Compatible)

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `STORAGE_BACKEND` | Backend | Optional | `s3` | Persistent object storage backend (local disk disabled in production). |
| `S3_ENDPOINT_URL` | Backend | Yes | `http://localhost:9000` | Internal/API endpoint for Railway Bucket, R2, B2, or S3. |
| `S3_PUBLIC_ENDPOINT_URL` | Backend | Yes | `http://localhost:9000` | Browser-reachable endpoint used to generate presigned URLs. |
| `S3_ACCESS_KEY_ID` | Backend | **Yes (prod)** | dev `minioadmin` | Bucket access key ID. |
| `S3_SECRET_ACCESS_KEY` | Backend | **Yes (prod)** | dev `minioadmin` | Bucket secret access key. |
| `S3_BUCKET_NAME` | Backend | **Yes** | `clm-documents` | Target private bucket name. |
| `S3_REGION` | Backend | Yes | `us-east-1` | Bucket region (`auto` for Cloudflare R2). |

## 5. WebDAV Desktop Editing

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `WEBDAV_TOKEN_TTL_MINUTES` | Backend | Optional | `120` | Expiry of scoped opaque WebDAV session links. |
| `WEBDAV_LOCK_TIMEOUT_SECONDS` | Backend | Optional | `1800` | Exclusive edit lock duration before automatic release. |
| `WEBDAV_MAX_UPLOAD_BYTES` | Backend | Optional | `26214400` | Max upload size accepted on WebDAV `PUT` (25 MB). |

## 6. Email Notifications

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `EMAIL_PROVIDER` | Backend | Yes | `smtp` | `smtp`, `resend`, or `brevo`. Use `resend` or `brevo` in production. |
| `EMAIL_FROM_ADDRESS` | Backend | **Yes (prod)** | `noreply@clausen.app` | Must match a verified domain/sender in Resend or Brevo. |
| `EMAIL_FROM_NAME` | Backend | Optional | `Clausen` | Display sender name. |
| `RESEND_API_KEY` | Backend | If `resend` | unset | From Resend dashboard → API Keys. |
| `BREVO_API_KEY` | Backend | If `brevo`/fallback | unset | From Brevo dashboard → SMTP & API. |
| `SMTP_HOST` / `PORT` / `USERNAME` / `PASSWORD` / `USE_TLS` | Backend | If `smtp` | `mailpit:1025` | SMTP relay credentials (local dev Mailpit or external SMTP). |

## 7. AI Integrations

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `AI_DEFAULT_LLM_PROVIDER` | Backend | Optional | `groq` | Default LLM provider code. |
| `AI_DEFAULT_CHAT_MODEL` | Backend | Optional | `openai/gpt-oss-20b` | Default Q&A/drafting model. |
| `AI_DEFAULT_EXTRACTION_MODEL` | Backend | Optional | `openai/gpt-oss-120b` | Default metadata extraction model. |
| `GROQ_API_KEY` | Backend | Optional | unset | From Groq Console. Falls back to `LocalHeuristicLLMAdapter` when unset. |
| `AI_DEFAULT_EMBEDDING_PROVIDER` / `MODEL` | Backend | Optional | unset | Reserved; external embedding HTTP client is not yet implemented. |

## 8. Background Jobs, Runtime Mode & Optional Redis

| Variable | Service | Required? | Default | Purpose / Source |
| :--- | :--- | :--- | :--- | :--- |
| `RUNTIME_MODE` | Backend | **Yes** | `full` | Set `hosted_light` on Railway Free (uses `NullPool` + no Celery). |
| `CAPABILITY_HEAVY_DOC_PROCESSING` | Backend | Optional | `true` | Set `false` on `0.5 GB` RAM free-tier services to skip Tesseract OCR. |
| `REDIS_ENABLED` | Backend | Optional | `null` (auto) | Set `false` on Railway Free to explicitly defer Redis. |
| `REDIS_URL` | Backend | Optional | unset | Only required when `REDIS_ENABLED=true`. |
| `CELERY_BROKER_URL` / `CELERY_RESULT_BACKEND` | Backend/Worker | Optional | unset | Only required for multi-service `full` mode with Celery worker. |
