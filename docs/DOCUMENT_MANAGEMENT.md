# Document Management Engine Architecture

**Document Status:** Phase 0 Baseline  
**Module:** `backend/app/modules/documents`  
**Design Goal:** Independent, reusable, immutable-versioned document subsystem backed by private S3-compatible object storage (MinIO locally, Cloudflare R2 hosted).

---

## 1. Core Principles

1. **Zero Local Persistence:** Sensitive contracts and attachments NEVER persist on application container disks. Any temporary scratch file created during OCR/conversion runs inside an ephemeral `/tmp` subdirectory that is deterministically cleaned up in a `finally` block.
2. **Immutable Versions:** Replacing a file creates a new `document_versions` row (`version_number + 1`). Previous binaries remain intact for auditability, comparison, and instant restoration.
3. **Direct Client-to-Storage Transfers:** Uploads and downloads stream directly between the user's browser and MinIO/R2 via short-lived presigned URLs, avoiding API memory pressure on 512 MB instances.
4. **Integrity Verification:** Clients compute (or server computes during async ingest) SHA-256 checksums stored on `document_versions.sha256_checksum`.

---

## 2. Supported File Types & Validation

| Category | Extensions / MIME Types | Max Size (Default Org Policy) | Processing Pipeline |
| :--- | :--- | :--- | :--- |
| **PDF (Digital & Scanned)** | `.pdf` (`application/pdf`) | 50 MB | `pypdf` text extraction; if extracted text density < threshold -> Tesseract OCR fallback |
| **Word Documents** | `.docx` (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`), `.doc` | 25 MB | `python-docx` XML text & paragraph extraction; LibreOffice PDF preview generation (worker mode) |
| **Spreadsheets & Data** | `.xlsx`, `.csv` | 25 MB | `openpyxl` / `csv` cell text extraction for search indexing |
| **Plain Text / Markdown** | `.txt`, `.md` | 10 MB | Direct UTF-8 decode & indexing |
| **Images** | `.png`, `.jpg`, `.jpeg`, `.webp`, `.tiff` | 20 MB | Tesseract OCR text extraction (worker mode) |

- **Security Validations at `upload-intent` & `finalize`:**
  - Filename sanitization (strip path traversal, null bytes, control chars).
  - Strict MIME allowlist + magic-byte signature verification (first 4 KB checked during worker ingestion to detect disguised executables).
  - Organization `storage_used_bytes + file_size_bytes <= storage_quota_bytes` enforcement before issuing presigned PUT URL.
  - Orphan cleanup job purges unfinalized `pending_upload` intents older than 2 hours.

---

## 3. Storage Key Layout & Multipart Support

- **Key Structure:** `orgs/{organization_id}/documents/{document_id}/v{version_number}/{version_id}_{safe_filename}`
- **Single-PUT vs Multipart Resumable:**
  - Files `<= 15 MB`: Single presigned `PUT` URL (15-min TTL, locked `Content-Length` & `Content-Type`).
  - Files `> 15 MB`: S3 Multipart Upload flow (`POST /documents/multipart/init`, chunked presigned part URLs, `POST /documents/multipart/complete`) enabling resilient uploads on slow connections.
- **Downloads & Viewing:**
  - `GET /documents/{id}/versions/{vid}/download-url?disposition=inline|attachment` checks document-level RBAC (`documents:document:read` or `download`), logs download in `audit_logs`, and returns a 5-minute presigned `GET` URL.

---

## 4. Document Processing, OCR & Indexing Pipeline

1. **Stage 1 — Verification:** Worker streams object metadata and verifies magic bytes + SHA-256.
2. **Stage 2 — Text Extraction:**
   - PDF: `pypdf` extracts per-page text preserving page boundaries (`[Page N]`).
   - DOCX: `python-docx` extracts paragraphs, headings, and tables.
   - If PDF yields `< 40` meaningful characters per page on average (scanned PDF) or file is an image:
     - Check `RUNTIME_CAPABILITIES.enable_ocr` (`true` in Docker worker, bounded/disabled in 512 MB `hosted_light` API container).
     - Convert PDF pages to images (`pypdfium2` / `pdftoppm` with 150-200 DPI cap and page limit) -> run `pytesseract` per page -> release memory after each page.
3. **Stage 3 — Preview Rendering (Optional DOCX -> PDF):**
   - In Docker worker mode (`enable_libreoffice=true`), convert `.docx` to a cached preview `.pdf` stored at `orgs/{org_id}/previews/{version_id}.pdf` so `PDF.js` renders DOCX files identically in-browser. On `hosted_light`, frontend falls back to client-side DOCX preview (`docx-preview` or structured HTML extract) without needing LibreOffice!
4. **Stage 4 — Full-Text Search & Chunking:**
   - Populate `document_versions.extracted_text` and `search_vector = to_tsvector('english', extracted_text)`.
   - Split text into page-aware chunks in `document_chunks` and enqueue embedding generation (if embedding provider configured).

---

## 5. Versioning, Comparison (Redlining) & Restoration

- **Version Comparison (`GET /documents/{id}/compare?from_version=1&to_version=2`):**
  - Computes line/word-level structured diff (`difflib` / `diff-match-patch` over extracted structured paragraphs) returning `{hunks: [{type: 'equal'|'insert'|'delete', text, page_hint}]}` for instant side-by-side and inline redline rendering in the Document Viewer.
- **Version Restoration (`POST /documents/{id}/versions/{vid}/restore`):**
  - Never deletes newer versions! Copies/references the historical version's object key (or server-side S3 `copy_object` to new version key) to create `version_number = head + 1` with `source_type = 'restore'` and `restored_from_version_id = vid`.
- **Annotations & Comments:**
  - Anchored to a specific `document_version_id` using normalized PDF page coordinates (`{page, x, y, width, height}` in `[0..1]` percentage space so zoom levels remain accurate) or TipTap text quote selectors.
