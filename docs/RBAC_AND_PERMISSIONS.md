# RBAC and Dynamic Permissions

## 1. Authoritative Evaluation Order
Implemented centrally in `backend/app/modules/rbac/evaluator.py` (`PermissionEvaluator.has_permission`):
1. Inactive membership (`membership.status != "active"`) → **deny**.
2. Workspace Owner (`membership.is_owner`) → **allow** all permissions in the catalogue.
3. Explicit Resource ACL overrides (`resource_permissions`, matching unexpired `user`, `department`, or `role` subject):
   - **`deny` always overrides `allow`.**
   - **`allow`** grants access to that resource.
4. Org-wide or matching department-scoped `user_role_assignments` linked to `role_permissions`.
5. **Default deny.**

The backend evaluator is the sole security boundary. Frontend navigation and button visibility derive from effective permissions (`GET /api/v1/rbac/my-permissions`), never replacing backend enforcement.

## 2. Privilege Escalation & System Role Protections
Enforced in `backend/app/modules/rbac/service.py`:
- **No self-elevation or over-granting:** Non-owner callers creating a custom role (`create_role`), editing role permissions (`set_role_permissions`), or assigning a role (`create_assignment`) **cannot grant any permission code they do not themselves hold** (`403 PRIVILEGE_ESCALATION_DENIED`).
- **Owner role protection:** Only owners can assign the `owner` role, and its permissions cannot be restricted.
- **System role protection:** System roles (`is_system = true`) cannot be deleted, and non-owners cannot rename or alter their permissions (`403 SYSTEM_ROLE_PROTECTED`).
- Unknown permission codes are rejected against the seeded `permissions` catalogue.

## 3. Custom Roles & Dynamic Propagation
- Workspace owners/authorized admins can create custom roles by selecting codes from `PERMISSION_CATALOG` (`backend/app/modules/rbac/catalog.py`).
- Role updates are persisted directly in PostgreSQL and enforced immediately on the very next API request.
- Every role creation, permission update, and assignment emits an audit log event (`rbac.role.created`, `rbac.role.permissions_updated`).

## 4. Delegated Token Alignment
- WebDAV capability tokens (`app/modules/webdav/service.py`) re-check `user.is_active` and active `OrganizationMembership` on every request so deactivated or removed users immediately lose desktop editing access.
