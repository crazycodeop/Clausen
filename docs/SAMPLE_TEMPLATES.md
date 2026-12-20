# Clausen Sample Contract Templates

Clausen includes **5 realistic, professionally formatted `.docx` sample contract templates** generated into `backend/sample_templates/` and integrated directly into the **Contract Templates** module (`backend/app/modules/templates/seed.py`).

> **Legal Notice:** All 5 documents are **sample templates** provided strictly for testing, demos, and drafting convenience inside Clausen. They do **not** constitute legal advice and are **not** ready for execution. Qualified legal counsel must review and adapt every agreement to your specific transaction and jurisdiction before signing.

## 1. Included Sample Templates

| # | Template Name | File (`backend/sample_templates/`) | Category | Placeholders |
| --- | --- | --- | --- | --- |
| 1 | **Mutual Non Disclosure Agreement (Sample)** | `01_mutual_nda_sample.docx` | `NDA` | 12 |
| 2 | **Master Services Agreement (Sample)** | `02_master_services_agreement_sample.docx` | `MSA` | 15 |
| 3 | **Software Development Agreement (Sample)** | `03_software_development_agreement_sample.docx` | `Vendor` | 17 |
| 4 | **SaaS Subscription Agreement (Sample)** | `04_saas_subscription_agreement_sample.docx` | `Customer` | 16 |
| 5 | **Statement of Work (Sample)** | `05_statement_of_work_sample.docx` | `Custom` | 18 |

Every template uses Clausen's exact `{{placeholder}}` syntax (compatible with `docxtpl` and `extract_placeholders_from_docx`) and includes headers, footers, a legal review notice callout, summary key-value tables, numbered sections, milestone/deliverable tables (where applicable), and two-column signature blocks.

## 2. How to Load the Sample Templates

Templates are **strictly tenant-isolated** — loading samples into one organization never exposes them to any other organization. Re-running the seeder is idempotent and will not create duplicates.

### Option A: From the UI (Recommended)

1. Sign in to Clausen at `http://localhost:3000`.
2. Navigate to **Contract Templates** (`/templates`).
3. Click **Load Sample Templates** (in the top-right header or the empty state).

### Option B: From the CLI

```bash
docker compose exec api python -m app.modules.templates.seed --email you@example.com
```

Or target a specific organization UUID:

```bash
docker compose exec api python -m app.modules.templates.seed --org-id <organization-uuid>
```

### Regenerating the Source `.docx` Files

```bash
docker compose exec api python scripts/generate_sample_templates.py
```

## 3. Placeholders & Required Fields by Template

> Auto-filled fields in **Create Contract Wizard**: `organization_name` / `party_name` / `provider_legal_name` default to your active organization name; `counterparty_name` / `client_legal_name` default to the selected counterparty's legal name; `contract_title`, `contract_value`, `currency`, `effective_date`, `expiry_date`, and `governing_law` sync from Step 2 (Details).

### Template 1: Mutual Non Disclosure Agreement (Sample)

| Key | Label | Type | Required | Sample / Default Value |
| --- | --- | --- | --- | --- |
| `contract_title` | Agreement Title | text | Yes | `Acme Evaluation Mutual NDA` |
| `provider_legal_name` | Party A Legal Name | organization | Yes | `Northwind Labs Inc.` |
| `client_legal_name` | Party B Legal Name | counterparty | Yes | `Acme Robotics Ltd.` |
| `effective_date` | Effective Date | date | Yes | `2026-02-01` |
| `expiry_date` | Expiry Date | date | Yes | `2027-02-01` |
| `permitted_purpose` | Permitted Purpose | textarea | Yes | `Evaluating a potential business and technology partnership` |
| `confidentiality_term` | Confidentiality Survival Term | select | Yes | `3 years` (`2 years`, `3 years`, `5 years`, `7 years`) |
| `governing_law` | Governing Law | text | Yes | `State of Delaware` |
| `party_signatory_name` | Party A Signatory Name | text | Yes | `Jordan Lee` |
| `party_signatory_title` | Party A Signatory Title | text | No | `Authorized Signatory` |
| `signatory_name` | Party B Signatory Name | text | Yes | `Maya Patel` |
| `counterparty_signatory_title` | Party B Signatory Title | text | No | `Authorized Signatory` |

### Template 2: Master Services Agreement (Sample)

| Key | Label | Type | Required | Sample / Default Value |
| --- | --- | --- | --- | --- |
| `contract_title` | Agreement Title | text | Yes | `Northstar Consulting MSA 2026` |
| `provider_legal_name` | Service Provider Name | organization | Yes | `Northwind Labs Inc.` |
| `client_legal_name` | Client Legal Name | counterparty | Yes | `Northstar Retail Corp.` |
| `effective_date` | Effective Date | date | Yes | `2026-03-01` |
| `expiry_date` | Expiry Date | date | Yes | `2027-02-28` |
| `currency` | Currency | select | Yes | `USD` (`USD`, `EUR`, `GBP`, `INR`) |
| `contract_value` | Estimated Annual Value | currency | Yes | `120000` |
| `payment_terms` | Payment Terms | select | Yes | `Net 30` (`Net 15`, `Net 30`, `Net 45`, `Net 60`) |
| `scope_summary` | Scope Summary | textarea | Yes | `Advisory, implementation, and ongoing technical services under executed Statements of Work` |
| `liability_cap` | Liability Cap | text | Yes | `fees paid in the preceding twelve (12) months` |
| `governing_law` | Governing Law | text | Yes | `State of Delaware` |
| `party_signatory_name` | Provider Signatory Name | text | Yes | `Jordan Lee` |
| `party_signatory_title` | Provider Signatory Title | text | No | `VP Legal` |
| `signatory_name` | Client Signatory Name | text | Yes | `Elena Rostova` |
| `counterparty_signatory_title` | Client Signatory Title | text | No | `Procurement Director` |

### Template 3: Software Development Agreement (Sample)

| Key | Label | Type | Required | Sample / Default Value |
| --- | --- | --- | --- | --- |
| `contract_title` | Project Agreement Title | text | Yes | `Portal Rebuild Development Agreement` |
| `provider_legal_name` | Developer Legal Name | organization | Yes | `Northwind Labs Inc.` |
| `client_legal_name` | Client Legal Name | counterparty | Yes | `Harbor Logistics Ltd.` |
| `effective_date` | Start Date | date | Yes | `2026-04-01` |
| `milestone_1_date` | Milestone 1 Date (Discovery) | date | Yes | `2026-04-30` |
| `milestone_2_date` | Milestone 2 Date (Core Build) | date | Yes | `2026-06-30` |
| `expiry_date` | Target Completion Date | date | Yes | `2026-08-15` |
| `currency` | Currency | select | Yes | `USD` (`USD`, `EUR`, `GBP`, `INR`) |
| `contract_value` | Total Project Fee | currency | Yes | `85000` |
| `payment_terms` | Payment Terms | select | Yes | `Net 30` (`Net 15`, `Net 30`, `Net 45`) |
| `project_scope` | Project Scope | textarea | Yes | `Custom web application design, backend API development, QA testing, and deployment handover` |
| `warranty_period` | Warranty Support Period | select | Yes | `60 days` (`30 days`, `60 days`, `90 days`) |
| `governing_law` | Governing Law | text | Yes | `State of California` |
| `party_signatory_name` | Developer Signatory Name | text | Yes | `Jordan Lee` |
| `party_signatory_title` | Developer Signatory Title | text | No | `Delivery Lead` |
| `signatory_name` | Client Signatory Name | text | Yes | `Daniel Kim` |
| `counterparty_signatory_title` | Client Signatory Title | text | No | `CTO` |

### Template 4: SaaS Subscription Agreement (Sample)

| Key | Label | Type | Required | Sample / Default Value |
| --- | --- | --- | --- | --- |
| `contract_title` | Order / Agreement Title | text | Yes | `Clausen Enterprise Order Form` |
| `provider_legal_name` | SaaS Provider Name | organization | Yes | `Northwind Labs Inc.` |
| `client_legal_name` | Customer Legal Name | counterparty | Yes | `Vertex Bio Inc.` |
| `subscription_plan` | Subscription Plan | select | Yes | `Business` (`Starter`, `Business`, `Enterprise`) |
| `effective_date` | Subscription Start Date | date | Yes | `2026-05-01` |
| `expiry_date` | Subscription End Date | date | Yes | `2027-04-30` |
| `currency` | Currency | select | Yes | `USD` (`USD`, `EUR`, `GBP`, `INR`) |
| `contract_value` | Subscription Fee | currency | Yes | `24000` |
| `payment_terms` | Payment Terms | select | Yes | `Net 30` (`Due on receipt`, `Net 15`, `Net 30`) |
| `sla_uptime` | Service Availability Target | select | Yes | `99.9%` (`99.5%`, `99.9%`, `99.95%`) |
| `renewal_terms` | Renewal Terms | select | Yes | `Auto-renews annually unless cancelled 30 days before expiry` |
| `governing_law` | Governing Law | text | Yes | `State of Delaware` |
| `party_signatory_name` | Provider Signatory Name | text | Yes | `Jordan Lee` |
| `party_signatory_title` | Provider Signatory Title | text | No | `Head of Sales` |
| `signatory_name` | Customer Signatory Name | text | Yes | `Priya Nair` |
| `counterparty_signatory_title` | Customer Signatory Title | text | No | `COO` |

### Template 5: Statement of Work (Sample)

| Key | Label | Type | Required | Sample / Default Value |
| --- | --- | --- | --- | --- |
| `contract_title` | SOW Title | text | Yes | `SOW #01 — Onboarding & Workflows` |
| `parent_agreement_ref` | Parent Agreement Reference | text | Yes | `MSA-2026-001` |
| `provider_legal_name` | Service Provider Name | organization | Yes | `Northwind Labs Inc.` |
| `client_legal_name` | Client Legal Name | counterparty | Yes | `Northstar Retail Corp.` |
| `effective_date` | Start Date | date | Yes | `2026-03-15` |
| `milestone_date` | Primary Execution Milestone Date | date | Yes | `2026-05-01` |
| `expiry_date` | End Date | date | Yes | `2026-06-15` |
| `currency` | Currency | select | Yes | `USD` (`USD`, `EUR`, `GBP`, `INR`) |
| `contract_value` | Total SOW Fees | currency | Yes | `32000` |
| `payment_terms` | Payment Terms | select | Yes | `Net 30` (`Net 15`, `Net 30`, `Net 45`) |
| `project_objectives` | Project Objectives | textarea | Yes | `Implement workflow automation, reporting templates, and user onboarding training` |
| `key_deliverables` | Key Deliverables | textarea | Yes | `Configured environment, integration scripts, test summary, and handover documentation` |
| `client_contact_name` | Client Point of Contact | text | Yes | `Alex Rivera` |
| `governing_law` | Governing Law | text | Yes | `State of Delaware` |
| `party_signatory_name` | Provider Signatory Name | text | Yes | `Jordan Lee` |
| `party_signatory_title` | Provider Signatory Title | text | No | `Principal Consultant` |
| `signatory_name` | Client Signatory Name | text | Yes | `Elena Rostova` |
| `counterparty_signatory_title` | Client Signatory Title | text | No | `Procurement Director` |

## 4. End-to-End Testing Walkthrough

1. Go to **Contract Templates** (`/templates`) and click **Load Sample Templates**. Confirm all 5 templates appear at `v1`.
2. Go to **Contracts** (`/contracts`) and click **Create Contract**.
3. **Step 1 (Template):** Select **Mutual Non Disclosure Agreement (Sample)**.
4. **Step 2 (Details):** Enter a contract title, select or create a counterparty, pick effective/expiry dates, and enter governing law.
5. **Step 3 (Fields):** Review the pre-filled values and complete required signatory/purpose fields.
6. **Step 4 (Review):** Click **Create Contract** — Clausen renders an independent `v1` `.docx` draft with all placeholders replaced and leaves the original template untouched at `v1`.
7. On the contract detail page, inspect the generated document, click **Open in Desktop Application** (see [WEBDAV_LOCAL_SETUP.md](./WEBDAV_LOCAL_SETUP.md)), edit and save in Word or LibreOffice, and refresh **Version History** to confirm `v2` (source: `WebDAV`) is created.
8. Click **Restore** on `v1` and verify `v3` (source: `Restore`) is added without deleting `v1` or `v2`.
