# Entity Relationship Diagram

**Document Status:** Phase 0 Baseline  
**Note:** All tenant-owned entities carry `organization_id` and enforce composite `(organization_id, id)` foreign keys across relationships. Diagrams are split by domain cluster for readability alongside an overview map.

---

## 1. Core Identity, Tenancy & RBAC

```mermaid
erDiagram
    organizations ||--o{ departments : has
    organizations ||--o{ organization_memberships : has
    organizations ||--o{ organization_invitations : issues
    organizations ||--o{ roles : defines
    users ||--o{ organization_memberships : joins
    users ||--o{ user_sessions : opens
    users ||--o{ oauth_accounts : links
    users ||--o{ user_mfa_methods : enrolls
    users ||--o{ user_mfa_recovery_codes : owns
    users ||--o{ email_verification_tokens : verifies_via
    users ||--o{ password_reset_tokens : resets_via
    users ||--o{ login_attempts : logs
    user_sessions ||--o{ refresh_tokens : rotates
    organization_memberships ||--o{ department_memberships : assigned
    departments ||--o{ department_memberships : contains
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : referenced_by
    organization_memberships ||--o{ user_role_assignments : receives
    roles ||--o{ user_role_assignments : assigned_via
    departments ||--o{ user_role_assignments : scopes_optional
    organizations ||--o{ resource_permissions : scopes
```

---

## 2. Counterparties, Contracts & Flexible Lifecycle

```mermaid
erDiagram
    organizations ||--o{ counterparties : owns
    counterparties ||--o{ counterparties : parent_of
    counterparties ||--o{ counterparty_contacts : employs
    counterparties ||--o{ counterparty_documents : attaches
    documents ||--o{ counterparty_documents : backs

    organizations ||--o{ contract_categories : defines
    organizations ||--o{ contract_statuses : defines
    contract_statuses ||--o{ contract_status_transitions : from_status
    contract_statuses ||--o{ contract_status_transitions : to_status

    organizations ||--o{ contracts : owns
    contract_categories ||--o{ contracts : classifies
    contract_statuses ||--o{ contracts : current_state
    departments ||--o{ contracts : owns_dept
    users ||--o{ contracts : owns_user
    contracts ||--o{ contract_parties : involves
    counterparties ||--o{ contract_parties : participates
    contracts ||--o{ contract_contacts : links
    counterparty_contacts ||--o{ contract_contacts : acts_as
    contracts ||--o{ contract_status_history : records
    contracts ||--o{ contract_relationships : parent_or_child
    contracts ||--o{ contract_tag_assignments : tagged
    contract_tags ||--o{ contract_tag_assignments : labels
```

---

## 3. Documents, Templates & Clauses

```mermaid
erDiagram
    contracts ||--o{ documents : attaches
    documents ||--o{ document_versions : versions
    document_versions ||--o{ document_comments : has_comments
    document_versions ||--o{ document_annotations : has_annotations

    clauses ||--o{ clause_versions : versions
    templates ||--o{ template_versions : versions
    contract_categories ||--o{ templates : categorizes
    document_versions ||--o{ template_versions : docx_source
    templates ||--o{ contracts : generates_optional
```

---

## 4. Workflows, Approvals, Collaboration & Signatures

```mermaid
erDiagram
    workflows ||--o{ workflow_versions : versions
    workflow_versions ||--o{ workflow_nodes : contains
    workflow_versions ||--o{ workflow_edges : connects
    workflow_nodes ||--o{ workflow_edges : source_and_target
    workflow_versions ||--o{ workflow_instances : executes
    contracts ||--o{ workflow_instances : runs
    workflow_instances ||--o{ workflow_step_executions : tracks

    contracts ||--o{ approval_requests : requires
    workflow_step_executions ||--o{ approval_requests : spawns_optional
    approval_requests ||--o{ approval_decisions : collects

    contracts ||--o{ contract_comments : hosts
    contracts ||--o{ action_items : tracks
    contracts ||--o{ external_collaboration_links : shares

    signature_providers ||--o{ signature_requests : dispatches
    contracts ||--o{ signature_requests : executes
    document_versions ||--o{ signature_requests : signs
    signature_requests ||--o{ signature_participants : routes_to
    signature_requests ||--o{ signature_events : logs
```

---

## 5. Renewals, Obligations, Notifications, Integrations & AI

```mermaid
erDiagram
    contracts ||--o{ contract_renewals : schedules
    contracts ||--o{ obligations : defines
    obligations ||--o{ obligation_evidences : proved_by
    documents ||--o{ obligation_evidences : attached_as

    organizations ||--o{ integration_credentials : stores
    integration_credentials ||--o{ signature_providers : authenticates
    integration_credentials ||--o{ integration_logs : logs
    organizations ||--o{ webhook_endpoints : configures
    webhook_endpoints ||--o{ webhook_deliveries : dispatches

    organizations ||--o{ outbox_events : queues
    outbox_events ||--o{ email_logs : sends
    organizations ||--o{ background_jobs : schedules
    organizations ||--o{ notifications : alerts
    organizations ||--o{ notification_preferences : configures
    organizations ||--o{ inbound_webhook_events : ingests
    organizations ||--o{ saved_filters : saves
    organizations ||--o{ report_exports : generates
    organizations ||--o{ audit_logs : audits

    organizations ||--o{ ai_configurations : configures
    organizations ||--o{ ai_prompts : versions
    organizations ||--o{ ai_tasks : runs
    organizations ||--o{ ai_conversations : hosts
    ai_conversations ||--o{ ai_messages : contains
    document_versions ||--o{ document_chunks : splits_into
    document_chunks ||--o{ document_embeddings : embedded_as
    ai_playbooks ||--o{ ai_playbook_rules : contains
    ai_playbooks ||--o{ ai_playbook_runs : evaluates
    contracts ||--o{ ai_playbook_runs : evaluated_on
```
