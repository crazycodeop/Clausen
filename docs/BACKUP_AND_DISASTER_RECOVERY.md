# Backup and Disaster Recovery

## 1. Stateful Assets
Clausen stores state in two places that **must be backed up together**:
1. **PostgreSQL** (`pgvector` database: contracts, metadata, immutable audit logs, version records, RBAC, encrypted integration credentials).
2. **S3-Compatible Object Storage** (immutable DOCX/PDF source versions, cached canonical PDFs, executed packets, attachments).

Redis (when enabled) holds only ephemeral Celery broker/cache state.

## 2. Backup Procedure
- **Database:** Schedule daily automated `pg_dump --format=custom --no-owner` backups (or managed PostgreSQL point-in-time recovery / snapshots) encrypted at rest in a separate region/bucket.
- **Object Storage:** Enable bucket versioning and lifecycle replication (or periodic `rclone sync` to an off-site backup bucket).
- **Encryption Keys:** Store `INTEGRATION_ENCRYPTION_KEY` (and any `INTEGRATION_ENCRYPTION_PREVIOUS_KEYS`) securely in your secrets manager separately from database dumps — losing all keys makes encrypted integration credentials unrecoverable.

## 3. Restore & Consistency Verification
1. Provision a clean PostgreSQL instance with `pgvector` and restore the latest dump (`pg_restore --clean --if-exists`).
2. Restore the corresponding object storage bucket snapshot to the same point-in-time window.
3. Run `alembic current` and verify application health (`GET /api/v1/health`).
4. Sample-verify restored contract documents by downloading a version and comparing its `sha256_checksum` against `document_versions.sha256_checksum`.

> **Note:** Automated restore drills have not yet been executed in a production cloud environment; perform a full staging restore test before go-live.
