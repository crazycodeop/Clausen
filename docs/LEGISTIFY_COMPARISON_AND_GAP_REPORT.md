# Clausen vs. Legistify — Complete Contract Lifecycle Audit & Gap Report

**Date:** 2026-12-25  
**Benchmark:** Legistify Contract Management Tool ([Product](https://legistify.com/), [Help Center](https://help.legistify.com/en/collections/contract-management-tool))  
**Scope:** Full code-level audit of Clausen's frontend routes, shared components, backend modules, APIs, database schema, RBAC, and end-to-end workflows.  
**Note:** Legistify is used solely as a functional workflow benchmark. Clausen keeps its own branding, Studio Admin design language, Lucide React icons, and architecture.

---

## Classification Key

- **Complete** — Fully implemented end to end (UI + API + DB + permissions + audit) and verified.
- **Partial** — Implemented but missing key workflow steps, UX integration, or guardrails.
- **Backend Only** — API and DB models exist, not yet exposed or connected in the UI.
- **UI Only** — Visual element exists without complete backend enforcement.
- **Missing** — Not implemented yet.

---

## 1. Feature Comparison Matrix

### A. Contract Request & Intake

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Contract request creation | Guided request form | **Complete** | `/contracts`, `CreateContractWizard.jsx`, `POST /api/v1/contracts` |
| Category & contract type selection | Required | **Complete** | `ContractCategory`, `GET /api/v1/contracts/categories` |
| Template selection during creation | Pre-approved templates | **Complete** | `CreateContractWizard.jsx`, `template_id` on `POST /api/v1/contracts` |
| Third-party draft upload during intake | Upload DOCX/PDF | **Partial** | Upload works on `/contracts/[id]` **Documents** tab after creation; streamlined intake linkage exists |
| Counterparty & POC selection | External org + contacts | **Complete** | `ContractParty`, `ContractContact`, `GET /api/v1/counterparties` |
| Internal party selection & owner | Internal org + POC + owner | **Complete** | `ContractParty` (`internal`), `owner_user_id` |
| Reviewers & followers | Assign reviewers & followers | **Partial** | Reviewers exist via `ApprovalRequest`; **followers missing** |
| Supporting document attachments | Multiple attachments | **Complete** | `Document`, `POST /api/v1/documents/upload-intent` |
| Submit request for approval | Integrated intake approval | **Complete** | `POST /api/v1/contracts/{id}/approvals`, `ContractApprovalsTab.jsx` |

### B. Contract Templates

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Template creation & DOCX upload | Editor + DOCX import | **Complete** | `/templates`, `POST /api/v1/templates`, `POST /api/v1/templates/upload` |
| Rich browser editor | Multi-page editor | **Complete** | `RichTextEditorClient.jsx` (TipTap v2, multi-page sheets, save/autosave) |
| Dynamic field placeholders | Text, number, date, dropdown, multi-select, file, conditional | **Partial** | `variables_schema` supports text/number/date/currency/dropdown/org refs; conditional visibility & default reviewers/signatories **missing** |
| Required/optional validation | Block draft generation | **Complete** | `strict_required=True` in `templates/service.py` |
| Duplicate detection | Prevent redundant templates | **Complete** | `templates/duplicates.py`, `POST /api/v1/templates/check-duplicates` |
| Activation, archiving & versioning | Immutable versions | **Complete** | `TemplateVersion`, `PATCH /api/v1/templates/{id}`, archive/restore |
| WebDAV desktop editing | Word / LibreOffice sync | **Complete** | `POST /api/v1/templates/{id}/webdav-session`, `webdav/router.py` |
| Department / org access scope | Controlled visibility | **Partial** | `access_scope` exists on `Template`; department-level allowlist **not yet enforced** |

### C. Drafting & Negotiation

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Generate draft from template | Independent contract copy | **Complete** | `POST /api/v1/templates/{id}/generate` |
| Upload third-party drafts | Versioned external drafts | **Complete** | `Document`, `DocumentVersion`, `FileDropzone.jsx` |
| Desktop editing via WebDAV | Lock, edit, auto-version | **Complete** | `webdav/router.py`, `DocumentVersionHistory.jsx` |
| Immutable document versioning | Auto-increment + restore | **Complete** | `DocumentVersion`, `POST /documents/{id}/versions/{ver_id}/restore` |
| Compare two document versions | Redline / diff view | **Backend Only** | `GET /api/v1/documents/{id}/compare` exists; **no UI viewer yet** |
| Contract comments & @mentions | Threaded comments | **Partial** | `ContractComment`, `POST /contracts/{id}/comments` + drawer; richer tab needed |
| Action items / follow-up tasks | Assignable tasks | **Backend Only** | `ActionItem`, `POST /contracts/{id}/action-items` exist; **no Tasks tab or To Do page yet** |
| External counterparty review link | Token-scoped comment link | **Backend Only** | `ExternalCollaborationLink` + `/external-review/[token]` exist; **no UI button on contract page** |
| Draft stage tagging | Internal / shared / negotiated / approved | **Missing** | Needed on `DocumentVersion` (`draft_stage`) |

### D. Internal Approval Workflows

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Visual workflow builder | Multi-step graph builder | **Complete** | `/workflows`, `Workflow`, `WorkflowNode`, `WorkflowEdge` |
| Sequential / Parallel (All & Any) | All modes supported | **Complete** | `workflows/engine.py`, `ContractApprovalsTab.jsx` |
| Approve / Request Revision / Reject | Mandatory remarks on revise/reject | **Complete** | `POST /api/v1/approvals/{id}/decide` (`422 REMARKS_REQUIRED`) |
| Multi-round revision & resubmit | Full round history + audit | **Complete** | `GET /api/v1/contracts/{id}/approvals`, `ContractApprovalsTab.jsx` |
| Separate creation / edit / sign approvals | Stage-typed workflows | **Missing** | Needed `approval_stage` on `ApprovalRequest` |
| Lock editing while approval pending | Block edit compliance toggle | **Missing** | Needed `lock_editing` on `ApprovalRequest` + backend guard |
| Approval deadlines & delegation | SLA + delegation | **Backend Only** | `due_at`, `escalate_to_user_id`, `POST /approvals/{id}/delegate` exist |

### E. Clause-Level Review & Approval

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Identify clause deviation | Clause ref, standard vs proposed text | **Missing** | New `clause_deviations` table + API + UI |
| Impact & severity tracking | Legal/commercial impact | **Missing** | Included in `clause_deviations` |
| Assign stakeholder & approve/reject | Dedicated clause decision + remarks | **Missing** | `POST /contracts/{id}/deviations/{dev_id}/decide` |
| Clause deviation audit history | Logged to contract timeline | **Missing** | Logged to `AuditLog` with plain-English labels |

### F. Contract Repository

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Search, filter, sort, pagination | Full repository table | **Complete** | `/contracts`, `DataTable`, `GET /api/v1/contracts` |
| Stage quick-tabs | All / Draft / Review / Negotiation / Executed / Expired / Archived | **Partial** | Single status dropdown only; quick stage tabs needed |
| Saved filter views | Shareable saved views | **Backend Only** | `SavedFilter`, `GET/POST /api/v1/reports/saved-filters` exist; **no UI on `/contracts`** |
| Bulk archive | Multi-select bulk actions | **Complete** | `DataTable` selectable + bulk archive |
| Contract relationships | Parent/child, renewal, amendment | **Backend Only** | `ContractRelationship` exists; **not displayed on `/contracts/[id]`** |

### G. Contract Workspace (`/contracts/[id]`)

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Overview, metadata, stage dots | Flow-based stage tracker | **Complete** | `ContractStageProgress.jsx` |
| Documents & WebDAV versions | Real DOCX/PDF preview + history | **Complete** | `DocumentFileViewer.jsx`, `DocumentVersionHistory.jsx` |
| Parties (internal + external) & followers | Unified stakeholder list | **Partial** | Internal + external orgs work; **followers missing** |
| Approvals & clause deviations | Multi-round + clause level | **Partial** | Multi-round done; **clause deviations missing** |
| Tasks & Obligations tab | In-context deliverables & tasks | **Missing** | Only available globally on `/renewals`, not inside contract |
| Related contracts trail | Amendment & renewal lineage | **Missing** | Backend exists, not rendered in Overview |
| Signatures & placement | Footer + drag-from-button custom | **Complete** | `SignaturePlacementEditor.jsx`, `/sign/[token]` |
| Audit trail (plain English) | Who, what, remarks, IP, when | **Complete** | `activityLabels.js`, `GET /contracts/{id}/timeline` |

### H. Centralized To Do & Task Management

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Unified To Do queue | Approvals, tasks, obligations, signatures, renewals, overdue | **Partial** | Dashboard shows approvals only; **dedicated `/tasks` page missing** |

### I. E-Signature & Execution

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Multi-party sequential/parallel signing | Internal + external signers | **Complete** | `signatures/router.py`, `signatures/portal.py`, `/sign/[token]` |
| Counterparty signing portal (no login) | Secure emailed link | **Complete** | `/sign/[token]` |
| Signed PDF + audit certificate | Immutable signed artifact | **Complete** | Generated in `signatures/portal.py` |
| Block signing until approvals complete | Pre-execution compliance gate | **Missing** | Need guard in `POST /api/v1/signatures/requests` |
| Resend signing reminder | One-click reminder + audit log | **Missing** | Need `POST /api/v1/signatures/requests/{id}/remind` |
| DocuSign Sandbox adapter | Real provider adapter | **Complete** | `DocuSignSandboxAdapter` (fails cleanly when creds unset) |

### J. Post-Execution Management

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Renewal workflow dialog | Reuse/new template, dates, value, link | **Partial** | One-click silent POST; **structured dialog needed** |
| Amendment workflow dialog | Reason, date, link to parent | **Partial** | One-click silent POST; **structured dialog needed** |
| Termination workflow dialog | Termination date + mandatory reason | **Partial** | One-click silent POST; **missing date/reason fields & dialog** |
| Obligations & expiry reminders | Automated sweep + evidence | **Complete** | `renewals/router.py`, `/renewals` |

### K. AI & Contract Intelligence

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Metadata extraction & risk summary | Grounded in document chunks | **Complete** | `/ai`, `ContractContextDrawer.jsx`, `ai/service.py` |
| Playbooks & rule checking | Org/category rulebooks | **Complete** | `AIPlaybook`, `AIPlaybookRule`, `/ai/playbooks` |
| Human verification gate | Never silently mutates contract | **Complete** | `POST /ai/tasks/{id}/verify` |

### L. Reporting & Insights

| Feature | Legistify Benchmark | Clausen Status (Pre-Enhancement) | Route / API / Models |
| --- | --- | --- | --- |
| Portfolio KPIs & stage/category charts | Real PostgreSQL metrics | **Complete** | `GET /api/v1/analytics/dashboard`, `/reports` |
| External-only top counterparties | Exclude internal org from exposure | **Partial** | Currently includes `party_role = 'internal'` (**bug**) |
| Team workload & lifecycle duration | Approvals/tasks/owners + cycle time | **Missing** | Needs backend aggregation in `reports/router.py` |
| CSV & PDF exports | Persistent downloadable exports | **Complete** | `POST /api/v1/reports/exports` |

---

## 2. Prioritised Gap Implementation Plan (Executed in This Cycle)

1. **Migration `20261225_0011`**: Add `clause_deviations`, `contract_followers`, `approval_requests.approval_stage`, `approval_requests.lock_editing`, `document_versions.draft_stage`, `contracts.termination_date`, `contracts.termination_reason`.
2. **Stage 1 — Centralized To Do (`/tasks`), Stage-Typed Approvals, Edit Lock & Contract Tasks/Obligations Tab**:
   - `GET /api/v1/todo` aggregating approvals, action items, obligations, pending signatures, upcoming renewals, and overdue counts.
   - `approval_stage` (`creation` / `editing` / `signing` / `clause_deviation`) + `lock_editing` guard blocking edits while locked approval is pending.
   - New `/tasks` page in sidebar + new **Tasks & Obligations** tab in `/contracts/[id]`.
3. **Stage 2 — Clause-Level Deviation Approvals, Version Comparison UI, Draft Stage Tagging, External Review UI & Followers**:
   - `GET/POST /api/v1/contracts/{id}/deviations` & `POST /api/v1/contracts/{id}/deviations/{dev_id}/decide` (mandatory remarks on reject, full audit trail).
   - `GET/POST/DELETE /api/v1/contracts/{id}/followers` inside **Parties** tab.
   - `PATCH /api/v1/documents/{doc_id}/versions/{ver_id}/stage` + **Compare Versions** dialog wired to existing `GET /documents/{id}/compare`.
   - **Share for External Review** button wired to existing `POST /contracts/{id}/external-links`.
4. **Stage 3 — Signing Approval Guard & Reminders, Structured Post-Execution Dialogs, Related Contracts Trail, Repository Stage Tabs & Saved Views, Analytics Fixes**:
   - Block `POST /api/v1/signatures/requests` if pending/rejected approvals or open/rejected clause deviations exist (`422 APPROVAL_REQUIRED`), with explicit audited owner override option.
   - `POST /api/v1/signatures/requests/{id}/remind` to re-email pending signers.
   - Structured **Renew**, **Amend**, and **Terminate** dialogs + **Related Contracts** panel in `/contracts/[id]`.
   - Exclude `party_role = 'internal'` from `top_counterparties` + add `team_workload`, `executed_count`, `rejected_count`, and `avg_creation_to_execution_days` to `/analytics/dashboard`.
   - Stage quick-tabs & Saved Filter Views UI on `/contracts`.
