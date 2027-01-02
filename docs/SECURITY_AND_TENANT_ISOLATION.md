# Security and Tenant Isolation

## 1. Production Startup Secret Validation
Enforced in `backend/app/core/config.py` (`Settings.validate_production_security`). When `ENVIRONMENT` is `production` or `staging`, startup **fails fast** if any of the following are missing, default, or weak:
- `JWT_SECRET_KEY` (≥ 32 chars, no `dev-only`/`change-me`)
- `INTEGRATION_ENCRYPTION_KEY` (≥ 32 chars, no `dev-only`/`change-me`)
- `INTERNAL_CRON_SECRET` (≥ 16 chars, no `dev-only`)
- `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` (cannot be `minioadmin` or dev markers)
- `DATABASE_URL` (cannot contain `clm_dev_password`)
- `CORS_ORIGINS` (cannot contain `*` when credentials are enabled)
- `COOKIE_SECURE` (must be `true` in `production` or whenever `COOKIE_SAMESITE=none`)

## 2. Encryption at Rest & Key Rotation
- Sensitive integration credentials (AI API keys, DocuSign JWT keys, webhook secrets) are encrypted via **AES-256-GCM** with 96-bit nonces and optional AAD (`app/core/security.py`).
- **Zero-downtime rotation:** set the new key in `INTEGRATION_ENCRYPTION_KEY` and list retired keys (comma-separated) in `INTEGRATION_ENCRYPTION_PREVIOUS_KEYS`. Decryption tries the active key first, then retired keys; new writes always encrypt with the active key.

## 3. HTTP Hardening & Log Redaction
- OpenAPI (`/docs`, `/redoc`, `/api/v1/openapi.json`) is disabled when `ENVIRONMENT=production`.
- Explicit CORS method and header allowlists replace wildcards (`app/main.py`).
- Security response headers enforced in `app/core/middleware.py`: `X-Request-Id`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Strict-Transport-Security` when `COOKIE_SECURE=true` or in `production`/`staging`.
- Structlog scrubs credential keys (`authorization`, `password`, `token`, `secret`, `api_key`, `totp`, `encryption_key`).
- Opaque WebDAV capability tokens are scrubbed from request path logs (`/webdav/<token>` → `/webdav/[REDACTED]`).

## 4. Authentication & Session Security
- Passwords use **Argon2id** (`time_cost=3`, `memory_cost=65536`, `parallelism=4`) bounded by an async semaphore.
- One centralized password policy (`validate_password_policy`: 10–128 chars, rejects predictable/common patterns) applies across registration, password reset, and `POST /auth/change-password`.
- Changing a password requires current-password verification, rejects reuse of the current password, **revokes all other active sessions**, and writes an audit record (`auth.password.changed`).
- Refresh tokens are stored hashed in `HttpOnly` cookies, rotated on refresh, and revoked on logout/reset/password change.
- MFA uses replay-protected 6-digit TOTP codes (`±1` timestep window) plus single-use recovery codes.
- Google OAuth verifies signed PKCE state cookie, nonce, JWKS RS256 signature, and `email_verified`.

## 5. Multi-Tenant Isolation & RLS
- Every workspace request resolves active `OrganizationMembership` and binds transaction-local PostgreSQL RLS via `set_tenant_context(db, org_id)`.
- Background drain cycles (`app/modules/outbox/drainer.py`) reset `app.current_organization_id` to `''` after sweeping organizations so pooled connections never leak tenant context.
- Outbox email retries use `SELECT ... FOR UPDATE SKIP LOCKED` with exponential backoff (`2^retry_count` minutes) and dead-lettering after 3 attempts.
- Storage keys are strictly tenant-prefixed: `orgs/{org_id}/documents/{doc_id}/v{n}/{uuid7}_{sanitized_filename}`. Filename sanitization strips directory segments and `..` sequences.

## 6. AI & RAG Security
- Hybrid `pgvector` HNSW + `tsvector` retrieval (`app/modules/ai/service.py`) explicitly joins `documents` with `deleted_at IS NULL` on vector, lexical, and fallback queries so soft-deleted documents never leak from stale chunks.
- When no specific `version_id` is requested, retrieval restricts results to `Document.current_version_id == DocumentChunk.document_version_id` so superseded versions are never cited as current.
- Untrusted document text is delimited inside `<untrusted_contract_document>` XML tags with anti-prompt-injection system guidance.

## Status Summary
- **Implemented & tested:** Production secret validation, key rotation, password policy, WebDAV log redaction, filename path-traversal blocking, RBAC privilege-escalation guards, RAG deleted/stale-version filtering.
- **Requires deployment-time configuration:** Real TLS termination, production PostgreSQL non-superuser RLS role verification, production SMTP/Resend/Brevo credentials, and production object storage IAM/CORS.
