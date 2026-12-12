"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const {
    user,
    isAuthenticated,
    activeOrganizationId,
    refreshSession,
    switchOrganization,
    logoutAll,
  } = useAuth();

  // MFA Enrollment state
  const [enrollment, setEnrollment] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [disableForm, setDisableForm] = useState({ password: "", code: "" });

  // Organization & Create Org state
  const [newOrgName, setNewOrgName] = useState("");
  const [orgPrefix, setOrgPrefix] = useState("");

  // Department state
  const [deptName, setDeptName] = useState("");
  const [deptCode, setDeptCode] = useState("");

  // Invitation & RBAC state
  const [inviteEmail, setInviteEmail] = useState("");
  const [roleName, setRoleName] = useState("");
  const [selectedPermCodes, setSelectedPermCodes] = useState(["contracts:contract:read"]);
  const [assignMemberId, setAssignMemberId] = useState("");
  const [assignRoleId, setAssignRoleId] = useState("");
  const [assignDeptId, setAssignDeptId] = useState("");

  const sessionsQuery = useQuery({
    queryKey: ["auth-sessions"],
    queryFn: () => apiRequest("/auth/sessions", { organizationId: null }),
    enabled: isAuthenticated,
  });

  const loginHistoryQuery = useQuery({
    queryKey: ["auth-login-history"],
    queryFn: () => apiRequest("/auth/login-history", { organizationId: null }),
    enabled: isAuthenticated,
  });

  const orgQuery = useQuery({
    queryKey: ["org-current", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const deptsQuery = useQuery({
    queryKey: ["org-departments", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/departments"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const membersQuery = useQuery({
    queryKey: ["org-members", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const invitesQuery = useQuery({
    queryKey: ["org-invitations", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/invitations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rolesQuery = useQuery({
    queryKey: ["rbac-roles", activeOrganizationId],
    queryFn: () => apiRequest("/rbac/roles"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const catalogQuery = useQuery({
    queryKey: ["rbac-permissions", activeOrganizationId],
    queryFn: () => apiRequest("/rbac/permissions"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const assignmentsQuery = useQuery({
    queryKey: ["rbac-assignments", activeOrganizationId],
    queryFn: () => apiRequest("/rbac/assignments"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId) =>
      apiRequest(`/auth/sessions/${sessionId}`, {
        method: "DELETE",
        organizationId: null,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auth-sessions"] });
      notify({ title: "Session revoked", tone: "success" });
    },
  });

  async function handleStartMfaEnroll() {
    try {
      const data = await apiRequest("/auth/mfa/totp/enroll", {
        method: "POST",
        organizationId: null,
      });
      setEnrollment(data);
      setRecoveryCodes([]);
    } catch (err) {
      notify({ title: "MFA enrollment failed", description: err.message, tone: "danger" });
    }
  }

  async function handleConfirmMfa(e) {
    e.preventDefault();
    try {
      const res = await apiRequest("/auth/mfa/totp/confirm", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ method_id: enrollment.method_id, code: totpCode }),
      });
      setRecoveryCodes(res.recovery_codes || []);
      setEnrollment(null);
      setTotpCode("");
      await refreshSession();
      notify({ title: "Two-factor authentication enabled", tone: "success" });
    } catch (err) {
      notify({ title: "Verification failed", description: err.message, tone: "danger" });
    }
  }

  async function handleDisableMfa(e) {
    e.preventDefault();
    try {
      await apiRequest("/auth/mfa/disable", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify(disableForm),
      });
      setDisableForm({ password: "", code: "" });
      setRecoveryCodes([]);
      await refreshSession();
      notify({ title: "Two-factor authentication disabled", tone: "info" });
    } catch (err) {
      notify({ title: "Failed to disable MFA", description: err.message, tone: "danger" });
    }
  }

  async function handleCreateOrg(e) {
    e.preventDefault();
    try {
      const ws = await apiRequest("/organizations", {
        method: "POST",
        organizationId: null,
        body: JSON.stringify({ name: newOrgName }),
      });
      setNewOrgName("");
      await refreshSession();
      switchOrganization(ws.id);
      notify({ title: `Workspace "${ws.name}" created`, tone: "success" });
    } catch (err) {
      notify({ title: "Could not create workspace", description: err.message, tone: "danger" });
    }
  }

  async function handleUpdateOrgPrefix(e) {
    e.preventDefault();
    try {
      await apiRequest("/organizations/current", {
        method: "PATCH",
        body: JSON.stringify({ contract_number_prefix: orgPrefix }),
      });
      queryClient.invalidateQueries({ queryKey: ["org-current"] });
      notify({ title: "Organization settings updated", tone: "success" });
    } catch (err) {
      notify({ title: "Update failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCreateDept(e) {
    e.preventDefault();
    try {
      await apiRequest("/organizations/current/departments", {
        method: "POST",
        body: JSON.stringify({ name: deptName, code: deptCode || null }),
      });
      setDeptName("");
      setDeptCode("");
      queryClient.invalidateQueries({ queryKey: ["org-departments"] });
      notify({ title: "Department created", tone: "success" });
    } catch (err) {
      notify({ title: "Failed to create department", description: err.message, tone: "danger" });
    }
  }

  async function handleInvite(e) {
    e.preventDefault();
    try {
      await apiRequest("/organizations/current/invitations", {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail }),
      });
      setInviteEmail("");
      queryClient.invalidateQueries({ queryKey: ["org-invitations"] });
      notify({ title: "Invitation sent", tone: "success" });
    } catch (err) {
      notify({ title: "Invitation failed", description: err.message, tone: "danger" });
    }
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-lg rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center space-y-3">
        <h1 className="text-lg font-semibold">Sign in required</h1>
        <p className="text-sm text-[var(--text-secondary)]">
          Sign in to manage MFA, active device sessions, departments, and team members.
        </p>
        <Link
          href="/login"
          className="inline-flex h-9 items-center justify-center rounded-md bg-[var(--accent-primary)] px-4 text-sm font-medium text-[var(--accent-foreground)]"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace & Security Settings
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage account MFA, active sessions, organization preferences, departments, and team invitations.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={logoutAll}>
          <LogOut className="h-3.5 w-3.5" />
          Sign Out All Devices
        </Button>
      </div>

      <Tabs defaultValue="security">
        <TabsList>
          <TabsTrigger value="security">Security & MFA</TabsTrigger>
          <TabsTrigger value="organization">Organization</TabsTrigger>
          <TabsTrigger value="departments">Departments</TabsTrigger>
          <TabsTrigger value="team">Team & Invitations</TabsTrigger>
          <TabsTrigger value="rbac">Roles & Permissions</TabsTrigger>
        </TabsList>

        <TabsContent value="security" className="mt-4 space-y-6">
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
                <h2 className="text-sm font-semibold">Two-Factor Authentication (TOTP)</h2>
              </div>
              <StatusPill
                status={user?.mfa_enabled ? "Enabled" : "Disabled"}
                tone={user?.mfa_enabled ? "success" : "warning"}
              />
            </div>

            {!user?.mfa_enabled && !enrollment ? (
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs text-[var(--text-secondary)]">
                  Protect your account with an authenticator app (1Password, Google Authenticator, Authy) and single-use recovery codes.
                </p>
                <Button size="sm" onClick={handleStartMfaEnroll}>
                  <KeyRound className="h-3.5 w-3.5" />
                  Enable TOTP MFA
                </Button>
              </div>
            ) : null}

            {enrollment ? (
              <div className="grid gap-4 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 sm:grid-cols-[140px_1fr]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={enrollment.qr_svg_data_uri}
                  alt="TOTP QR Code"
                  className="h-32 w-32 rounded border border-[var(--border-subtle)] bg-white p-1"
                />
                <form onSubmit={handleConfirmMfa} className="space-y-3">
                  <div className="text-xs text-[var(--text-secondary)]">
                    Scan the QR code or enter secret:{" "}
                    <code className="font-mono-meta text-[var(--text-primary)]">
                      {enrollment.secret}
                    </code>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="6-digit code"
                      className="max-w-44 font-mono-meta"
                    />
                    <Button type="submit" size="sm">
                      Verify & Activate
                    </Button>
                  </div>
                </form>
              </div>
            ) : null}

            {recoveryCodes.length > 0 ? (
              <div className="rounded-md border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Save these single-use recovery codes (shown once):
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                  {recoveryCodes.map((c) => (
                    <code
                      key={c}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-center font-mono-meta text-xs"
                    >
                      {c}
                    </code>
                  ))}
                </div>
              </div>
            ) : null}

            {user?.mfa_enabled ? (
              <form onSubmit={handleDisableMfa} className="flex flex-wrap items-end gap-2 border-t border-[var(--border-subtle)] pt-4">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    Current Password
                  </label>
                  <Input
                    type="password"
                    required
                    value={disableForm.password}
                    onChange={(e) =>
                      setDisableForm((f) => ({ ...f, password: e.target.value }))
                    }
                    className="w-44"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                    TOTP / Recovery Code
                  </label>
                  <Input
                    required
                    value={disableForm.code}
                    onChange={(e) =>
                      setDisableForm((f) => ({ ...f, code: e.target.value }))
                    }
                    className="w-36 font-mono-meta"
                  />
                </div>
                <Button type="submit" variant="danger" size="sm">
                  Disable MFA
                </Button>
              </form>
            ) : null}
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Active & Recent Device Sessions</h2>
            <DataTable
              columns={[
                {
                  key: "device_label",
                  header: "Device",
                  render: (row) => (
                    <div className="flex items-center gap-2">
                      <span className="truncate max-w-56">{row.device_label || "Browser Session"}</span>
                      {row.is_current ? <Badge tone="info">Current</Badge> : null}
                    </div>
                  ),
                },
                {
                  key: "ip_address",
                  header: "IP",
                  cellClassName: "font-mono-meta text-xs",
                },
                {
                  key: "status",
                  header: "State",
                  render: (row) => (
                    <StatusPill
                      status={row.revoked_at ? "Revoked" : "Active"}
                      tone={row.revoked_at ? "neutral" : "success"}
                    />
                  ),
                },
                {
                  key: "actions",
                  header: "",
                  render: (row) =>
                    !row.revoked_at ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => revokeSessionMutation.mutate(row.id)}
                      >
                        Revoke
                      </Button>
                    ) : null,
                },
              ]}
              rows={sessionsQuery.data || []}
              emptyTitle="No sessions found"
            />
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold">Login Audit History</h2>
            <DataTable
              columns={[
                { key: "email_entered", header: "Email" },
                {
                  key: "outcome",
                  header: "Outcome",
                  render: (row) => (
                    <StatusPill
                      status={row.outcome}
                      tone={row.outcome === "success" ? "success" : "warning"}
                    />
                  ),
                },
                {
                  key: "ip_address",
                  header: "IP",
                  cellClassName: "font-mono-meta text-xs",
                },
              ]}
              rows={loginHistoryQuery.data || []}
              emptyTitle="No login attempts recorded"
            />
          </section>
        </TabsContent>

        <TabsContent value="organization" className="mt-4 space-y-5">
          {orgQuery.data ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[var(--accent-primary)]" />
                  <h2 className="text-sm font-semibold">{orgQuery.data.name}</h2>
                </div>
                <Badge tone="neutral">{orgQuery.data.slug}</Badge>
              </div>
              <form onSubmit={handleUpdateOrgPrefix} className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--text-secondary)]">
                    Contract Number Prefix
                  </label>
                  <Input
                    value={orgPrefix || orgQuery.data.contract_number_prefix}
                    onChange={(e) => setOrgPrefix(e.target.value)}
                    className="w-36 font-mono-meta uppercase"
                  />
                </div>
                <Button type="submit" size="sm" variant="secondary">
                  Save Prefix
                </Button>
              </form>
            </div>
          ) : null}

          <form
            onSubmit={handleCreateOrg}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold">Create Additional Organization Workspace</h2>
            <div className="flex flex-wrap gap-2">
              <Input
                required
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                placeholder="e.g. PactForge EMEA Subsidiary"
                className="max-w-xs"
              />
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Create Workspace
              </Button>
            </div>
          </form>
        </TabsContent>

        <TabsContent value="departments" className="mt-4 space-y-4">
          <form onSubmit={handleCreateDept} className="flex flex-wrap gap-2">
            <Input
              required
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Department name (e.g. Procurement)"
              className="max-w-xs"
            />
            <Input
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="Code (PROC)"
              className="w-32 font-mono-meta"
            />
            <Button type="submit" size="sm">
              <Plus className="h-3.5 w-3.5" />
              Add Department
            </Button>
          </form>

          <DataTable
            columns={[
              { key: "name", header: "Department" },
              { key: "code", header: "Code", cellClassName: "font-mono-meta text-xs" },
              {
                key: "actions",
                header: "",
                render: (row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await apiRequest(`/organizations/current/departments/${row.id}`, {
                        method: "DELETE",
                      });
                      queryClient.invalidateQueries({ queryKey: ["org-departments"] });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                  </Button>
                ),
              },
            ]}
            rows={deptsQuery.data || []}
            emptyTitle="No departments configured yet"
          />
        </TabsContent>

        <TabsContent value="team" className="mt-4 space-y-6">
          <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
            <Input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@company.com"
              className="max-w-xs"
            />
            <Button type="submit" size="sm">
              <UserPlus className="h-3.5 w-3.5" />
              Send Invitation
            </Button>
          </form>

          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Workspace Members</h2>
            <DataTable
              columns={[
                { key: "full_name", header: "Name" },
                { key: "email", header: "Email" },
                {
                  key: "status",
                  header: "Status",
                  render: (row) => (
                    <StatusPill
                      status={row.is_owner ? "Owner" : row.status}
                      tone={row.status === "active" ? "success" : "warning"}
                    />
                  ),
                },
              ]}
              rows={membersQuery.data || []}
              emptyTitle="No members"
            />
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Pending & Past Invitations</h2>
            <DataTable
              columns={[
                { key: "email", header: "Invited Email" },
                {
                  key: "status",
                  header: "Status",
                  render: (row) => (
                    <StatusPill
                      status={row.status}
                      tone={
                        row.status === "accepted"
                          ? "success"
                          : row.status === "pending"
                            ? "info"
                            : "neutral"
                      }
                    />
                  ),
                },
                {
                  key: "actions",
                  header: "",
                  render: (row) =>
                    row.status === "pending" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={async () => {
                          await apiRequest(
                            `/organizations/current/invitations/${row.id}/revoke`,
                            { method: "POST" }
                          );
                          queryClient.invalidateQueries({ queryKey: ["org-invitations"] });
                        }}
                      >
                        Revoke
                      </Button>
                    ) : null,
                },
              ]}
              rows={invitesQuery.data || []}
              emptyTitle="No invitations sent"
            />
          </div>
        </TabsContent>

        <TabsContent value="rbac" className="mt-4 space-y-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiRequest("/rbac/roles", {
                  method: "POST",
                  body: JSON.stringify({
                    name: roleName,
                    permission_codes: selectedPermCodes,
                  }),
                });
                setRoleName("");
                queryClient.invalidateQueries({ queryKey: ["rbac-roles"] });
                notify({ title: "Custom role created", tone: "success" });
              } catch (err) {
                notify({ title: "Failed to create role", description: err.message, tone: "danger" });
              }
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold">Create Custom Role</h2>
            <div className="flex flex-wrap gap-2">
              <Input
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Role name (e.g. Regional Counsel)"
                className="max-w-xs"
              />
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Create Role
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {(catalogQuery.data || []).slice(0, 12).map((p) => {
                const checked = selectedPermCodes.includes(p.code);
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() =>
                      setSelectedPermCodes((prev) =>
                        checked ? prev.filter((c) => c !== p.code) : [...prev, p.code]
                      )
                    }
                    className={`rounded border px-2 py-0.5 font-mono-meta text-[11px] cursor-pointer ${
                      checked
                        ? "border-[var(--accent-primary)] bg-[var(--bg-surface-elevated)] text-[var(--accent-primary)]"
                        : "border-[var(--border-subtle)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {p.code}
                  </button>
                );
              })}
            </div>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiRequest("/rbac/assignments", {
                  method: "POST",
                  body: JSON.stringify({
                    membership_id: assignMemberId,
                    role_id: assignRoleId,
                    department_id: assignDeptId || null,
                  }),
                });
                queryClient.invalidateQueries({ queryKey: ["rbac-assignments"] });
                notify({ title: "Role assigned", tone: "success" });
              } catch (err) {
                notify({ title: "Assignment failed", description: err.message, tone: "danger" });
              }
            }}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
          >
            <h2 className="text-sm font-semibold">Assign Role (Org-Wide or Department-Scoped)</h2>
            <div className="flex flex-wrap gap-2">
              <select
                required
                value={assignMemberId}
                onChange={(e) => setAssignMemberId(e.target.value)}
                className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
              >
                <option value="">Select Member...</option>
                {(membersQuery.data || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} ({m.email})
                  </option>
                ))}
              </select>
              <select
                required
                value={assignRoleId}
                onChange={(e) => setAssignRoleId(e.target.value)}
                className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
              >
                <option value="">Select Role...</option>
                {(rolesQuery.data || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <select
                value={assignDeptId}
                onChange={(e) => setAssignDeptId(e.target.value)}
                className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
              >
                <option value="">Org-Wide (All Departments)</option>
                {(deptsQuery.data || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    Dept: {d.name}
                  </option>
                ))}
              </select>
              <Button type="submit" size="sm" variant="secondary">
                Assign Role
              </Button>
            </div>
          </form>

          <DataTable
            columns={[
              { key: "name", header: "Role" },
              { key: "slug", header: "Slug", cellClassName: "font-mono-meta text-xs" },
              {
                key: "permission_codes",
                header: "Permissions",
                render: (r) => <Badge tone="neutral">{r.permission_codes.length} permissions</Badge>,
              },
              {
                key: "is_system",
                header: "Type",
                render: (r) => (
                  <StatusPill
                    status={r.is_system ? "System" : "Custom"}
                    tone={r.is_system ? "info" : "success"}
                  />
                ),
              },
            ]}
            rows={rolesQuery.data || []}
            emptyTitle="No roles"
          />

          <DataTable
            columns={[
              { key: "role_name", header: "Assigned Role" },
              {
                key: "membership_id",
                header: "Membership ID",
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "department_id",
                header: "Scope",
                render: (a) => (
                  <Badge tone={a.department_id ? "info" : "neutral"}>
                    {a.department_id ? `Dept ${a.department_id.slice(0, 8)}` : "Org-Wide"}
                  </Badge>
                ),
              },
            ]}
            rows={assignmentsQuery.data || []}
            emptyTitle="No role assignments"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
