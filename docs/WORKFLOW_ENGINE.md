# Configurable Workflow & Approvals Engine

**Document Status:** Phase 0 Baseline  
**Modules:** `backend/app/modules/workflows`, `backend/app/modules/approvals`  
**Core Requirement:** Automation must remain **100% optional** and never block manual contract lifecycle transitions unless an organization explicitly attaches enforcement rules.

---

## 1. Visual Workflow Graph Model

Workflows are authored in a drag-and-drop React Flow (`@xyflow/react`) canvas and stored relationally across `workflows`, `workflow_versions`, `workflow_nodes`, and `workflow_edges`.

### 1.1 Supported Node Types

| Node Type | Purpose | Key `config` JSONB Fields | Outgoing Edge Branches |
| :--- | :--- | :--- | :--- |
| `trigger` | Entry point | `{trigger_mode: "manual"|"contract_created"|"status_changed"|"value_threshold", category_ids, min_value}` | `default` |
| `condition` | Deterministic branching | `{rules: [{field, operator, value}], logic: "AND"|"OR"}` | `true`, `false` |
| `approval` | Human approval gate | `{mode: "sequential"|"parallel_all"|"parallel_any", assignees: [{type: "user"|"role"|"dept_head"|"contract_owner", id}], sla_hours, escalate_to_user_id}` | `approved`, `rejected`, `revision_requested` |
| `notification` | Alert internal/external | `{channels: ["in_app", "email"], recipient_rules, template_key}` | `default` |
| `action` | Mutate contract state | `{action_type: "set_status"|"assign_owner"|"create_obligation"|"add_tag", params}` | `default` |
| `integration` | External system call | `{integration_type: "signature_request"|"webhook", params}` | `default`, `failed` |
| `end` | Terminal node | `{outcome: "completed"|"cancelled"}` | *(none)* |

### 1.2 Graph Validation Rules (Before Publishing)
Before `POST /workflows/{id}/publish` creates an immutable `workflow_version`:
1. Exactly one `trigger` node and at least one `end` node must exist.
2. All nodes must be reachable from `trigger`.
3. Every `condition` node must have both `true` and `false` outgoing edges.
4. Cycle safety: Backward loops (e.g., `revision_requested` -> earlier `approval` or `action` node) are allowed **with a strict max-hop safety guard (`max_steps_per_instance = 100`)** to prevent infinite automated loops!
5. Condition expressions use a **safe declarative AST evaluator** (never Python `eval()`).

---

## 2. Execution Engine Semantics

```mermaid
stateDiagram-v2
    [*] --> running : Start Workflow Instance
    running --> waiting_approval : Enter Approval Node
    waiting_approval --> running : Approved (Advance Edge)
    waiting_approval --> running : Revision Requested (Follow Revision Edge / Return to Draft)
    waiting_approval --> rejected : Rejected (No Revision Edge or Terminal)
    running --> completed : Reach End Node
    running --> failed : Integration / Action Error
    running --> cancelled : Cancelled by Authorized User
```

### 2.1 Immutable Versioning for In-Flight Contracts
- When a `workflow_instance` starts, it pins `workflow_version_id` to the currently published version. Editing/publishing v2 of a workflow never corrupts v1 instances already in flight.

### 2.2 Approval Routing Modes
- **Sequential:** Creates `approval_decisions` with `sequence_order = 1..N`. Notifies approver 1; only when 1 approves does approver 2 become active.
- **Parallel All:** Notifies all approvers simultaneously. Advances only when every assignee records `approved`. A single `rejected` or `revision_requested` short-circuits remaining pending decisions (`skipped`) and transitions the approval node immediately.
- **Parallel Any (First-to-Approve):** Advances as soon as any single assignee approves.
- **Reassignment & Delegation:** Approvers or admins can delegate a pending decision (`delegated_from_user_id` preserved in audit trail).
- **SLA & Escalations:** Background sweep checks `approval_requests WHERE status = 'pending' AND due_at < now() AND escalated_at IS NULL`, notifies `escalate_to_user_id`, and stamps `escalated_at`.

### 2.3 Standalone Manual Approvals
- Users can trigger `POST /contracts/{id}/approvals` directly without creating a workflow, using the exact same `approval_requests` and `approval_decisions` engine.
