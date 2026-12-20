# Clausen Local WebDAV & Desktop Editing Setup

This guide explains how to test **Open in Desktop Application** (WebDAV direct editing with automatic versioning) locally at **$0 cost**.

## 1. Local WebDAV Endpoint & Authentication

When you open a contract in Clausen and click **Open in Desktop Application**, the backend calls:

```
POST /api/v1/documents/{document_id}/webdav-session
```

and returns:

- **`webdav_url`:** `${PUBLIC_API_URL}/api/v1/webdav/{opaque_token}/{safe_filename}.docx`
- **`office_uri`:** `ms-word:ofe|u|<webdav_url>` (used by Microsoft Word on Windows and macOS)
- **Authentication:** Opaque, short-lived, document-scoped capability token embedded in the URL path (`WEBDAV_TOKEN_TTL_MINUTES`, default `120` minutes). No external API key or Basic Auth password prompt is required.
- **Protocol Methods Supported:** `OPTIONS`, `PROPFIND`, `GET`, `HEAD`, `PUT`, `LOCK`, `UNLOCK`, `MOVE`, `COPY` (with `DAV: 1, 2` and `MS-Author-Via: DAV` headers).
- **Safety & Reliability:**
  - Exclusive locks prevent concurrent overwrites (`WEBDAV_LOCK_TIMEOUT_SECONDS`, default `1800` seconds).
  - Invalid / corrupted / non-ZIP DOCX payloads are rejected (`422`) without modifying the current version.
  - Identical duplicate saves return `204 No Content` without creating redundant versions.
  - Every valid modified `PUT` automatically creates a new immutable document version (`source_type: "webdav"`).

## 2. Why HTTPS Matters for Microsoft Word

- **Local HTTP (`http://localhost:8000`):** Works for protocol testing (`curl`), **LibreOffice**, and Linux desktop WebDAV clients (`gio` / `davfs2` / Cadaver).
- **Microsoft Word (Windows & macOS):** Refuses to save back to plain `http://` WebDAV URLs (or requires unsafe registry edits) unless the endpoint is served over **valid HTTPS**.

## 3. Free Local HTTPS via Cloudflare Quick Tunnels (No Account, $0)

Cloudflare Quick Tunnels give your local FastAPI server a temporary, valid HTTPS certificate (`https://*.trycloudflare.com`) without creating an account or entering a credit card.

### Step 1: Install `cloudflared`

- **macOS:** `brew install cloudflared`
- **Windows:** `winget install Cloudflare.cloudflared`
- **Linux (Debian/Ubuntu):** Download the official `.deb` package from Cloudflare's releases or follow https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/

### Step 2: Start the Quick Tunnel

Leave this terminal running:

```bash
cloudflared tunnel --url http://localhost:8000
```

Copy the generated HTTPS URL printed in the terminal, for example:

```
https://random-words-here.trycloudflare.com
```

### Step 3: Set `PUBLIC_API_URL` in `.env`

Open your local `.env` file and set:

```env
PUBLIC_API_URL=https://random-words-here.trycloudflare.com
```

*(Note: `docker-compose.yml` passes `.env` to `api` and does not override `PUBLIC_API_URL`.)*

Restart the API container so it picks up the new URL:

```bash
docker compose restart api
```

## 4. Testing Desktop Editing End to End

### Option A: Microsoft Word (Windows / macOS)

1. Open Clausen at `http://localhost:3000`.
2. Open a contract that has a generated `.docx` draft (see [SAMPLE_TEMPLATES.md](./SAMPLE_TEMPLATES.md)).
3. Click **Open in Desktop Application**.
4. Allow the browser to launch Microsoft Word via the `ms-word:ofe|u|...` link.
5. Make a small text change in Word and press **Save** (`Ctrl+S` / `Cmd+S`).
6. Close Word so it releases the WebDAV `LOCK`.
7. Refresh the contract's **Version History** in Clausen — confirm a new version (`v2`, source: **WebDAV**) appears automatically with your updated content.

### Option B: LibreOffice (Linux / macOS / Windows)

1. Copy the WebDAV URL returned by **Open in Desktop Application**.
2. In LibreOffice, open **File → Open** (or run `libreoffice "<webdav_url>"`).
3. Edit the text, press **Save**, and close LibreOffice.
4. Refresh **Version History** in Clausen to verify `v2` was created.

### Option C: Quick Protocol Smoke Test (`curl`)

Replace `<WEBDAV_URL>` with the URL from **Open in Desktop Application**:

```bash
# Verify DAV headers
curl -i -X OPTIONS "<WEBDAV_URL>"

# Verify PROPFIND XML response
curl -i -X PROPFIND -H "Depth: 0" "<WEBDAV_URL>"

# Download current DOCX bytes
curl -o test_draft.docx "<WEBDAV_URL>"
```

## 5. Known Limitations & Honest Compatibility Status

- **Protocol Verification vs Desktop GUI Verification:** Clausen's automated test suite verifies the full HTTP WebDAV lifecycle (`OPTIONS`, `PROPFIND`, `GET`, `HEAD`, `LOCK`, invalid `PUT` rejection `422`, valid `PUT` creating `v2`, duplicate `PUT` returning `204`, `UNLOCK`, and version restore creating `v3`) against a real PostgreSQL + RustFS backend.
- **Microsoft Word GUI testing:** Because automated CI runs headless Linux without Microsoft Word installed, **interactive save-back inside desktop Microsoft Word on Windows/macOS has not been executed in this environment** — verify it on your machine using Step 4 above with the Cloudflare Quick Tunnel.
- **Ephemeral Tunnel URLs:** Cloudflare Quick Tunnel URLs change every time you restart `cloudflared`. Update `PUBLIC_API_URL` and restart `api` whenever you start a new tunnel.
- **Token Hygiene:** Anyone with an unexpired `webdav_url` can read/write that single document until `WEBDAV_TOKEN_TTL_MINUTES` expires, so do not share temporary WebDAV URLs publicly.
