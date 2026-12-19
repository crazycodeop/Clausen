"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Building2,
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
} from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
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

  // Invitation & Roles state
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
      <Card className="mx-auto max-w-lg py-8 text-center shadow-[var(--shadow-sm)]">
        <CardContent className="space-y-3 px-6">
          <h1 className="text-lg font-semibold">Sign in required</h1>
          <p className="text-sm text-muted-foreground">
            Sign in to manage multi-factor authentication, active sessions, departments, and team members.
          </p>
          <Button asChild size="sm">
            <Link href="/login">Go to Sign In</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Workspace & Security Settings"
        description="Manage account authentication, active sessions, organization preferences, departments, and team permissions."
        actions={
          <Button variant="outline" size="sm" onClick={logoutAll}>
            <LogOut className="size-3.5" />
            Sign Out All Devices
          </Button>
        }
      />

      <Tabs defaultValue="security">
        <div className="overflow-x-auto border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="security">Security & MFA</TabsTrigger>
            <TabsTrigger value="organization">Organization</TabsTrigger>
            <TabsTrigger value="departments">Departments</TabsTrigger>
            <TabsTrigger value="team">Team & Invitations</TabsTrigger>
            <TabsTrigger value="rbac">Roles & Permissions</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="security" className="mt-4 space-y-6">
          <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
            <CardHeader className="flex flex-row items-center justify-between px-5 pb-0">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="size-4 text-muted-foreground" />
                Two-Factor Authentication
              </CardTitle>
              <StatusPill
                status={user?.mfa_enabled ? "Enabled" : "Disabled"}
                tone={user?.mfa_enabled ? "success" : "warning"}
              />
            </CardHeader>

            <CardContent className="space-y-4 px-5">
              {!user?.mfa_enabled && !enrollment ? (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <p className="text-xs text-muted-foreground">
                    Protect your account with an authenticator app and single-use recovery codes.
                  </p>
                  <Button size="sm" onClick={handleStartMfaEnroll}>
                    <KeyRound className="size-3.5" />
                    Enable Two-Factor Auth
                  </Button>
                </div>
              ) : null}

              {enrollment ? (
                <div className="grid gap-4 rounded-md border border-border bg-muted/40 p-4 sm:grid-cols-[140px_1fr]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={enrollment.qr_svg_data_uri}
                    alt="Authenticator QR Code"
                    className="size-32 rounded border border-border bg-white p-1"
                  />
                  <form onSubmit={handleConfirmMfa} className="space-y-3">
                    <div className="text-xs text-muted-foreground">
                      Scan the QR code or enter setup key:{" "}
                      <code className="font-mono-meta text-foreground">{enrollment.secret}</code>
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
                <Alert className="border-warning/40 bg-warning-subtle text-foreground">
                  <AlertTriangle className="size-4 text-warning" />
                  <AlertTitle className="text-xs font-semibold">
                    Save these single-use recovery codes (shown once):
                  </AlertTitle>
                  <AlertDescription className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {recoveryCodes.map((c) => (
                      <code
                        key={c}
                        className="rounded border border-border bg-card px-2 py-1 text-center font-mono-meta text-xs"
                      >
                        {c}
                      </code>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}

              {user?.mfa_enabled ? (
                <form
                  onSubmit={handleDisableMfa}
                  className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
                >
                  <FormField label="Current Password" htmlFor="disable-mfa-pass">
                    <Input
                      id="disable-mfa-pass"
                      type="password"
                      required
                      value={disableForm.password}
                      onChange={(e) =>
                        setDisableForm((f) => ({ ...f, password: e.target.value }))
                      }
                      className="w-48"
                    />
                  </FormField>
                  <FormField
                    label="Authenticator / Recovery Code"
                    htmlFor="disable-mfa-code"
                  >
                    <Input
                      id="disable-mfa-code"
                      required
                      value={disableForm.code}
                      onChange={(e) =>
                        setDisableForm((f) => ({ ...f, code: e.target.value }))
                      }
                      className="w-40 font-mono-meta"
                    />
                  </FormField>
                  <Button type="submit" variant="destructive" size="sm">
                    Disable MFA
                  </Button>
                </form>
              ) : null}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <section className="space-y-3">
              <h2 className="text-sm font-semibold">Active & Recent Device Sessions</h2>
              <DataTable
                columns={[
                  {
                    key: "device_label",
                    header: "Device",
                    render: (row) => (
                      <div className="flex items-center gap-2">
                        <span className="max-w-md truncate">
                          {row.device_label || "Browser Session"}
                        </span>
                        {row.is_current ? <StatusBadge tone="accent">Current</StatusBadge> : null}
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
                    align: "right",
                    render: (row) =>
                      !row.revoked_at ? (
                        <Button
                          variant="ghost"
                          size="xs"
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
          </div>
        </TabsContent>

        <TabsContent value="organization" className="mt-4 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            {orgQuery.data ? (
              <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
                <CardHeader className="flex flex-row items-center justify-between px-5 pb-0">
                  <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                    <Building2 className="size-4 text-muted-foreground" />
                    {orgQuery.data.name}
                  </CardTitle>
                  <StatusBadge tone="neutral">{orgQuery.data.slug}</StatusBadge>
                </CardHeader>
                <CardContent className="px-5">
                  <form
                    onSubmit={handleUpdateOrgPrefix}
                    className="flex flex-wrap items-end gap-3"
                  >
                    <FormField label="Contract Number Prefix" htmlFor="org-prefix">
                      <Input
                        id="org-prefix"
                        value={orgPrefix || orgQuery.data.contract_number_prefix}
                        onChange={(e) => setOrgPrefix(e.target.value)}
                        className="w-36 font-mono-meta uppercase"
                      />
                    </FormField>
                    <Button type="submit" size="sm" variant="secondary">
                      Save Prefix
                    </Button>
                  </form>
                </CardContent>
              </Card>
            ) : null}

            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="px-5 pb-0">
                <CardTitle className="text-sm font-semibold">
                  Create Additional Organization Workspace
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5">
                <form onSubmit={handleCreateOrg} className="flex flex-wrap gap-2">
                  <Input
                    required
                    value={newOrgName}
                    onChange={(e) => setNewOrgName(e.target.value)}
                    placeholder="e.g. Acme EMEA Subsidiary"
                    className="min-w-56 flex-1"
                  />
                  <Button type="submit" size="sm">
                    <Plus className="size-3.5" />
                    Create Workspace
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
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
              <Plus className="size-3.5" />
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
                align: "right",
                render: (row) => (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Delete department"
                    onClick={async () => {
                      await apiRequest(`/organizations/current/departments/${row.id}`, {
                        method: "DELETE",
                      });
                      queryClient.invalidateQueries({ queryKey: ["org-departments"] });
                    }}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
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
              <UserPlus className="size-3.5" />
              Send Invitation
            </Button>
          </form>

          <div className="grid gap-6 xl:grid-cols-2">
            <div className="space-y-2.5">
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

            <div className="space-y-2.5">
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
                    align: "right",
                    render: (row) =>
                      row.status === "pending" ? (
                        <Button
                          variant="ghost"
                          size="xs"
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
          </div>
        </TabsContent>

        <TabsContent value="rbac" className="mt-4 space-y-6">
          <div className="grid gap-6 xl:grid-cols-2">
            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="px-5 pb-0">
                <CardTitle className="text-sm font-semibold">Create Custom Role</CardTitle>
              </CardHeader>
              <CardContent className="px-5">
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
                      notify({
                        title: "Failed to create role",
                        description: err.message,
                        tone: "danger",
                      });
                    }
                  }}
                  className="space-y-3"
                >
                  <div className="flex flex-wrap gap-2">
                    <Input
                      required
                      value={roleName}
                      onChange={(e) => setRoleName(e.target.value)}
                      placeholder="Role name (e.g. Regional Counsel)"
                      className="min-w-52 flex-1"
                    />
                    <Button type="submit" size="sm">
                      <Plus className="size-3.5" />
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
                              checked
                                ? prev.filter((c) => c !== p.code)
                                : [...prev, p.code]
                            )
                          }
                          className={cn(
                            "rounded-md border px-2 py-0.5 font-mono-meta text-[11px] transition-colors",
                            checked
                              ? "border-brand-accent/30 bg-brand-accent-muted font-medium text-brand-accent-foreground"
                              : "border-border text-muted-foreground hover:bg-muted"
                          )}
                        >
                          {p.code}
                        </button>
                      );
                    })}
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="px-5 pb-0">
                <CardTitle className="text-sm font-semibold">
                  Assign Role (Org-Wide or Department-Scoped)
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5">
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
                      notify({
                        title: "Assignment failed",
                        description: err.message,
                        tone: "danger",
                      });
                    }
                  }}
                  className="space-y-3"
                >
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <NativeSelect
                      className="w-full"
                      required
                      value={assignMemberId}
                      onChange={(e) => setAssignMemberId(e.target.value)}
                    >
                      <NativeSelectOption value="">Select Member...</NativeSelectOption>
                      {(membersQuery.data || []).map((m) => (
                        <NativeSelectOption key={m.id} value={m.id}>
                          {m.full_name} ({m.email})
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      className="w-full"
                      required
                      value={assignRoleId}
                      onChange={(e) => setAssignRoleId(e.target.value)}
                    >
                      <NativeSelectOption value="">Select Role...</NativeSelectOption>
                      {(rolesQuery.data || []).map((r) => (
                        <NativeSelectOption key={r.id} value={r.id}>
                          {r.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      className="w-full"
                      value={assignDeptId}
                      onChange={(e) => setAssignDeptId(e.target.value)}
                    >
                      <NativeSelectOption value="">
                        Org-Wide (All Departments)
                      </NativeSelectOption>
                      {(deptsQuery.data || []).map((d) => (
                        <NativeSelectOption key={d.id} value={d.id}>
                          Dept: {d.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                  <Button type="submit" size="sm" variant="secondary">
                    Assign Role
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <DataTable
              columns={[
                { key: "name", header: "Role" },
                { key: "slug", header: "Slug", cellClassName: "font-mono-meta text-xs" },
                {
                  key: "permission_codes",
                  header: "Permissions",
                  render: (r) => (
                    <StatusBadge tone="neutral">
                      {r.permission_codes.length} permissions
                    </StatusBadge>
                  ),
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
                    <StatusBadge tone={a.department_id ? "accent" : "neutral"}>
                      {a.department_id
                        ? `Dept ${a.department_id.slice(0, 8)}`
                        : "Org-Wide"}
                    </StatusBadge>
                  ),
                },
              ]}
              rows={assignmentsQuery.data || []}
              emptyTitle="No role assignments"
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
