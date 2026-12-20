# Clausen — WebDAV Desktop Editing Setup & Verification

Clausen includes a built-in, tenant-isolated WebDAV server (`/api/v1/webdav/{token}/{filename}`) that lets users open contract documents directly in desktop editors, save changes back automatically, lock documents against conflicting edits, and create a new immutable version on every valid save.

## What Clausen Handles Automatically

- Opaque, short-lived, revocable edit tokens (`webdav_edit_tokens`, stored as SHA-256 hash — no JWT or password placed in URLs).
- Full WebDAV protocol methods: `OPTIONS` (`DAV: 1, 2`, `MS-Author-Via: DAV`), `PROPFIND` (`207 Multi-Status` XML), `GET`, `HEAD`, `LOCK`, `UNLOCK`, `PUT`, `COPY`, and `MOVE`.
- Exclusive write locking stored in PostgreSQL (`webdav_locks`) with automatic expiration and `423 Locked` conflict protection.
- Atomic versioning: validates DOCX ZIP header (`PK\x03\x04`), rejects empty/corrupt saves, skips duplicate identical SHA-256 saves, writes bytes to a **new unique S3 object key**, and updates `documents.current_version_id` under `SELECT ... FOR UPDATE`.
- Tenant isolation and audit logging (`document.webdav.*` and `document.version.webdav_saved`).

## What You Must Configure Manually

| Requirement | Mandatory? | Notes |
| :--- | :--- | :--- |
| **Public HTTPS URL (`PUBLIC_API_URL`)** | **Yes** | Modern Microsoft Word blocks plain `http://` WebDAV URLs by default. Railway provides HTTPS `*.up.railway.app` automatically. |
| **Custom Domain (`api.<yourdomain>`)** | Recommended | Cleaner trust prompt in Microsoft Word & avoids platform domain churn. |
| **Railway HTTP Support** | Supported | Railway's proxy forwards `OPTIONS`, `PROPFIND`, `LOCK`, `UNLOCK`, `PUT`, and custom headers (`DAV`, `Lock-Token`, `If`, `ETag`) cleanly over HTTPS. |
| **Persistent S3 Object Storage** | **Yes** | Every saved version is stored in S3/R2/Railway Bucket, never ephemeral disk. |
| **Browser Protocol Prompt** | User action | First time a user clicks **Open in Desktop Application**, their OS/browser asks permission to launch `ms-word:ofe|u|...`. |

## Desktop Client Compatibility & Limitations

- **Microsoft Word (Windows 10/11, Microsoft 365 / Office 2019+):**
  - Launches directly via `ms-word:ofe|u|https://...`.
  - Requires HTTPS. No extra Clausen plugin or installer needed.
  - Because auth uses the scoped opaque URL token (not Basic Auth cookies), users usually do not receive a separate password prompt.
- **Microsoft Word (macOS):**
  - Works with `ms-word:ofe|u|https://...` or pasting the WebDAV URL via **File → Open** / Finder **Connect to Server (⌘K)**.
  - Older macOS Office versions sometimes require manual copy/paste of the WebDAV URL.
- **LibreOffice Writer (Linux / Windows / macOS):**
  - Open via **File → Open Remote → WebDAV** using the copied HTTPS URL.
  - Note: Linux does not register `ms-word:` protocol handlers by default; use **Copy** in Clausen's dialog.
- **Cold-Start Consideration (Railway Free):**
  - If the Railway `api` service is asleep when Word first opens the link, the first request may take a few seconds to wake. Once awake, saves are immediate.
- **Token Expiration:**
  - Default `WEBDAV_TOKEN_TTL_MINUTES=120`. If a user keeps Word open longer than 2 hours before saving, they simply click **Open in Desktop Application** again to get a fresh link.

## End-to-End Microsoft Word Testing Checklist

Automated WebDAV protocol tests (`backend/tests/test_templates_webdav_infra.py`) already verified `OPTIONS`, `PROPFIND`, `GET`, `HEAD`, `LOCK`, corrupt `PUT` rejection (`422`), valid `PUT` auto-versioning (`v1` → `v2`), duplicate `PUT` deduplication (`204`), `UNLOCK`, and version restore (`v3`).

To verify with the **real desktop Microsoft Word client** (must be run on Windows or macOS against your HTTPS deployment):

1. Open a contract in Clausen with a `.docx` draft generated from a template.
2. Click **Open in Desktop Application** → allow the browser to open Microsoft Word.
3. Confirm the document opens in editable mode (not Read-Only).
4. In Clausen (second browser tab), refresh the contract's **Documents** tab and confirm the **locked** warning banner appears showing the lock holder & expiration time.
5. Make a small text edit in Microsoft Word and press **Save** (`Ctrl+S` / `⌘S`).
6. Refresh Clausen and confirm **v2** appears with source **`Desktop edit`**.
7. Make a second edit, save again, and confirm **v3** appears.
8. Close Microsoft Word and confirm the lock is released (or click **Release Lock** if abandoned).
9. Click **Restore** on **v1** and confirm **v4** is created containing the original draft while **v1–v3** remain intact in history.
