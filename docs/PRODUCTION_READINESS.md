# Clausen — Production Readiness Checklist

Use this checklist before onboarding real customers. Mark items complete only after actually verifying them in your live environment.

## Security & Secrets
- [ ] Generated fresh random values for `JWT_SECRET_KEY`, `INTEGRATION_ENCRYPTION_KEY`, and `INTERNAL_CRON_SECRET` directly in Railway (never committed to Git).
- [ ] `ENVIRONMENT=production` and `COOKIE_SECURE=true` enabled.
- [ ] `CORS_ORIGINS` restricted strictly to your production frontend HTTPS origin(s) (no `*`, no `localhost`).
- [ ] Verified non-default PostgreSQL credentials and least-privilege application DB role where supported.
- [ ] **Plan secret rotation:** Changing `JWT_SECRET_KEY` invalidates active access tokens cleanly; changing `INTEGRATION_ENCRYPTION_KEY` requires decrypting and re-encrypting MFA secrets and `integration_credentials` rows first.
- [ ] **Not yet implemented:** Bot protection/CAPTCHA (e.g. Cloudflare Turnstile) on `/register` and `/login` if facing public abuse.
- [ ] **Not yet implemented:** Rate limiting is single-process when `REDIS_ENABLED=false`. Enable `REDIS_ENABLED=true` + `REDIS_URL` before scaling past 1 API replica.

## Database, Persistence & Backups
- [ ] PostgreSQL service has a mounted persistent volume (`0.5 GB` max on Railway Free).
- [ ] `alembic upgrade head` succeeded up to revision `20261220_0009`.
- [ ] `pgvector`, `pgcrypto`, and `pg_trgm` extensions verified installed.
- [ ] **Automated off-platform `pg_dump` backups configured** (Railway volumes are NOT backups — see `docs/RAILWAY_DEPLOYMENT.md`).
- [ ] Completed at least one **restore drill** into a separate empty database and verified row counts.

## Document Storage & Privacy
- [ ] Object storage bucket (Railway Bucket / R2 / S3 / B2) is configured **private** (no anonymous public read URLs).
- [ ] Verified presigned download URLs expire (`300s`) and cannot be guessed across tenants.
- [ ] Bucket versioning enabled (protects against accidental overwrite/deletion).
- [ ] Off-platform bucket mirror/backup scheduled.
- [ ] Consider self-hosting `pdf.worker.min.mjs` under `frontend/public/` to remove the `unpkg.com` CDN dependency in `PdfViewerClient.jsx`.

## Email & Domain
- [ ] Custom domain purchased and HTTPS active for both frontend and API.
- [ ] Domain verified in Resend or Brevo (`SPF`, `DKIM`, `DMARC` DNS records passing).
- [ ] Tested signup verification email, password reset email, and organization invitation email end to end.

## Background Jobs & Integrations
- [ ] External cron (`infra/cloudflare-cron-worker/` or GitHub Actions schedule) actively calling `POST /api/v1/internal/jobs/drain` with `X-Internal-Cron-Secret`.
- [ ] If using AI features: `GROQ_API_KEY` set in Railway (or tenant BYO key added in Integrations UI) and verified via **Test** button. *(Without a key, AI runs on `LocalHeuristicLLMAdapter`.)*
- [ ] **External E-Signatures:** Only the **Sandbox** test adapter is implemented. Do NOT advertise DocuSign/Leegality/Digio/eMudhra as live legally binding execution until outbound provider API clients are implemented and certified.
- [ ] **External Embeddings:** Deterministic 768-dim local vectors are currently active. Implement an external embedding API adapter (e.g. OpenAI / Voyage / Gemini) when high-recall semantic RAG is required.

## WebDAV Desktop Editing
- [ ] `PUBLIC_API_URL` points to your public HTTPS API domain.
- [ ] Verified opening, locking, editing, saving (auto-creating v2+), unlocking, and restoring versions with Microsoft Word on Windows/macOS.

## Monitoring & Observability
- [ ] **Not yet implemented:** Error tracking SDK (Sentry / GlitchTip) and external uptime alerting. Review Railway deployment logs regularly or wire Sentry/GlitchTip before high-stakes customer traffic.
- [ ] Verified `/api/v1/health` and `/api/v1/health/ready` respond `200 OK` after cold start.
