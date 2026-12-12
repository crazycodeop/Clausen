# Database Design Specification

**Document Status:** Phase 0 Baseline  
**Engine:** PostgreSQL 16+ with extensions `pgcrypto` (or UUIDv7/UUIDv4 via app), `pg_trgm`, `pgvector`, `citext` (optional, or normalized lowercase `TEXT`).  
**Multi-Tenancy Model:** Shared schema with mandatory `organization_id`, composite `(organization_id, id)` unique/foreign keys, and PostgreSQL Row-Level Security (RLS).

---

## 1. Global Schema Conventions

1. **Primary Keys:** `id UUID PRIMARY KEY` (generated application-side using UUIDv7 for B-tree index locality, or `gen_random_uuid()` fallback).
2. **Timestamps:** `created_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `updated_at TIMESTAMPTZ NOT NULL DEFAULT now()`, and `deleted_at TIMESTAMPTZ NULL` where soft deletion is supported.
3. **Tenant Isolation Pattern:**
   - Every tenant-owned table includes `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE`.
   - Every tenant-owned parent table defines `UNIQUE (organization_id, id)`.
   - Every child foreign key referencing a tenant-owned parent uses a **composite foreign key** `(organization_id, <parent_id>) REFERENCES <parent_table>(organization_id, id)` so PostgreSQL itself rejects cross-tenant references.
4. **PostgreSQL RLS:** Enabled and forced (`FORCE ROW LEVEL SECURITY`) on all tenant-owned tables, matching `organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid`.

---

## 2. Organizations & Tenancy Tables

### 2.1 `organizations`
- **Purpose:** Top-level tenant workspace entity storing organization profile, settings, and storage quota accounting.
- **Columns:**
  - `id` (`UUID`, PK)
  - `name` (`VARCHAR(200)`, NOT NULL)
  - `slug` (`VARCHAR(100)`, NOT NULL)
  - `legal_name` (`VARCHAR(255)`, NULL)
  - `industry` (`VARCHAR(100)`, NULL)
  - `country_code` (`CHAR(2)`, NULL)
  - `default_currency` (`CHAR(3)`, NOT NULL DEFAULT `'USD'`)
  - `timezone` (`VARCHAR(64)`, NOT NULL DEFAULT `'UTC'`)
  - `contract_number_prefix` (`VARCHAR(32)`, NOT NULL DEFAULT `'CON'`)
  - `contract_number_seq` (`BIGINT`, NOT NULL DEFAULT `0`)
  - `storage_quota_bytes` (`BIGINT`, NOT NULL DEFAULT `1073741824`)
  - `storage_used_bytes` (`BIGINT`, NOT NULL DEFAULT `0`)
  - `settings` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `status` (`VARCHAR(32)`, NOT NULL DEFAULT `'active'`) — `active | suspended | archived`
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_organizations_slug (slug)`
- **Indexes:** `idx_organizations_status (status)`
- **Tenant Isolation:** Root tenant table; users may only read/modify organizations where they hold an active membership.

### 2.2 `departments`
- **Purpose:** Organizational units/teams inside an organization for routing, filtering, and department-scoped RBAC.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `parent_department_id` (`UUID`, NULL)
  - `name` (`VARCHAR(150)`, NOT NULL)
  - `code` (`VARCHAR(50)`, NULL)
  - `head_user_id` (`UUID`, NULL, FK -> `users.id` ON DELETE SET NULL)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, parent_department_id)` -> `departments(organization_id, id)`
- **Unique Constraints:** `uq_departments_org_id (organization_id, id)`, `uq_departments_org_name (organization_id, lower(name))`
- **Indexes:** `idx_departments_org (organization_id)`
- **Tenant Isolation:** `organization_id` + RLS.

### 2.3 `organization_memberships`
- **Purpose:** Associates global `users` with `organizations`, defining membership status and workspace-level state.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `user_id` (`UUID`, NOT NULL, FK -> `users.id` ON DELETE CASCADE)
  - `status` (`VARCHAR(32)`, NOT NULL DEFAULT `'active'`) — `active | suspended | removed`
  - `is_owner` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `job_title` (`VARCHAR(150)`, NULL)
  - `joined_at` (`TIMESTAMPTZ`, NOT NULL DEFAULT `now()`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_org_memberships_org_id (organization_id, id)`, `uq_org_memberships_org_user (organization_id, user_id)`
- **Indexes:** `idx_org_memberships_user (user_id)`, `idx_org_memberships_org_status (organization_id, status)`
- **Tenant Isolation:** RLS allows viewing own memberships across orgs during workspace discovery (`user_id = current_user_id`), and org-wide rows when `organization_id` is set.

### 2.4 `department_memberships`
- **Purpose:** Links organization members to one or more departments.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL)
  - `department_id` (`UUID`, NOT NULL)
  - `membership_id` (`UUID`, NOT NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, department_id)` -> `departments(organization_id, id)`, `(organization_id, membership_id)` -> `organization_memberships(organization_id, id)`
- **Unique Constraints:** `uq_dept_member (organization_id, department_id, membership_id)`
- **Tenant Isolation:** `organization_id` + composite FKs + RLS.

### 2.5 `organization_invitations`
- **Purpose:** Tracks pending user invitations with hashed tokens and pre-assigned roles/departments.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `email` (`VARCHAR(320)`, NOT NULL)
  - `invited_by_user_id` (`UUID`, NOT NULL, FK -> `users.id`)
  - `role_ids` (`JSONB`, NOT NULL DEFAULT `'[]'`)
  - `department_ids` (`JSONB`, NOT NULL DEFAULT `'[]'`)
  - `token_hash` (`VARCHAR(128)`, NOT NULL)
  - `status` (`VARCHAR(32)`, NOT NULL DEFAULT `'pending'`) — `pending | accepted | revoked | expired`
  - `expires_at` (`TIMESTAMPTZ`, NOT NULL)
  - `accepted_at` (`TIMESTAMPTZ`, NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_invitations_token_hash (token_hash)`
- **Indexes:** `idx_invitations_org_email (organization_id, lower(email))`
- **Tenant Isolation:** `organization_id` + RLS.

---

## 3. Users, Authentication, Sessions & MFA Tables

### 3.1 `users`
- **Purpose:** Global human identity table (a user can belong to multiple organizations).
- **Columns:**
  - `id` (`UUID`, PK)
  - `email` (`VARCHAR(320)`, NOT NULL)
  - `full_name` (`VARCHAR(200)`, NOT NULL)
  - `password_hash` (`TEXT`, NULL — NULL allowed for pure OAuth-created accounts until password set)
  - `email_verified_at` (`TIMESTAMPTZ`, NULL)
  - `is_active` (`BOOLEAN`, NOT NULL DEFAULT `true`)
  - `mfa_enabled` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `failed_login_attempts` (`INTEGER`, NOT NULL DEFAULT `0`)
  - `locked_until` (`TIMESTAMPTZ`, NULL)
  - `last_login_at` (`TIMESTAMPTZ`, NULL)
  - `avatar_url` (`TEXT`, NULL)
  - `preferences` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_users_email_lower (lower(email))`
- **Tenant Isolation:** Global identity table; accessed only for self or via `organization_memberships` join.

### 3.2 `oauth_accounts`
- **Purpose:** Stores external OAuth provider links (e.g., Google OIDC `sub`).
- **Columns:** `id` (`UUID`, PK), `user_id` (`UUID`, FK -> `users.id`), `provider` (`VARCHAR(50)`), `provider_account_id` (`VARCHAR(255)`), `provider_email` (`VARCHAR(320)`), `created_at` (`TIMESTAMPTZ`).
- **Unique Constraints:** `uq_oauth_provider_account (provider, provider_account_id)`
- **Indexes:** `idx_oauth_user (user_id)`.

### 3.3 `user_sessions`
- **Purpose:** Tracks active authenticated sessions/devices for visibility and remote revocation.
- **Columns:**
  - `id` (`UUID`, PK)
  - `user_id` (`UUID`, NOT NULL, FK -> `users.id` ON DELETE CASCADE)
  - `active_organization_id` (`UUID`, NULL, FK -> `organizations.id` ON DELETE SET NULL)
  - `ip_address` (`INET`, NULL)
  - `user_agent` (`TEXT`, NULL)
  - `device_label` (`VARCHAR(150)`, NULL)
  - `mfa_verified_at` (`TIMESTAMPTZ`, NULL)
  - `last_active_at` (`TIMESTAMPTZ`, NOT NULL DEFAULT `now()`)
  - `expires_at` (`TIMESTAMPTZ`, NOT NULL)
  - `revoked_at` (`TIMESTAMPTZ`, NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Indexes:** `idx_sessions_user_active (user_id, revoked_at, expires_at)`

### 3.4 `refresh_tokens`
- **Purpose:** Opaque rotating refresh tokens bound to a `user_session` and token family for replay detection.
- **Columns:**
  - `id` (`UUID`, PK)
  - `session_id` (`UUID`, NOT NULL, FK -> `user_sessions.id` ON DELETE CASCADE)
  - `user_id` (`UUID`, NOT NULL, FK -> `users.id` ON DELETE CASCADE)
  - `family_id` (`UUID`, NOT NULL)
  - `token_hash` (`VARCHAR(128)`, NOT NULL)
  - `replaced_by_id` (`UUID`, NULL, FK -> `refresh_tokens.id`)
  - `expires_at` (`TIMESTAMPTZ`, NOT NULL)
  - `used_at` (`TIMESTAMPTZ`, NULL)
  - `revoked_at` (`TIMESTAMPTZ`, NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_refresh_token_hash (token_hash)`
- **Indexes:** `idx_refresh_family (family_id)`, `idx_refresh_session (session_id)`

### 3.5 `user_mfa_methods`
- **Purpose:** Stores enrolled MFA factors (TOTP secrets encrypted with server-side AES-256-GCM).
- **Columns:**
  - `id` (`UUID`, PK)
  - `user_id` (`UUID`, NOT NULL, FK -> `users.id` ON DELETE CASCADE)
  - `method_type` (`VARCHAR(32)`, NOT NULL) — `'totp'`
  - `label` (`VARCHAR(100)`, NOT NULL DEFAULT `'Authenticator App'`)
  - `encrypted_secret` (`TEXT`, NOT NULL)
  - `is_verified` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `verified_at` (`TIMESTAMPTZ`, NULL)
  - `last_used_at` (`TIMESTAMPTZ`, NULL)
  - `last_totp_timestep` (`BIGINT`, NULL — prevents TOTP code replay within same 30s window)
  - `created_at` (`TIMESTAMPTZ`)
- **Indexes:** `idx_mfa_user (user_id, is_verified)`

### 3.6 `user_mfa_recovery_codes`
- **Purpose:** Single-use Argon2id/SHA-256 hashed backup recovery codes for MFA recovery.
- **Columns:** `id` (`UUID`, PK), `user_id` (`UUID`, FK -> `users.id` ON DELETE CASCADE), `code_hash` (`VARCHAR(128)`), `used_at` (`TIMESTAMPTZ`, NULL), `created_at` (`TIMESTAMPTZ`).
- **Indexes:** `idx_mfa_recovery_user (user_id, used_at)`

### 3.7 `email_verification_tokens` & `password_reset_tokens`
- **Purpose:** Short-lived single-use hashed tokens for email verification and password reset.
- **Columns (each):** `id` (`UUID`, PK), `user_id` (`UUID`, FK -> `users.id` ON DELETE CASCADE), `email` (`VARCHAR(320)`), `token_hash` (`VARCHAR(128)`, UNIQUE), `expires_at` (`TIMESTAMPTZ`), `used_at` (`TIMESTAMPTZ`, NULL), `created_at` (`TIMESTAMPTZ`).

### 3.8 `login_attempts`
- **Purpose:** Security audit log of authentication successes and failures.
- **Columns:** `id` (`UUID`, PK), `user_id` (`UUID`, NULL, FK -> `users.id` ON DELETE SET NULL), `email_entered` (`VARCHAR(320)`), `ip_address` (`INET`), `user_agent` (`TEXT`), `outcome` (`VARCHAR(64)` — `success | invalid_password | mfa_required | mfa_failed | locked | unverified`), `created_at` (`TIMESTAMPTZ`).
- **Indexes:** `idx_login_attempts_user_time (user_id, created_at DESC)`, `idx_login_attempts_ip_time (ip_address, created_at DESC)`

---

## 4. Role-Based Access Control (RBAC) Tables

### 4.1 `permissions`
- **Purpose:** Canonical platform permission catalog (`contracts:contract:read`, `documents:document:download`, etc.).
- **Columns:** `id` (`UUID`, PK), `code` (`VARCHAR(120)`, UNIQUE NOT NULL), `module` (`VARCHAR(64)`, NOT NULL), `resource` (`VARCHAR(64)`, NOT NULL), `action` (`VARCHAR(64)`, NOT NULL), `description` (`TEXT`).

### 4.2 `roles`
- **Purpose:** Organization-scoped roles (both seeded system templates and user-created custom roles).
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`), `name` (`VARCHAR(100)`, NOT NULL), `slug` (`VARCHAR(100)`, NOT NULL), `description` (`TEXT`, NULL), `is_system` (`BOOLEAN`, NOT NULL DEFAULT `false`), `created_at`, `updated_at` (`TIMESTAMPTZ`).
- **Unique Constraints:** `uq_roles_org_id (organization_id, id)`, `uq_roles_org_slug (organization_id, slug)`
- **Tenant Isolation:** `organization_id` + RLS.

### 4.3 `role_permissions`
- **Purpose:** Maps permissions to roles within an organization.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`, NOT NULL), `role_id` (`UUID`, NOT NULL), `permission_id` (`UUID`, NOT NULL, FK -> `permissions.id` ON DELETE CASCADE).
- **Foreign Keys:** `(organization_id, role_id)` -> `roles(organization_id, id)` ON DELETE CASCADE.
- **Unique Constraints:** `uq_role_perm (organization_id, role_id, permission_id)`

### 4.4 `user_role_assignments`
- **Purpose:** Assigns roles to users either organization-wide or scoped to a specific `department_id`.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL)
  - `membership_id` (`UUID`, NOT NULL)
  - `role_id` (`UUID`, NOT NULL)
  - `department_id` (`UUID`, NULL — NULL means org-wide; non-NULL scopes role to that department)
  - `assigned_by_user_id` (`UUID`, NULL, FK -> `users.id` ON DELETE SET NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, membership_id)` -> `organization_memberships(organization_id, id)`, `(organization_id, role_id)` -> `roles(organization_id, id)`, `(organization_id, department_id)` -> `departments(organization_id, id)`
- **Unique Constraints:** `uq_user_role_scope NULLS NOT DISTINCT (organization_id, membership_id, role_id, department_id)`

### 4.5 `resource_permissions`
- **Purpose:** Fine-grained resource-level ACL overrides (contract-specific or document-specific `allow` or `deny`).
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL)
  - `resource_type` (`VARCHAR(50)`, NOT NULL) — `'contract' | 'document' | 'template'`
  - `resource_id` (`UUID`, NOT NULL)
  - `subject_type` (`VARCHAR(32)`, NOT NULL) — `'user' | 'department' | 'role'`
  - `subject_id` (`UUID`, NOT NULL)
  - `permission_code` (`VARCHAR(120)`, NOT NULL, FK -> `permissions.code`)
  - `effect` (`VARCHAR(16)`, NOT NULL) — `'allow' | 'deny'`
  - `granted_by_user_id` (`UUID`, NULL, FK -> `users.id`)
  - `expires_at` (`TIMESTAMPTZ`, NULL)
  - `created_at` (`TIMESTAMPTZ`)
- **Indexes:** `idx_resource_perm_lookup (organization_id, resource_type, resource_id, subject_type, subject_id)`

---

## 5. Counterparty CRM Tables

### 5.1 `counterparties`
- **Purpose:** External organizations (vendors, customers, partners, landlords) with tax IDs and parent-subsidiary hierarchy.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `parent_counterparty_id` (`UUID`, NULL)
  - `legal_name` (`VARCHAR(255)`, NOT NULL)
  - `trade_name` (`VARCHAR(255)`, NULL)
  - `registration_number` (`VARCHAR(100)`, NULL)
  - `gstin` (`VARCHAR(32)`, NULL)
  - `pan` (`VARCHAR(32)`, NULL)
  - `tax_id_other` (`VARCHAR(64)`, NULL)
  - `registered_address` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `billing_address` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `country_code` (`CHAR(2)`, NULL)
  - `industry` (`VARCHAR(120)`, NULL)
  - `website` (`VARCHAR(255)`, NULL)
  - `organization_type` (`VARCHAR(64)`, NOT NULL DEFAULT `'vendor'`)
  - `status` (`VARCHAR(32)`, NOT NULL DEFAULT `'active'`)
  - `notes` (`TEXT`, NULL)
  - `custom_fields` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `created_by_user_id` (`UUID`, NULL, FK -> `users.id`)
  - `created_at`, `updated_at`, `deleted_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, parent_counterparty_id)` -> `counterparties(organization_id, id)`
- **Unique Constraints:** `uq_counterparties_org_id (organization_id, id)`
- **Indexes:**
  - `idx_counterparties_org_name_trgm` GIN (`legal_name gin_trgm_ops`) for duplicate detection & search
  - `idx_counterparties_org_gstin (organization_id, gstin)` WHERE `gstin IS NOT NULL`
  - `idx_counterparties_org_pan (organization_id, pan)` WHERE `pan IS NOT NULL`
- **Tenant Isolation:** `organization_id` + composite FK + RLS.

### 5.2 `counterparty_contacts`
- **Purpose:** Unlimited POCs and authorized signatories belonging to a counterparty organization.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL)
  - `counterparty_id` (`UUID`, NOT NULL)
  - `full_name` (`VARCHAR(200)`, NOT NULL)
  - `email` (`VARCHAR(320)`, NULL)
  - `phone` (`VARCHAR(50)`, NULL)
  - `designation` (`VARCHAR(120)`, NULL)
  - `department` (`VARCHAR(120)`, NULL)
  - `contact_type` (`VARCHAR(64)`, NOT NULL DEFAULT `'business'`) — `business | legal | billing | signatory | technical`
  - `is_primary` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `is_authorized_signatory` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `is_active` (`BOOLEAN`, NOT NULL DEFAULT `true`)
  - `notes` (`TEXT`, NULL)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, counterparty_id)` -> `counterparties(organization_id, id)` ON DELETE CASCADE
- **Unique Constraints:** `uq_cp_contacts_org_id (organization_id, id)`
- **Indexes:** `idx_cp_contacts_cp (organization_id, counterparty_id)`, `idx_cp_contacts_email (organization_id, lower(email))`

### 5.3 `counterparty_documents`
- **Purpose:** Associates supporting KYC/tax/compliance documents (`documents`) with a `counterparty`.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `counterparty_id` (`UUID`), `document_id` (`UUID`), `document_category` (`VARCHAR(64)` — `kyc | gst_cert | pan | w9 | nda | other`), `created_at` (`TIMESTAMPTZ`).
- **Foreign Keys:** `(organization_id, counterparty_id)` -> `counterparties(organization_id, id)`, `(organization_id, document_id)` -> `documents(organization_id, id)`.

---

## 6. Contracts & Flexible Lifecycle Tables

### 6.1 `contract_categories`
- **Purpose:** Org-specific contract classifications (seeded with NDA, MSA, SLA, Employment, Vendor, Customer, Purchase, Partnership, Lease, Custom).
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`, FK -> `organizations.id`), `name` (`VARCHAR(100)`), `slug` (`VARCHAR(100)`), `description` (`TEXT`), `is_system` (`BOOLEAN`), `is_active` (`BOOLEAN`, DEFAULT `true`), `created_at` (`TIMESTAMPTZ`).
- **Unique Constraints:** `uq_contract_categories_org_id (organization_id, id)`, `uq_contract_categories_slug (organization_id, slug)`.

### 6.2 `contract_statuses`
- **Purpose:** Organization-configurable lifecycle statuses (allowing custom names, colors, order, and semantic category).
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `name` (`VARCHAR(100)`, NOT NULL)
  - `slug` (`VARCHAR(100)`, NOT NULL)
  - `semantic_group` (`VARCHAR(32)`, NOT NULL) — `draft | review | negotiation | approval | signing | active | terminated | expired | archived`
  - `color_token` (`VARCHAR(32)`, NOT NULL DEFAULT `'neutral'`)
  - `sort_order` (`INTEGER`, NOT NULL DEFAULT `0`)
  - `is_default_initial` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `enforce_explicit_transitions` (`BOOLEAN`, NOT NULL DEFAULT `false` — `false` = permissive forward/backward movement)
  - `is_active` (`BOOLEAN`, NOT NULL DEFAULT `true`)
  - `created_at`, `updated_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_contract_statuses_org_id (organization_id, id)`, `uq_contract_statuses_slug (organization_id, slug)`

### 6.3 `contract_status_transitions`
- **Purpose:** Optional configured transition rules when an organization enables `enforce_explicit_transitions = true` on a status.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `from_status_id` (`UUID`), `to_status_id` (`UUID`), `requires_reason` (`BOOLEAN`, DEFAULT `false`), `required_permission_code` (`VARCHAR(120)`, NULL).
- **Foreign Keys:** `(organization_id, from_status_id)` -> `contract_statuses(organization_id, id)`, `(organization_id, to_status_id)` -> `contract_statuses(organization_id, id)`.
- **Unique Constraints:** `uq_status_transition (organization_id, from_status_id, to_status_id)`

### 6.4 `contracts`
- **Purpose:** Core contract entity storing metadata, dates, financials, ownership, flexible status pointer, and full-text vector.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `contract_number` (`VARCHAR(64)`, NOT NULL)
  - `title` (`VARCHAR(300)`, NOT NULL)
  - `description` (`TEXT`, NULL)
  - `category_id` (`UUID`, NOT NULL)
  - `status_id` (`UUID`, NOT NULL)
  - `owner_user_id` (`UUID`, NOT NULL, FK -> `users.id`)
  - `department_id` (`UUID`, NULL)
  - `primary_document_id` (`UUID`, NULL)
  - `template_id` (`UUID`, NULL)
  - `contract_value` (`NUMERIC(18, 2)`, NULL)
  - `currency` (`CHAR(3)`, NOT NULL DEFAULT `'USD'`)
  - `effective_date` (`DATE`, NULL)
  - `expiry_date` (`DATE`, NULL)
  - `renewal_date` (`DATE`, NULL)
  - `notice_period_days` (`INTEGER`, NULL)
  - `auto_renew` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `governing_law` (`VARCHAR(150)`, NULL)
  - `risk_score` (`NUMERIC(5, 2)`, NULL)
  - `custom_metadata` (`JSONB`, NOT NULL DEFAULT `'{}'`)
  - `search_vector` (`TSVECTOR`, NULL)
  - `created_by_user_id` (`UUID`, NOT NULL, FK -> `users.id`)
  - `terminated_at` (`TIMESTAMPTZ`, NULL)
  - `archived_at` (`TIMESTAMPTZ`, NULL)
  - `created_at`, `updated_at`, `deleted_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, category_id)` -> `contract_categories(organization_id, id)`, `(organization_id, status_id)` -> `contract_statuses(organization_id, id)`, `(organization_id, department_id)` -> `departments(organization_id, id)`, `(organization_id, primary_document_id)` -> `documents(organization_id, id)` (`DEFERRABLE INITIALLY DEFERRED` / SQLAlchemy `use_alter=True` to break circularity with `documents.contract_id`), `(organization_id, template_id)` -> `templates(organization_id, id)`.
- **Unique Constraints:** `uq_contracts_org_id (organization_id, id)`, `uq_contracts_org_number (organization_id, contract_number)`
- **Indexes:**
  - `idx_contracts_org_status (organization_id, status_id)`
  - `idx_contracts_org_expiry (organization_id, expiry_date)` WHERE `deleted_at IS NULL`
  - `idx_contracts_org_renewal (organization_id, renewal_date)` WHERE `deleted_at IS NULL`
  - `idx_contracts_org_owner (organization_id, owner_user_id)`
  - `idx_contracts_search_gin` GIN (`search_vector`)
  - `idx_contracts_custom_meta_gin` GIN (`custom_metadata`)

### 6.5 `contract_parties`
- **Purpose:** Many-to-many link between a contract and one or more counterparties with role metadata.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `counterparty_id` (`UUID`), `party_role` (`VARCHAR(64)` — `vendor | customer | partner | licensor | licensee | guarantor | other`), `is_primary` (`BOOLEAN`, DEFAULT `false`), `created_at` (`TIMESTAMPTZ`).
- **Foreign Keys:** `(organization_id, contract_id)` -> `contracts(organization_id, id)` ON DELETE CASCADE, `(organization_id, counterparty_id)` -> `counterparties(organization_id, id)`.
- **Unique Constraints:** `uq_contract_party (organization_id, contract_id, counterparty_id)`

### 6.6 `contract_contacts`
- **Purpose:** Links specific counterparty contacts to a contract (negotiator, billing POC, signatory).
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `counterparty_contact_id` (`UUID`), `role_in_contract` (`VARCHAR(64)`), `created_at` (`TIMESTAMPTZ`).
- **Foreign Keys:** `(organization_id, contract_id)` -> `contracts(organization_id, id)` ON DELETE CASCADE, `(organization_id, counterparty_contact_id)` -> `counterparty_contacts(organization_id, id)`.
- **Unique Constraints:** `uq_contract_contact (organization_id, contract_id, counterparty_contact_id)`

### 6.7 `contract_status_history`
- **Purpose:** Append-only history of every forward/backward/reopen status transition.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `from_status_id` (`UUID`, NULL), `to_status_id` (`UUID`, NOT NULL), `changed_by_user_id` (`UUID`, NULL, FK -> `users.id`), `workflow_instance_id` (`UUID`, NULL), `reason` (`TEXT`, NULL), `created_at` (`TIMESTAMPTZ`).
- **Foreign Keys:** `(organization_id, contract_id)` -> `contracts(organization_id, id)` ON DELETE CASCADE, `(organization_id, from_status_id)` -> `contract_statuses(organization_id, id)`, `(organization_id, to_status_id)` -> `contract_statuses(organization_id, id)`.
- **Indexes:** `idx_status_history_contract (organization_id, contract_id, created_at DESC)`

### 6.8 `contract_relationships`
- **Purpose:** Models parent-child, amendment, addendum, renewal-of, and superseded-by links between contracts.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `parent_contract_id` (`UUID`), `child_contract_id` (`UUID`), `relationship_type` (`VARCHAR(50)` — `parent_sow | amendment | addendum | renewal | supersedes | related`), `notes` (`TEXT`, NULL), `created_at` (`TIMESTAMPTZ`).
- **Foreign Keys:** `(organization_id, parent_contract_id)` -> `contracts(organization_id, id)`, `(organization_id, child_contract_id)` -> `contracts(organization_id, id)`.
- **Unique Constraints:** `uq_contract_rel (organization_id, parent_contract_id, child_contract_id, relationship_type)`

### 6.9 `contract_tags` & `contract_tag_assignments`
- **Purpose:** Flexible tagging across contracts.
- **`contract_tags`:** `id`, `organization_id`, `name`, `color`, `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, lower(name))`.
- **`contract_tag_assignments`:** `id`, `organization_id`, `contract_id`, `tag_id` with composite FKs and `UNIQUE (organization_id, contract_id, tag_id)`.

---

## 7. Document Management Engine Tables

### 7.1 `documents`
- **Purpose:** Independent, reusable document entity attachable to contracts, counterparties, obligations, or standalone repository.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL, FK -> `organizations.id`)
  - `contract_id` (`UUID`, NULL — optional association when attached to a contract)
  - `title` (`VARCHAR(300)`, NOT NULL)
  - `document_type` (`VARCHAR(64)`, NOT NULL DEFAULT `'contract_draft'`) — `contract_draft | executed_contract | annex | redline | kyc | evidence | general`
  - `classification` (`VARCHAR(64)`, NOT NULL DEFAULT `'internal'`) — `public | internal | confidential | restricted`
  - `current_version_id` (`UUID`, NULL)
  - `current_version_number` (`INTEGER`, NOT NULL DEFAULT `0`)
  - `created_by_user_id` (`UUID`, NOT NULL, FK -> `users.id`)
  - `created_at`, `updated_at`, `deleted_at` (`TIMESTAMPTZ`)
- **Unique Constraints:** `uq_documents_org_id (organization_id, id)`
- **Indexes:** `idx_documents_org_contract (organization_id, contract_id)`

### 7.2 `document_versions`
- **Purpose:** Immutable file versions stored in S3/R2/MinIO with SHA-256 checksums, extracted text, OCR status, and full-text index.
- **Columns:**
  - `id` (`UUID`, PK)
  - `organization_id` (`UUID`, NOT NULL)
  - `document_id` (`UUID`, NOT NULL)
  - `version_number` (`INTEGER`, NOT NULL)
  - `original_filename` (`VARCHAR(255)`, NOT NULL)
  - `mime_type` (`VARCHAR(150)`, NOT NULL)
  - `file_size_bytes` (`BIGINT`, NOT NULL)
  - `storage_bucket` (`VARCHAR(120)`, NOT NULL)
  - `storage_key` (`VARCHAR(512)`, NOT NULL)
  - `sha256_checksum` (`CHAR(64)`, NOT NULL)
  - `upload_status` (`VARCHAR(32)`, NOT NULL DEFAULT `'pending_upload'`) — `pending_upload | uploaded | failed`
  - `processing_status` (`VARCHAR(32)`, NOT NULL DEFAULT `'pending'`) — `pending | processing | completed | skipped | failed`
  - `ocr_applied` (`BOOLEAN`, NOT NULL DEFAULT `false`)
  - `page_count` (`INTEGER`, NULL)
  - `extracted_text` (`TEXT`, NULL)
  - `search_vector` (`TSVECTOR`, NULL)
  - `source_type` (`VARCHAR(32)`, NOT NULL DEFAULT `'upload'`) — `upload | template_gen | restore | signed_final`
  - `restored_from_version_id` (`UUID`, NULL)
  - `uploaded_by_user_id` (`UUID`, NOT NULL, FK -> `users.id`)
  - `created_at` (`TIMESTAMPTZ`)
- **Foreign Keys:** `(organization_id, document_id)` -> `documents(organization_id, id)` ON DELETE CASCADE
- **Unique Constraints:** `uq_doc_versions_org_id (organization_id, id)`, `uq_doc_version_num (organization_id, document_id, version_number)`
- **Indexes:** `idx_doc_versions_search_gin` GIN (`search_vector`), `idx_doc_versions_sha (organization_id, sha256_checksum)`

### 7.3 `document_comments` & `document_annotations`
- **Purpose:** Inline discussions and spatial/text-anchored redline annotations tied to a specific `document_version_id`.
- **`document_comments`:** `id`, `organization_id`, `document_id`, `document_version_id`, `parent_comment_id`, `author_user_id`, `external_author_name`, `body` (`TEXT`), `mentions` (`JSONB`), `status` (`open | resolved`), `resolved_by_user_id`, `resolved_at`, `created_at`, `updated_at`.
- **`document_annotations`:** `id`, `organization_id`, `document_version_id`, `annotation_type` (`highlight | comment | redline_insert | redline_delete | redact_mark`), `page_number` (`INTEGER`, NULL), `anchor_data` (`JSONB` — PDF bounding box rects OR TipTap text offset/quote), `suggested_text` (`TEXT`, NULL), `comment_id` (`UUID`, NULL), `author_user_id`, `created_at`.

---

## 8. Templates & Clause Library Tables

### 8.1 `clauses` & `clause_versions`
- **`clauses`:** `id`, `organization_id`, `title`, `category` (`confidentiality | liability | indemnity | payment | termination | governing_law | ip | general`), `is_active`, `current_version_id`, `created_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`clause_versions`:** `id`, `organization_id`, `clause_id`, `version_number`, `variant_label` (`standard | fallback | strict`), `content_html` (`TEXT`), `content_json` (`JSONB` TipTap doc), `content_text` (`TEXT`), `placeholders` (`JSONB`), `created_by_user_id`, `created_at`.

### 8.2 `templates` & `template_versions`
- **`templates`:** `id`, `organization_id`, `name`, `description`, `category_id` (FK to `contract_categories`), `template_format` (`tiptap | docx`), `current_version_id`, `is_active`, `created_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`template_versions`:** `id`, `organization_id`, `template_id`, `version_number`, `content_json` (`JSONB` TipTap), `docx_document_version_id` (`UUID`, NULL — S3-stored `.docx` template), `variables_schema` (`JSONB` — list of placeholder keys, types, defaults, contract field bindings), `created_by_user_id`, `created_at`.

---

## 9. Workflow & Approvals Engine Tables

### 9.1 `workflows` & `workflow_versions`
- **`workflows`:** `id`, `organization_id`, `name`, `description`, `trigger_type` (`manual | contract_created | status_changed | value_threshold`), `trigger_config` (`JSONB`), `active_version_id` (`UUID`, NULL), `is_active` (`BOOLEAN`, DEFAULT `false`), `created_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`workflow_versions`:** `id`, `organization_id`, `workflow_id`, `version_number`, `is_published` (`BOOLEAN`, DEFAULT `false`), `viewport_state` (`JSONB`), `created_by_user_id`, `created_at`. `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, workflow_id, version_number)`.

### 9.2 `workflow_nodes` & `workflow_edges`
- **`workflow_nodes`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `workflow_version_id` (`UUID`), `node_key` (`VARCHAR(100)`), `node_type` (`VARCHAR(32)` — `trigger | approval | condition | notification | integration | action | end`), `label` (`VARCHAR(150)`), `position_x` (`DOUBLE PRECISION`), `position_y` (`DOUBLE PRECISION`), `config` (`JSONB` — approval mode `sequential | parallel_all | parallel_any`, assignee rules, SLA hours, escalation targets, condition expressions).
  - `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, workflow_version_id, node_key)`.
- **`workflow_edges`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `workflow_version_id` (`UUID`), `source_node_id` (`UUID`), `target_node_id` (`UUID`), `condition_branch` (`VARCHAR(64)` — `default | approved | rejected | revision_requested | true | false`), `label` (`VARCHAR(100)`).
  - Composite FKs to `workflow_versions` and `workflow_nodes`.

### 9.3 `workflow_instances` & `workflow_step_executions`
- **`workflow_instances`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `workflow_id` (`UUID`), `workflow_version_id` (`UUID`), `contract_id` (`UUID`), `status` (`VARCHAR(32)` — `running | paused | completed | rejected | cancelled | failed`), `context_data` (`JSONB`), `started_by_user_id` (`UUID`), `started_at`, `completed_at` (`TIMESTAMPTZ`).
  - `UNIQUE (organization_id, id)`.
- **`workflow_step_executions`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `workflow_instance_id` (`UUID`), `workflow_node_id` (`UUID`), `status` (`VARCHAR(32)` — `pending | waiting_approval | completed | rejected | revision_requested | skipped | failed`), `input_data` (`JSONB`), `output_data` (`JSONB`), `started_at`, `completed_at`, `error_message` (`TEXT`).

### 9.4 `approval_requests` & `approval_decisions`
- **`approval_requests`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `workflow_instance_id` (`UUID`, NULL — NULL for standalone manual approvals), `workflow_step_execution_id` (`UUID`, NULL), `approval_mode` (`VARCHAR(32)` — `single | sequential | parallel_all | parallel_any`), `status` (`VARCHAR(32)` — `pending | approved | rejected | revision_requested | cancelled`), `due_at` (`TIMESTAMPTZ`, NULL), `escalated_at` (`TIMESTAMPTZ`, NULL), `requested_by_user_id` (`UUID`), `created_at`, `updated_at`.
  - `UNIQUE (organization_id, id)`.
- **`approval_decisions`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `approval_request_id` (`UUID`), `approver_user_id` (`UUID`, FK -> `users.id`), `delegated_from_user_id` (`UUID`, NULL), `sequence_order` (`INTEGER`, DEFAULT `1`), `decision` (`VARCHAR(32)` — `pending | approved | rejected | revision_requested | delegated | skipped`), `comments` (`TEXT`, NULL), `decided_at` (`TIMESTAMPTZ`, NULL), `created_at`.
  - Composite FK to `approval_requests`.

---

## 10. Collaboration Tables

- **`contract_comments`:** `id`, `organization_id`, `contract_id`, `parent_comment_id`, `author_user_id`, `external_participant_email`, `body`, `mentions` (`JSONB`), `is_internal` (`BOOLEAN`, DEFAULT `true`), `status` (`open | resolved`), `created_at`, `updated_at`.
- **`action_items`:** `id`, `organization_id`, `contract_id`, `comment_id` (`NULL`), `title`, `description`, `assigned_to_user_id`, `due_date`, `status` (`open | in_progress | completed | cancelled`), `completed_at`, `created_by_user_id`, `created_at`, `updated_at`.
- **`external_collaboration_links`:** `id`, `organization_id`, `contract_id`, `document_version_id` (`NULL`), `recipient_email`, `recipient_name`, `token_hash` (UNIQUE), `permissions` (`JSONB` — `{can_comment, can_download}`), `expires_at`, `revoked_at`, `last_accessed_at`, `created_by_user_id`, `created_at`.

---

## 11. Digital Signatures Tables

### 11.1 `signature_providers`
- **Purpose:** Tenant-configured e-signature provider profiles referencing encrypted credentials.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `provider_code` (`VARCHAR(50)` — `docusign | emudhra | leegality | digio | sandbox`), `display_name` (`VARCHAR(120)`), `environment` (`VARCHAR(16)` — `sandbox | production`), `credential_id` (`UUID`, NULL -> `integration_credentials`), `settings` (`JSONB`), `is_default` (`BOOLEAN`), `is_active` (`BOOLEAN`), `created_at`, `updated_at`.
- **Unique Constraints:** `uq_sig_providers_org_id (organization_id, id)`.

### 11.2 `signature_requests`
- **Purpose:** Tracks an outbound signature envelope linked to a contract and specific document version.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `document_version_id` (`UUID`), `signature_provider_id` (`UUID`), `provider_envelope_id` (`VARCHAR(255)`, NULL), `title` (`VARCHAR(255)`), `signing_order` (`VARCHAR(32)` — `sequential | parallel`), `is_sandbox` (`BOOLEAN`, NOT NULL DEFAULT `true`), `status` (`VARCHAR(32)` — `draft | sent | partially_signed | completed | declined | voided | expired | error`), `signed_document_version_id` (`UUID`, NULL), `certificate_document_version_id` (`UUID`, NULL), `expires_at`, `sent_at`, `completed_at`, `created_by_user_id`, `created_at`, `updated_at`.
- **Unique Constraints:** `uq_sig_req_org_id (organization_id, id)`.

### 11.3 `signature_participants` & `signature_events`
- **`signature_participants`:** `id`, `organization_id`, `signature_request_id`, `participant_type` (`internal_user | counterparty_contact | external`), `user_id` (`NULL`), `counterparty_contact_id` (`NULL`), `name`, `email`, `role` (`signer | approver | cc`), `routing_order` (`INTEGER`), `status` (`pending | sent | viewed | signed | declined`), `signed_at`, `provider_recipient_id`, `signing_url_expires_at`.
- **`signature_events`:** Append-only provider webhook/status events: `id`, `organization_id`, `signature_request_id`, `participant_id` (`NULL`), `event_type`, `provider_event_id`, `raw_payload` (`JSONB`), `occurred_at`, `created_at`.

---

## 12. Renewals & Obligations Tables

### 12.1 `contract_renewals`
- **Purpose:** Records renewal schedules, notice reminders, and historical renewal outcomes.
- **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`), `contract_id` (`UUID`), `renewed_contract_id` (`UUID`, NULL), `renewal_type` (`VARCHAR(32)` — `auto | manual | evergreen`), `current_term_end` (`DATE`), `next_renewal_date` (`DATE`), `notice_deadline_date` (`DATE`), `reminder_days_before` (`JSONB` — `[90, 60, 30, 7]`), `reminders_sent` (`JSONB`), `status` (`VARCHAR(32)` — `upcoming | notified | renewed | opted_out | lapsed`), `notes` (`TEXT`), `created_at`, `updated_at`.

### 12.2 `obligations` & `obligation_evidences`
- **`obligations`:** `id`, `organization_id`, `contract_id`, `title`, `description`, `obligation_type` (`delivery | payment | reporting | compliance | insurance | sla | other`), `responsible_party` (`our_org | counterparty`), `assigned_to_user_id` (`UUID`, NULL), `due_date` (`DATE`), `recurrence_rule` (`VARCHAR(120)`, NULL), `status` (`pending | in_progress | completed | overdue | waived`), `source_ai_extracted` (`BOOLEAN`, DEFAULT `false`), `source_citation` (`JSONB`, NULL), `completed_at`, `completed_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`obligation_evidences`:** `id`, `organization_id`, `obligation_id`, `document_id`, `notes`, `submitted_by_user_id`, `created_at`.

---

## 13. Integrations, Webhooks, Notifications & Outbox Tables

### 13.1 `integration_credentials` & `integration_logs`
- **`integration_credentials`:** `id`, `organization_id`, `category` (`ai | signature | email | storage | oauth | webhook_signing`), `provider_code` (`VARCHAR(64)`), `label` (`VARCHAR(120)`), `encrypted_payload` (`TEXT` — AES-256-GCM ciphertext), `encryption_key_version` (`INTEGER`, DEFAULT `1`), `config_metadata` (`JSONB` — non-secret config like base URL/sandbox flag), `status` (`connected | error | revoked`), `last_tested_at`, `last_error`, `created_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`integration_logs`:** `id`, `organization_id`, `credential_id` (`NULL`), `provider_code`, `operation`, `status` (`success | failed`), `http_status`, `latency_ms`, `error_summary` (`TEXT`, sanitized—no secrets!), `created_at`.

### 13.2 `webhook_endpoints`, `webhook_deliveries`, `inbound_webhook_events`
- **`webhook_endpoints`:** `id`, `organization_id`, `url`, `description`, `subscribed_events` (`JSONB`), `encrypted_signing_secret` (`TEXT`), `is_active` (`BOOLEAN`), `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`webhook_deliveries`:** `id`, `organization_id`, `webhook_endpoint_id`, `event_type`, `payload` (`JSONB`), `attempt_count`, `response_status`, `status` (`pending | delivered | failed | dead_letter`), `next_retry_at`, `delivered_at`, `created_at`.
- **`inbound_webhook_events`:** `id`, `organization_id` (`NULL` until resolved), `provider_code`, `external_event_id`, `signature_valid` (`BOOLEAN`), `payload` (`JSONB`), `processing_status` (`received | processed | ignored | failed`), `created_at`. `UNIQUE (provider_code, external_event_id)` for idempotency.

### 13.3 `notifications`, `notification_preferences`, `outbox_events`, `email_logs`, `background_jobs`
- **`notifications`:** `id`, `organization_id`, `recipient_user_id` (FK -> `users.id`), `event_type`, `title`, `body`, `entity_type` (`NULL`), `entity_id` (`NULL`), `action_url` (`TEXT`, NULL), `is_read` (`BOOLEAN`, DEFAULT `false`), `read_at` (`TIMESTAMPTZ`, NULL), `created_at`.
  - Index: `idx_notifications_user_unread (organization_id, recipient_user_id, is_read, created_at DESC)`.
- **`notification_preferences`:** `id`, `organization_id`, `user_id`, `event_type`, `in_app_enabled` (`BOOLEAN`), `email_enabled` (`BOOLEAN`), `UNIQUE (organization_id, user_id, event_type)`.
- **`outbox_events`:** `id`, `organization_id` (`NULL` for pre-org auth emails), `event_type`, `aggregate_type`, `aggregate_id`, `payload` (`JSONB`), `status` (`pending | processing | processed | failed | dead_letter`), `retry_count` (`INTEGER`, DEFAULT `0`), `next_attempt_at` (`TIMESTAMPTZ`, DEFAULT `now()`), `last_error` (`TEXT`, NULL), `created_at`, `processed_at` (`TIMESTAMPTZ`, NULL).
  - Index: `idx_outbox_pending (status, next_attempt_at) WHERE status IN ('pending', 'failed')`.
- **`email_logs`:** `id`, `organization_id` (`NULL`), `outbox_event_id` (`NULL`), `provider_code` (`resend | brevo | smtp`), `recipient_email`, `subject`, `template_key`, `provider_message_id`, `status` (`queued | sent | deferred_quota | failed`), `error_message` (`TEXT`), `sent_at`, `created_at`.
- **`background_jobs`:** `id`, `organization_id` (`NULL`), `job_type`, `idempotency_key` (`VARCHAR(200)`, UNIQUE NULL), `payload` (`JSONB`), `status` (`queued | running | completed | failed | dead_letter | skipped_capability`), `attempts` (`INTEGER`, DEFAULT `0`), `max_attempts` (`INTEGER`, DEFAULT `3`), `run_after` (`TIMESTAMPTZ`, DEFAULT `now()`), `locked_at` (`TIMESTAMPTZ`, NULL), `error_message` (`TEXT`, NULL), `created_at`, `completed_at` (`TIMESTAMPTZ`, NULL).

---

## 14. AI Intelligence & RAG Tables

### 14.1 `ai_configurations` & `ai_prompts`
- **`ai_configurations`:** `id`, `organization_id`, `llm_provider` (`groq | openai_compat`), `llm_credential_id` (`UUID`, NULL), `default_chat_model` (`VARCHAR(120)`), `default_extraction_model` (`VARCHAR(120)`), `embedding_provider` (`VARCHAR(64)`, NULL), `embedding_credential_id` (`UUID`, NULL), `embedding_model` (`VARCHAR(120)`, NULL), `embedding_dimensions` (`INTEGER`, DEFAULT `768`), `monthly_token_budget` (`BIGINT`, NULL), `tokens_used_current_month` (`BIGINT`, DEFAULT `0`), `updated_at`.
- **`ai_prompts`:** `id`, `organization_id` (`NULL` for system defaults), `prompt_key` (`VARCHAR(100)`), `version` (`INTEGER`), `system_prompt` (`TEXT`), `user_template` (`TEXT`), `output_schema` (`JSONB`), `is_active` (`BOOLEAN`), `created_at`.

### 14.2 `ai_tasks`
- **Purpose:** Tracks async/sync AI executions, token telemetry, model used, and human verification state.
- **Columns:** `id`, `organization_id`, `contract_id` (`NULL`), `document_version_id` (`NULL`), `task_type` (`extract_metadata | summarize | detect_risks | extract_obligations | draft_clause | compare_versions | playbook_review`), `provider_used`, `model_used`, `prompt_version`, `status` (`queued | running | completed | rate_limited | failed`), `input_tokens` (`INTEGER`), `output_tokens` (`INTEGER`), `result_payload` (`JSONB`), `verification_status` (`unreviewed | verified | rejected`), `verified_by_user_id` (`UUID`, NULL), `verified_at`, `error_message`, `created_by_user_id`, `created_at`, `completed_at`.

### 14.3 `ai_conversations` & `ai_messages`
- **`ai_conversations`:** `id`, `organization_id`, `user_id`, `scope_type` (`contract | repository`), `contract_id` (`NULL`), `title`, `created_at`, `updated_at`.
- **`ai_messages`:** `id`, `organization_id`, `conversation_id`, `role` (`user | assistant | system`), `content` (`TEXT`), `citations` (`JSONB` — `[{document_id, version_id, chunk_id, page_number, snippet}]`), `model_used`, `tokens_used`, `created_at`.

### 14.4 `document_chunks` & `document_embeddings`
- **`document_chunks`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `document_id` (`UUID`), `document_version_id` (`UUID`), `contract_id` (`UUID`, NULL), `chunk_index` (`INTEGER`), `page_number` (`INTEGER`, NULL), `section_heading` (`VARCHAR(255)`, NULL), `content` (`TEXT`), `token_count` (`INTEGER`), `search_vector` (`TSVECTOR`), `created_at`.
  - `UNIQUE (organization_id, id)`, `UNIQUE (organization_id, document_version_id, chunk_index)`.
  - Indexes: `idx_doc_chunks_search_gin` GIN (`search_vector`), `idx_doc_chunks_doc_ver (organization_id, document_version_id)`.
- **`document_embeddings`:**
  - `id` (`UUID`, PK), `organization_id` (`UUID`), `chunk_id` (`UUID`), `embedding_provider` (`VARCHAR(64)`), `embedding_model` (`VARCHAR(120)`), `dimensions` (`INTEGER`), `embedding` (`VECTOR(768)` — standardized 768-dim indexed column; providers outputting larger vectors e.g. 1536/3072 use Matryoshka dimensionality reduction parameter or separate overflow table if >768 is explicitly configured), `created_at`.
  - Composite FK: `(organization_id, chunk_id)` -> `document_chunks(organization_id, id)` ON DELETE CASCADE.
  - Index: `idx_doc_embeddings_hnsw` USING `hnsw (embedding vector_cosine_ops)` (note: queries ALWAYS filter by `organization_id` and use `pgvector` iterative index scans in pgvector 0.8+/1.0 so tenant filtering never starves top-k results!).

### 14.5 `ai_playbooks`, `ai_playbook_rules`, `ai_playbook_runs`
- **`ai_playbooks`:** `id`, `organization_id`, `name`, `description`, `category_id` (`NULL`), `is_active`, `created_by_user_id`, `created_at`, `updated_at`. `UNIQUE (organization_id, id)`.
- **`ai_playbook_rules`:** `id`, `organization_id`, `playbook_id`, `rule_title`, `rule_category`, `preferred_position` (`TEXT`), `fallback_position` (`TEXT`, NULL), `severity` (`low | medium | high | critical`), `sort_order`, `is_active`.
- **`ai_playbook_runs`:** `id`, `organization_id`, `playbook_id`, `contract_id`, `document_version_id`, `ai_task_id`, `overall_score`, `findings` (`JSONB` — per-rule `pass | warn | fail`, matched excerpt, page ref, suggested rewrite), `created_by_user_id`, `created_at`.

---

## 15. Reporting & Immutable Audit Tables

- **`saved_filters`:** `id`, `organization_id`, `user_id`, `module` (`contracts | counterparties | documents | obligations`), `name`, `filter_config` (`JSONB`), `is_shared` (`BOOLEAN`, DEFAULT `false`), `created_at`.
- **`report_exports`:** `id`, `organization_id`, `requested_by_user_id`, `report_type`, `export_format` (`csv | xlsx | pdf`), `filters` (`JSONB`), `status` (`pending | processing | completed | failed`), `document_version_id` (`UUID`, NULL — stored in object storage), `expires_at`, `created_at`.
- **`audit_logs`:**
  - **Purpose:** Append-only immutable compliance log across all business & security actions.
  - **Columns:** `id` (`UUID`, PK), `organization_id` (`UUID`, NULL for pre-org auth events), `actor_user_id` (`UUID`, NULL), `actor_type` (`user | system | webhook | worker`), `action` (`VARCHAR(120)` — e.g., `contract.status.transitioned`, `role.permission.updated`), `resource_type` (`VARCHAR(64)`), `resource_id` (`UUID`, NULL), `ip_address` (`INET`, NULL), `user_agent` (`TEXT`, NULL), `request_id` (`VARCHAR(64)`, NULL), `before_state` (`JSONB`, NULL), `after_state` (`JSONB`, NULL), `metadata` (`JSONB`, NOT NULL DEFAULT `'{}'`), `created_at` (`TIMESTAMPTZ`, NOT NULL DEFAULT `now()`).
  - **Indexes:** `idx_audit_org_time (organization_id, created_at DESC)`, `idx_audit_resource (organization_id, resource_type, resource_id, created_at DESC)`.
  - **Immutability Rule:** Application DB role has `INSERT` and `SELECT` only on `audit_logs` (no `UPDATE` or `DELETE` privileges).
