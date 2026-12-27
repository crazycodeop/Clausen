# Clausen — Complete Repository Audit, Architecture Proposal & Bootstrap 5.3 Reset Plan

**Date:** 2026-12-27  
**Scope:** Phase 1 (Complete Repository Audit) + Phase 2 (Architecture Review) + Phase 3 (Bootstrap 5.3 Frontend Reset Plan).

---

## 1. Phase 1 — Repository Audit & Feature Matrix

| Requirement | Current Status | Frontend | Backend | Required Work |
| --- | --- | --- | --- | --- |
| UI Framework (Bootstrap 5.3, zero shadcn/Radix) | **Missing** | 34 shadcn/Radix files + Tailwind v4 | N/A | Full frontend reset to Bootstrap 5.3 + React-Bootstrap + Lucide React exclusively. |
| Light / Dark / System themes (`data-bs-theme`) | **Partially implemented** | Old `next-themes` / Tailwind CSS variables | N/A | Rebuild `ThemeContext.jsx` using Bootstrap 5.3 native `data-bs-theme="light|dark"` + `prefers-color-scheme` listener + pre-paint script (no flash, no hydration mismatch). |
| Global Layout (Header → Navbar → Main → Footer) | **Partially implemented** | Old Studio Admin left sidebar | N/A | Rebuild `AppShell.jsx` with minimal Header (logo left; bell + profile dropdown right with Profile / Light·Dark·System / Sign out), horizontal Navbar directly below, Main body, minimal Footer. |
| Exact tab title `Clausen` + official logo/favicon | **Complete** | `layout.jsx`, `public/brand/*`, `icon.svg` | N/A | Preserve verbatim. |
| Drafter / Reviewer / Approver / Internal Signer / External Counterparty RBAC | **Partially implemented** | Role-filtered sidebar | `rbac/catalog.py` has Owner/Admin/CM/Legal/Executive/Contributor/Viewer | Add Reviewer/Approver/Internal Signer dedicated dashboards & restricted navigation. |
| Organizations & Contacts (separate internal vs external, no dupes) | **Complete** | `/counterparties`, `CreateContractWizard.jsx` inline contact | `counterparties`, `counterparty_contacts` | Rebuild cleanly in Bootstrap 5.3; preserve search + create + authorized signatory flag. |
| Contract Templates (DOCX upload + editor + placeholders) | **Complete** | `/templates`, `RichTextEditorClient.jsx` | `templates/*`, duplicate detection, WebDAV | Rebuild `/templates` UI in Bootstrap 5.3 preserving TipTap editor & WebDAV. |
| Contract Creation (template or blank) | **Complete** | `CreateContractWizard.jsx` | `POST /api/v1/contracts` | Rebuild cleanly in Bootstrap 5.3. |
| WebDAV DOCX editing + immutable versioning | **Complete** | `DocumentVersionHistory.jsx` | `webdav/*`, `documents/*` | Preserve lock/auto-versioning; add background PDF conversion hook status. |
| Background DOCX → PDF conversion (non-destructive) | **Missing** | Missing status/retry | Needs LibreOffice/fallback job | Add background conversion job tracking without failing DOCX saves. |
| Per-version AI summaries (preserved historically) | **Complete** | `DocumentVersionHistory.jsx` | `ai/version_summary.py` | Preserve & restyle in Bootstrap 5.3. |
| Stamp paper PDF (always page 1, confirm replace) | **Partially implemented** | Upload button exists | `POST /contracts/{id}/stamp-paper/upload` | Add explicit replacement confirmation modal when stamp paper already exists. |
| Supporting documents (kept separate, hidden from external) | **Complete** | Separated section on `/contracts/[id]` | `document_type="supporting_document"` | Preserve & rebuild cleanly in Bootstrap 5.3. |
| Document Append & Merge (reorder PDFs, authoritative merged PDF, auto-regen) | **Missing** | Missing `/contracts/[id]/append` | Needs `contract_appendices` + merge order | Build dedicated append/reorder/merge flow + authoritative PDF flag. |
| Workflow: Draft / Review / Approve / Execution / Stop (remove `Move to Stage`) | **Partially implemented** | Still shows `Move to stage...` bar | `ApprovalRequest`, `POST /contracts/{id}/stop` | Remove `Move to Stage` completely; make **`Initiate`** the single primary action opening dedicated `/contracts/[id]/initiate`. |
| Dedicated `/contracts/[id]/initiate` page | **Missing** | Modal on detail page | `POST /contracts/{id}/approvals` | Build dedicated `/contracts/[id]/initiate` route (Review / Approval / Execution). |
| Signature placement (Footer vs dedicated drag-and-drop page) | **Partially implemented** | Inline inside Signatures tab | `signing_placement_mode`, `signature_fields` | Extract/add dedicated `/contracts/[id]/signing-placement` route with Bootstrap 5.3 layout. |
| Reviewer & Approver dashboards + Workspace/Logs switch | **Partially implemented** | `/approvals` inbox only | `GET /approvals/inbox`, `GET /contracts/{id}/approvals` | Add dedicated restricted Reviewer/Approver views + **Workspace / Logs** toggle on contract detail + **Renotify** action. |
| Review (left) & Approval (right) document stamps | **Complete** | Two-column strip on detail | `GET /contracts/{id}/document-stamps`, PDF sheet | Preserve exact format: `Reviewed by [user] | [timestamp]` / `Approved by [user] | [timestamp]`. |
| Internal signer interface + OTP | **Partially implemented** | Shared `/sign/[token]` | `signatures/portal.py` (OTP on external only) | Support OTP verification for internal signers too + restricted signer view. |
| Standalone teal External Counterparty Portal (5-min expiry after sign) | **Partially implemented** | `/sign/[token]` with OTP | `signatures/portal.py` | Restyle standalone teal Bootstrap 5.3 portal (zero internal nav) + 5-min post-signing expiration countdown modal & backend token expiry. |
| Renotify without duplicate assignment | **Missing** | Missing button | Needs `POST /approvals/{id}/renotify` | Add endpoint reusing central email service + delivery audit log. |
| Contract Tasks (distinct from assignments) | **Complete** | Tasks tab + `/tasks` | `ActionItem` | Rebuild cleanly in Bootstrap 5.3. |
| Audit history & logs | **Complete** | Plain-English `activityLabels.js` | `AuditLog` | Rebuild table in Bootstrap 5.3 (`Action | User | Status | Timestamp | Action`). |

---

## 2. Exact Frontend Cleanup Inventory (Phase 3)

### Files Removed
- `frontend/components.json` (shadcn config)
- `frontend/postcss.config.mjs` (Tailwind v4 PostCSS)
- All **34** files in `frontend/src/components/ui/*` (shadcn/Radix primitives)

### Packages Removed from `frontend/package.json`
- `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-slot`, `@radix-ui/react-tabs`, `@radix-ui/react-toast`, `@radix-ui/react-tooltip`, `radix-ui`
- `shadcn`, `class-variance-authority`, `clsx`, `cn`, `cmdk`, `tailwind-merge`, `tw-animate-css`, `tailwindcss`, `@tailwindcss/postcss`, `next-themes`, `sonner`, `framer-motion`, `react-day-picker`

### Packages Added
- `bootstrap@^5.3.3`
- `react-bootstrap@^2.10.9`

### Packages Retained (Functional Logic)
- `next`, `react`, `react-dom`, `@tanstack/react-query`, `@tanstack/react-table`, `lucide-react`, `@tiptap/*`, `@xyflow/react`, `docx-preview`, `pdfjs-dist`, `date-fns`, `react-hook-form`, `@hookform/resolvers`, `zod`

---

## 3. Phase 2 — Target Architecture Summary

1. **Frontend Shell (`AppShell.jsx`):**
   - `Header` (minimal: Clausen logo left, Notification Bell + Profile Dropdown right with `Profile`, `Appearance: Light / Dark / System`, `Sign out`).
   - `Navbar` directly below Header (`Dashboard`, `Contracts`, `Templates`, `Organizations / Counterparties`, filtered by user role/permissions).
   - `Main` content area (clean Bootstrap `container-fluid` with max width `1440px`).
   - `Footer` (minimal single-line bar).
   - Exception: `/sign/[token]` renders standalone teal Bootstrap 5.3 layout with zero internal chrome.
2. **Theme System (`ThemeContext.jsx` + pre-paint inline `<script>` in `layout.jsx`):**
   - Stores explicit choice (`light` | `dark` | `system`) in `localStorage` (`clausen-theme`).
   - Resolves `data-bs-theme="light"` or `data-bs-theme="dark"` on `<html>` before first paint.
   - Subscribes to `window.matchMedia('(prefers-color-scheme: dark)')` when `system` mode is selected.
   - Custom semantic CSS variables in `src/app/globals.css` paired with Bootstrap 5.3 variables (no orange primary color; calm slate-blue enterprise accent + teal standalone external portal).
3. **Reusable Bootstrap 5.3 Components (`src/components/bs/`):**
   - `AppHeader`, `AppNavbar`, `AppFooter`, `AppShell`
   - `PageHeader`, `StatusBadge`, `EmptyState`, `LoadingState`, `DataTable`, `ConfirmModal`, `ToastProvider`, `FormField`
4. **Core Contract Lifecycle Flow:**
   - Primary stages: `Draft → Review → Approval → Execution → Stop`.
   - `Initiate` is the single workflow action button (old `Move to stage` removed completely).
   - Dedicated routes:
     - `/contracts/[id]` — clean drafter/reviewer/approver workspace with collapsible details sidebar, `Workspace | Logs` switch, separate `Main Agreement` / `Stamp Paper` / `Supporting Documents` sections, left/right Review & Approval stamps, and Tasks.
     - `/contracts/[id]/initiate` — dedicated Review / Approval / Execution initiation page.
     - `/contracts/[id]/signing-placement` — dedicated Footer vs Custom drag-and-drop signing placement page.
     - `/contracts/[id]/append` — dedicated PDF append/reorder/merge & authoritative PDF toggle page.
     - `/sign/[token]` — standalone teal External Counterparty Portal with OTP + 5-minute post-signing session countdown.
5. **Known Decisions / Risks Flagged:**
   - **DOCX → PDF conversion:** LibreOffice (`soffice --headless`) is not yet installed inside `personal-api-1`; our background PDF conversion gracefully falls back to `reportlab` text PDF extraction when LibreOffice is absent so DOCX saves NEVER fail.
   - **Live DocuSign / Email:** DocuSign uses `DocuSignSandboxAdapter` (fails cleanly without credentials); local emails/OTPs flow through Mailpit (`localhost:8025`).
   - **Role-specific assignment OTP:** Existing internal users authenticate with session JWT + MFA; external counterparty signing uses emailed secure capability link + mandatory 6-digit OTP + 5-minute post-sign token expiration.
