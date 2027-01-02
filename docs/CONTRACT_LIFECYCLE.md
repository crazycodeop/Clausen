# Contract Lifecycle and Compare Versions

## 1. Lifecycle Stages
Clausen supports:
1. Creation & template selection (`templates` → `contracts`)
2. Immutable drafting & versioned DOCX editing (WebDAV / upload / restore)
3. Collaboration (Internal Only, External Shared, Document Comments, private Notes)
4. Review, clause/risk analysis, redline review & formal approval
5. Signature placement (`Footer` standard or `Custom Sign Placement` with auto-footer initialization on all pages)
6. Signing (DocuSign sandbox/production adapter + OTP-gated signing portal)
7. Executed storage (canonical PDF + final signed version; WebDAV blocks overwriting `executed_contract` documents)
8. Obligations, renewals, expiry, termination & archival

## 2. Document Versioning & Integrity
- Every save creates a new immutable `DocumentVersion` with sequential `version_number` protected by `SELECT ... FOR UPDATE` on the parent `Document` row.
- Each version stores `sha256_checksum`, `source_type`, `uploaded_by_user_id`, `created_at`, and cached canonical PDF (`rendered_pdf_key`).
- Executed documents cannot be overwritten via WebDAV (`403`).

## 3. Hardened Compare Versions
Implemented in `backend/app/modules/documents/diff_engine.py`, `schemas.py`, `service.py`, `frontend/src/lib/visualAlignment.js`, `VisualPdfDiffClient.jsx`, and `CompareVersionsModal.jsx`:
- **Independent Engines & Explicit Statuses:** `text_status`, `formatting_status`, `visual_status`, `overall_status` (`completed` | `partial` | `unavailable` | `failed`), plus `warnings` and `errors`. Failures are **never** silently presented as identical documents.
- **Accurate Text Counts:** Reports `added_lines`, `removed_lines`, `added_words`, `removed_words`, and `changed_paragraphs` (with inline word-level tokens and CRLF normalization).
- **Effective OOXML Formatting & Structure Diff:** Resolves `docDefaults` → style inheritance (`basedOn`) → paragraph style → `rStyle` → direct run overrides across body, tables (incl. nested), headers/footers, footnotes/endnotes, text boxes, section layout/margins, tracked changes (`w:ins`/`w:del`), and embedded media.
- **Content-Aware Visual PDF Compare:** Uses locally bundled `/pdfjs/pdf.worker.min.mjs` (no external CDN), aligns reading-order lines across pages via LCS, verifies ink pixels after translation (`colorDelta >= 28` catches color edits while suppressing subpixel noise), separates direct text/formatting changes from downstream vertical `layout_shift` lines, hides noisy border shifts by default, provides **Side-by-Side**, **Overlay**, and **Wipe** modes, and shows exact OOXML before→after details on hover.
- **Automated Coverage:** `backend/tests/test_compare_versions_hardened.py` (16 tests), `backend/tests/test_compare_versions_scenarios.py` (9 tests), and `frontend/tests/visualAlignment.test.js` (8 tests).
