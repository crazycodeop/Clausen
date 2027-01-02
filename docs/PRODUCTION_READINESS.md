# Clausen Production Readiness Status

This document tracks what is genuinely implemented and verified in the repository versus items that still require production infrastructure or external verification.

## 1. Production-Ready (Implemented & Automated-Tested)
- **Production configuration fail-fast validation** (`config.py`): rejects dev/weak secrets, insecure cookies, wildcard CORS, `minioadmin`, and dev DB passwords in `production`/`staging` (`test_production_hardening.py`).
- **AES-256-GCM encryption + zero-downtime key rotation** (`security.py`, `INTEGRATION_ENCRYPTION_PREVIOUS_KEYS`).
- **HTTP & log hardening** (`main.py`, `middleware.py`): OpenAPI disabled in production, explicit CORS allowlists, security headers + HSTS, WebDAV opaque token redaction in logs.
- **Auth & session hardening** (`auth/router.py`, `security.py`): unified password policy, async Argon2id, current-password verification + no reuse + revocation of all other active sessions on `change-password`.
- **Dynamic RBAC & privilege-escalation prevention** (`rbac/service.py`, `evaluator.py`): explicit `deny > allow > role > default deny`, system role protection, non-owners cannot create/edit/assign roles with permissions they do not possess.
- **WebDAV security & immutability** (`webdav/service.py`, `router.py`): hashed expiring tokens, inactive-user & revoked-membership rejection on every request, executed contract write protection, path-traversal filename sanitization.
- **AI/RAG tenant & freshness isolation** (`ai/service.py`): joins `documents` (`deleted_at IS NULL`) and restricts default retrieval to `current_version_id`; XML prompt-injection delimiters.
- **Outbox reliability & tenant hygiene** (`outbox/drainer.py`): `FOR UPDATE SKIP LOCKED`, exponential retry backoff, dead-lettering after 3 failures, tenant context reset after org sweep.
- **Hardened Compare Versions**: explicit engine statuses (`text_status`, `formatting_status`, `visual_status`, `overall_status`), accurate line/word/paragraph counts, effective OOXML style/structure/table/tracked-change/media diff, content-aware PDF visual diff with local bundled `/pdfjs/pdf.worker.min.mjs`, hover tooltips, and false-positive shift suppression (`25` pytest + `8` vitest tests).
- **Automatic footer placement for Custom Sign Placement**: generates oriented footer signature boxes across all pages (`1..50+`), lazy rendering, resize/drag/role switch, rotation-aware DocuSign coordinates (`6` vitest + rotation pytest test).

## 2. Sandbox-Only / Requires External Verification Before Go-Live
- **DocuSign production Go-Live:** Sandbox integration is implemented; live production DocuSign Connect HMAC webhooks and Go-Live certification require real production credentials.
- **Desktop WebDAV client certification:** Protocol implementation is hardened; run a manual save/lock round-trip with desktop Microsoft Word and LibreOffice against production HTTPS.
- **Cloud backups & restore drill:** Procedure documented in `BACKUP_AND_DISASTER_RECOVERY.md`; execute a real staging restore drill before go-live.
- **Production PostgreSQL role check:** Verify the runtime DB user is a non-superuser role that strictly enforces PostgreSQL RLS policies.
