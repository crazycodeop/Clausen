# Document Versioning and WebDAV Desktop Editing

## 1. WebDAV Capabilities & Security Controls
Implemented in `backend/app/modules/webdav/router.py` and `service.py`:
- **Scoped, expiring, hashed tokens:** Tokens are generated with `secrets.token_urlsafe(32)`, stored only as SHA-256 digests (`token_hash`), and expire after `WEBDAV_TOKEN_TTL_MINUTES` (default 120 min).
- **Immediate revocation & deactivation enforcement:** `resolve_edit_token()` rejects revoked/expired tokens, **inactive users (`user.is_active == False`)**, and **inactive/removed organization memberships**.
- **Log safety:** `RequestContextMiddleware` redacts raw tokens from logged paths (`/webdav/[REDACTED]/...`).
- **Read-only enforcement:** Tokens with `can_write=False` cannot acquire locks or perform `PUT`.
- **Executed document immutability:** `PUT` against `document_type == "executed_contract"` is rejected with `403`.
- **Exclusive locking:** `LOCK`/`UNLOCK` manage expiring locks (`WEBDAV_LOCK_TIMEOUT_SECONDS`); writes from another user without the active lock token return `423 Locked`.
- **Safe uploads & deduplication:** Rejects empty payloads, enforces `WEBDAV_MAX_UPLOAD_BYTES` (25 MB default), verifies DOCX ZIP signature (`PK\x03\x04`), skips duplicate versions when SHA-256 matches the current version, and writes bytes to a new immutable storage key before moving `current_version_id`.
- **Concurrency:** Uses `SELECT ... FOR UPDATE` on the parent `Document` row so concurrent saves receive sequential version numbers.
- **Path boundary:** `COPY`/`MOVE` stay confined within single-document boundaries; filenames are sanitized to strip directory segments and `..`.

## 2. Canonical PDF Rendering
Implemented in `backend/app/modules/documents/pdf_render.py`:
- Office documents (`.docx`, `.doc`, `.odt`, `.rtf`) are converted via headless LibreOffice once and cached in object storage (`rendered_pdf_key`).
- Native PDFs return their original bytes (`rendered_pdf_status="native"`).
- Failures record `rendered_pdf_status="failed"` and `rendered_pdf_error` and raise `AppError` rather than silently serving degraded text PDFs.

## 3. Verification Status
- **Implemented & unit/API tested:** Token hashing, expiry, lock logic, DOCX signature checks, filename traversal blocking, log redaction, PDF caching.
- **External manual verification recommended:** Live desktop save round-trip testing with Microsoft Word (Windows/macOS) and LibreOffice Writer against a production HTTPS origin.
