"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Col, Input, Modal, Row, Segmented, Select, Space, Tabs } from "antd";
import {
  Check,
  Copy,
  KeyRound,
  Mail,
  Monitor,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  UserPlus,
  X,
} from "lucide-react";
import IntegrationsPage from "@/app/(app)/integrations/page";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { apiRequest } from "@/services/apiClient";

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const {
    user,
    activeOrganization,
    activeOrganizationId,
    isAuthenticated,
    isOwner,
    refreshSession,
  } = useAuth();
  const { mode, setMode } = useTheme();

  const [tab, setTab] = useState("profile");
  const [integrationTab, setIntegrationTab] = useState("docusign");
  const [inviteEmail, setInviteEmail] = useState("");
  const [editingMember, setEditingMember] = useState(null);
  const [jobTitle, setJobTitle] = useState("");
  const [editRoleId, setEditRoleId] = useState("");

  // Optional TOTP MFA state
  const [mfaModal, setMfaModal] = useState(null); // "enroll" | "disable" | "regen" | "codes"
  const [mfaLoading, setMfaLoading] = useState(false);
  const [enrollData, setEnrollData] = useState(null);
  const [totpCode, setTotpCode] = useState("");
  const [mfaPassword, setMfaPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState([]);

  // Change password state (all signed-in users)
  const [pwOpen, setPwOpen] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");

  // Admin Create User state
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [creatingUser, setCreatingUser] = useState(false);
  const [sendingWelcomeId, setSendingWelcomeId] = useState(null);
  const [viewingMember, setViewingMember] = useState(null);
  const [newUser, setNewUser] = useState({
    full_name: "",
    email: "",
    job_title: "",
    role_id: "",
    password: "",
    send_welcome_email: true,
  });

  const membersQuery = useQuery({
    queryKey: ["org-members", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && isOwner,
  });

  const rolesQuery = useQuery({
    queryKey: ["rbac-roles", activeOrganizationId],
    queryFn: () => apiRequest("/rbac/roles"),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && isOwner,
  });

  async function handleInvite(e) {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    try {
      await apiRequest("/organizations/current/invitations", {
        method: "POST",
        body: JSON.stringify({ email: inviteEmail.trim() }),
      });
      setInviteEmail("");
      notify({ title: "Invitation sent", tone: "success" });
    } catch (err) {
      notify({ title: "Invitation failed", description: err.message, tone: "danger" });
    }
  }

  async function startMfaEnroll() {
    setMfaLoading(true);
    try {
      const res = await apiRequest("/auth/mfa/totp/enroll", { method: "POST" });
      setEnrollData(res);
      setTotpCode("");
      setMfaModal("enroll");
    } catch (err) {
      notify({ title: "Could not start 2FA setup", description: err.message, tone: "danger" });
    } finally {
      setMfaLoading(false);
    }
  }

  async function confirmMfaEnroll() {
    if (!totpCode.trim()) return;
    setMfaLoading(true);
    try {
      const res = await apiRequest("/auth/mfa/totp/confirm", {
        method: "POST",
        body: JSON.stringify({
          method_id: enrollData.method_id,
          code: totpCode.trim(),
        }),
      });
      setRecoveryCodes(res.recovery_codes || []);
      setMfaModal("codes");
      setTotpCode("");
      setEnrollData(null);
      await refreshSession();
      notify({ title: "Two-factor authentication enabled", tone: "success" });
    } catch (err) {
      notify({ title: "Invalid code", description: err.message, tone: "danger" });
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleDisableMfa() {
    if (!mfaPassword) return;
    setMfaLoading(true);
    try {
      await apiRequest("/auth/mfa/disable", {
        method: "POST",
        body: JSON.stringify({ password: mfaPassword, code: totpCode.trim() }),
      });
      setMfaModal(null);
      setMfaPassword("");
      setTotpCode("");
      await refreshSession();
      notify({ title: "Two-factor authentication disabled", tone: "success" });
    } catch (err) {
      notify({ title: "Could not disable 2FA", description: err.message, tone: "danger" });
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleRegenCodes() {
    if (!mfaPassword) return;
    setMfaLoading(true);
    try {
      const res = await apiRequest("/auth/mfa/recovery-codes/regenerate", {
        method: "POST",
        body: JSON.stringify({ password: mfaPassword, code: totpCode.trim() }),
      });
      setRecoveryCodes(res.recovery_codes || []);
      setMfaPassword("");
      setTotpCode("");
      setMfaModal("codes");
      notify({ title: "Recovery codes regenerated", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not regenerate codes",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setMfaLoading(false);
    }
  }

  async function handleCreateUser() {
    if (!newUser.full_name.trim() || !newUser.email.trim()) {
      notify({ title: "Enter full name and email", tone: "danger" });
      return;
    }
    setCreatingUser(true);
    try {
      const payload = {
        full_name: newUser.full_name.trim(),
        email: newUser.email.trim(),
        job_title: newUser.job_title.trim() || null,
        role_id: newUser.role_id || null,
        send_welcome_email: newUser.send_welcome_email,
      };
      if (newUser.password.trim()) payload.password = newUser.password.trim();
      const res = await apiRequest("/organizations/current/members/create", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setCreateUserOpen(false);
      setNewUser({
        full_name: "",
        email: "",
        job_title: "",
        role_id: "",
        password: "",
        send_welcome_email: true,
      });
      queryClient.invalidateQueries({ queryKey: ["org-members"] });
      notify({
        title: `User created${res.welcome_email_sent ? " & welcome email sent" : ""}`,
        description: res.password_setup_link_sent
          ? `A password setup link was emailed to ${res.email}.`
          : res.email,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Could not create user", description: err.message, tone: "danger" });
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleSendWelcome(member) {
    setSendingWelcomeId(member.id);
    try {
      await apiRequest(`/organizations/current/members/${member.id}/send-welcome`, {
        method: "POST",
      });
      notify({
        title: "Welcome email sent",
        description: `Sent to ${member.email}`,
        tone: "success",
      });
    } catch (err) {
      notify({
        title: "Could not send welcome email",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSendingWelcomeId(null);
    }
  }

  async function handleChangePassword() {
    if (!currentPw || newPw.length < 8) {
      notify({
        title: "Enter current password and a new password (min 8 characters)",
        tone: "danger",
      });
      return;
    }
    if (newPw !== confirmPw) {
      notify({ title: "New passwords do not match", tone: "danger" });
      return;
    }
    setPwSaving(true);
    try {
      await apiRequest("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPw, new_password: newPw }),
      });
      setPwOpen(false);
      setCurrentPw("");
      setNewPw("");
      setConfirmPw("");
      notify({ title: "Password updated successfully", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not update password",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setPwSaving(false);
    }
  }

  function copyText(text, label) {
    navigator.clipboard?.writeText(text);
    notify({ title: `${label} copied`, tone: "success" });
  }

  return (
    <div>
      <PageHeader
        title="Profile & Settings"
        subtitle="Manage your account preferences, optional 2FA security, appearance, and team roles."
      />

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "profile",
            label: "Profile & Security",
            children: (
              <Row gutter={[20, 20]}>
                <Col xs={24} md={12}>
                  <div className="cl-panel" style={{ height: "100%" }}>
                    <div className="cl-panel-header">
                      <h2 className="cl-panel-title">Account & Security</h2>
                    </div>
                    <div>
                      <div className="cl-kv-row">
                        <span className="cl-kv-label">Name</span>
                        <span className="cl-kv-value">{user?.full_name || "—"}</span>
                      </div>
                      <div className="cl-kv-row">
                        <span className="cl-kv-label">Email</span>
                        <span className="cl-kv-value font-mono-meta">
                          {user?.email || "—"}
                        </span>
                      </div>
                      <div className="cl-kv-row">
                        <span className="cl-kv-label">Workspace</span>
                        <span className="cl-kv-value">
                          {activeOrganization?.name || "—"}
                        </span>
                      </div>
                      <div className="cl-kv-row">
                        <span className="cl-kv-label">Password</span>
                        <span className="cl-kv-value">
                          <Button
                            size="small"
                            icon={<KeyRound size={13} />}
                            onClick={() => setPwOpen(true)}
                          >
                            Change Password
                          </Button>
                        </span>
                      </div>
                      <div className="cl-kv-row">
                        <span className="cl-kv-label">Two-factor authentication (optional)</span>
                        <span className="cl-kv-value">
                          <Space size={8} wrap>
                            <StatusPill
                              status={user?.mfa_enabled ? "Enabled" : "Disabled"}
                              tone={user?.mfa_enabled ? "success" : "neutral"}
                            />
                            {!user?.mfa_enabled ? (
                              <Button
                                size="small"
                                type="primary"
                                icon={<ShieldCheck size={13} />}
                                loading={mfaLoading}
                                onClick={startMfaEnroll}
                              >
                                Enable 2FA
                              </Button>
                            ) : (
                              <>
                                <Button
                                  size="small"
                                  onClick={() => {
                                    setMfaPassword("");
                                    setTotpCode("");
                                    setMfaModal("regen");
                                  }}
                                >
                                  Recovery codes
                                </Button>
                                <Button
                                  size="small"
                                  danger
                                  onClick={() => {
                                    setMfaPassword("");
                                    setTotpCode("");
                                    setMfaModal("disable");
                                  }}
                                >
                                  Disable
                                </Button>
                              </>
                            )}
                          </Space>
                        </span>
                      </div>
                    </div>
                  </div>
                </Col>

                <Col xs={24} md={12}>
                  <div className="cl-panel" style={{ height: "100%" }}>
                    <div className="cl-panel-header">
                      <h2 className="cl-panel-title">Appearance</h2>
                    </div>
                    <div
                      className="cl-panel-body"
                      style={{ display: "flex", flexDirection: "column", gap: 8 }}
                    >
                      {[
                        {
                          key: "light",
                          label: "Light",
                          icon: Sun,
                          desc: "Clean bright surfaces",
                        },
                        {
                          key: "dark",
                          label: "Dark",
                          icon: Moon,
                          desc: "Layered dark surfaces",
                        },
                        {
                          key: "system",
                          label: "System",
                          icon: Monitor,
                          desc: "Match operating system preference",
                        },
                      ].map(({ key, label, icon: Icon, desc }) => {
                        const active = mode === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setMode(key)}
                            style={{
                              width: "100%",
                              textAlign: "left",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              padding: "11px 14px",
                              borderRadius: 8,
                              cursor: "pointer",
                              border: active
                                ? "1px solid var(--cl-primary)"
                                : "1px solid var(--cl-border)",
                              background: active
                                ? "var(--cl-primary-subtle)"
                                : "var(--cl-surface)",
                              color: "var(--cl-text)",
                              transition:
                                "border-color 120ms ease, background-color 120ms ease",
                            }}
                          >
                            <span
                              style={{ display: "inline-flex", alignItems: "center", gap: 11 }}
                            >
                              <Icon
                                size={16}
                                style={{
                                  color: active
                                    ? "var(--cl-primary)"
                                    : "var(--cl-text-muted)",
                                }}
                              />
                              <span>
                                <span
                                  style={{ fontWeight: 600, fontSize: 13, display: "block" }}
                                >
                                  {label}
                                </span>
                                <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                                  {desc}
                                </span>
                              </span>
                            </span>
                            {active ? (
                              <Check size={15} style={{ color: "var(--cl-primary)" }} />
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </Col>
              </Row>
            ),
          },
          ...(isOwner
            ? [
                {
                  key: "team",
                  label: "Team & Designations",
                  children: (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <form onSubmit={handleInvite} style={{ flex: 1, maxWidth: 420 }}>
                    <Space.Compact style={{ width: "100%" }}>
                      <Input
                        type="email"
                        placeholder="Invite teammate@company.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                      />
                      <Button htmlType="submit" icon={<UserPlus size={14} />}>
                        Invite
                      </Button>
                    </Space.Compact>
                  </form>
                  <Button
                    type="primary"
                    icon={<Plus size={14} />}
                    onClick={() => setCreateUserOpen(true)}
                  >
                    Create User
                  </Button>
                </div>

                <DataTable
                  showFooterSummary
                  columns={[
                    {
                      key: "full_name",
                      header: "Member",
                      render: (r) => (
                        <div>
                          <div style={{ fontWeight: 500, color: "var(--cl-text)" }}>
                            {r.full_name}
                          </div>
                          <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                            {r.email}
                          </div>
                          <Space size={4} style={{ marginTop: 4 }} wrap>
                            <StatusBadge tone={r.email_verified ? "success" : "warning"}>
                              {r.email_verified ? "Verified" : "Unverified"}
                            </StatusBadge>
                            {r.mfa_enabled ? (
                              <StatusBadge tone="info">2FA On</StatusBadge>
                            ) : null}
                          </Space>
                        </div>
                      ),
                    },
                    {
                      key: "user_type",
                      header: "User Type",
                      render: (r) => (
                        <StatusBadge
                          tone={
                            r.is_owner
                              ? "info"
                              : r.user_type === "Drafter"
                                ? "success"
                                : "neutral"
                          }
                        >
                          {r.user_type || (r.is_owner ? "Admin / Owner" : "Team Member")}
                        </StatusBadge>
                      ),
                    },
                    {
                      key: "roles",
                      header: "Role",
                      render: (r) =>
                        (r.roles || []).length > 0 ? (
                          <Space size={4} wrap>
                            {r.roles.map((roleName) => (
                              <StatusBadge key={roleName} tone="neutral">
                                {roleName}
                              </StatusBadge>
                            ))}
                          </Space>
                        ) : (
                          "—"
                        ),
                    },
                    {
                      key: "job_title",
                      header: "Designation",
                      render: (r) => r.job_title || "—",
                    },
                    {
                      key: "permissions",
                      header: "Permissions",
                      render: (r) => {
                        const count = (r.permissions || []).length;
                        return (
                          <Button
                            size="small"
                            type="link"
                            style={{ padding: 0, height: "auto" }}
                            onClick={() => setViewingMember(r)}
                          >
                            {r.is_owner
                              ? "All permissions"
                              : `${count} permission${count === 1 ? "" : "s"}`}
                          </Button>
                        );
                      },
                    },
                    {
                      key: "actions",
                      header: "",
                      align: "right",
                      width: 240,
                      render: (r) => (
                        <Space size={6}>
                          <Button
                            size="small"
                            icon={<Mail size={13} />}
                            loading={sendingWelcomeId === r.id}
                            onClick={() => handleSendWelcome(r)}
                          >
                            Send Welcome
                          </Button>
                          <Button
                            size="small"
                            onClick={() => {
                              setEditingMember(r);
                              setJobTitle(r.job_title || "");
                              const matchRole = (rolesQuery.data || []).find(
                                (rl) => rl.slug === r.role_slugs?.[0]
                              );
                              setEditRoleId(matchRole?.id || "");
                            }}
                          >
                            Edit
                          </Button>
                        </Space>
                      ),
                    },
                  ]}
                  rows={membersQuery.data || []}
                  emptyTitle="No members"
                />
              </div>
            ),
          },
                {
                  key: "roles",
                  label: "Roles",
                  children: (
                    <DataTable
                      showFooterSummary
                      columns={[
                        { key: "name", header: "Role" },
                        { key: "slug", header: "Slug", cellClassName: "font-mono-meta" },
                        {
                          key: "permission_codes",
                          header: "Permissions",
                          render: (r) => `${(r.permission_codes || []).length} permissions`,
                        },
                        {
                          key: "is_system",
                          header: "Type",
                          render: (r) => (
                            <StatusBadge tone={r.is_system ? "info" : "success"}>
                              {r.is_system ? "System" : "Custom"}
                            </StatusBadge>
                          ),
                        },
                      ]}
                      rows={rolesQuery.data || []}
                      emptyTitle="No roles"
                    />
                  ),
                },
                {
                  key: "integrations",
                  label: "Integrations",
                  children: (
                    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                      <div>
                        <Segmented
                          value={integrationTab}
                          onChange={setIntegrationTab}
                          options={[
                            { value: "docusign", label: "DocuSign" },
                            { value: "more", label: "More Providers" },
                          ]}
                        />
                      </div>
                      {integrationTab === "docusign" ? (
                        <IntegrationsPage embedded />
                      ) : (
                        <div
                          className="cl-panel"
                          style={{
                            padding: 36,
                            textAlign: "center",
                            color: "var(--cl-text-muted)",
                            fontSize: 13,
                          }}
                        >
                          Additional third-party integrations (Leegality, Digio, eMudhra,
                          ERP/CRM webhooks) will appear here.
                        </div>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
      />

      {/* Change Password Modal (all signed-in users) */}
      <Modal
        open={pwOpen}
        onCancel={() => {
          setPwOpen(false);
          setCurrentPw("");
          setNewPw("");
          setConfirmPw("");
        }}
        title="Change Password"
        closeIcon={<X size={16} />}
        onOk={handleChangePassword}
        okText="Update Password"
        confirmLoading={pwSaving}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
          <FormField label="Current Password" htmlFor="set-cur-pw" required>
            <Input.Password
              id="set-cur-pw"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
            />
          </FormField>
          <FormField
            label="New Password"
            htmlFor="set-new-pw"
            required
            hint="Minimum 8 characters."
          >
            <Input.Password
              id="set-new-pw"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
          </FormField>
          <FormField label="Confirm New Password" htmlFor="set-cf-pw" required>
            <Input.Password
              id="set-cf-pw"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </FormField>
        </div>
      </Modal>

      {/* Enable TOTP MFA Modal */}
      <Modal
        open={mfaModal === "enroll"}
        onCancel={() => {
          setMfaModal(null);
          setEnrollData(null);
          setTotpCode("");
        }}
        title="Enable Two-Factor Authentication"
        closeIcon={<X size={16} />}
        onOk={confirmMfaEnroll}
        okText="Verify & Enable"
        confirmLoading={mfaLoading}
        okButtonProps={{ disabled: totpCode.trim().length < 6 }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <p style={{ fontSize: 13, color: "var(--cl-text-muted)", margin: 0 }}>
            Scan this QR code with Google Authenticator, Authy, 1Password, or Microsoft
            Authenticator, then enter the 6-digit code to enable 2FA.
          </p>
          {enrollData?.qr_svg_data_uri ? (
            <div style={{ textAlign: "center", padding: 12, background: "#fff", borderRadius: 8 }}>
              <img
                src={enrollData.qr_svg_data_uri}
                alt="TOTP QR code"
                style={{ width: 176, height: 176 }}
              />
            </div>
          ) : null}
          {enrollData?.secret ? (
            <Space.Compact style={{ width: "100%" }}>
              <Input
                readOnly
                className="font-mono-meta"
                value={enrollData.secret}
              />
              <Button
                icon={<Copy size={13} />}
                onClick={() => copyText(enrollData.secret, "Secret key")}
              >
                Copy
              </Button>
            </Space.Compact>
          ) : null}
          <FormField label="6-digit authenticator code" htmlFor="totp-confirm-code" required>
            <Input
              id="totp-confirm-code"
              className="font-mono-meta"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
              placeholder="123456"
            />
          </FormField>
        </div>
      </Modal>

      {/* Recovery Codes Modal */}
      <Modal
        open={mfaModal === "codes"}
        onCancel={() => setMfaModal(null)}
        title="Save Your Recovery Codes"
        closeIcon={<X size={16} />}
        footer={
          <Space>
            <Button
              icon={<Copy size={13} />}
              onClick={() => copyText(recoveryCodes.join("\n"), "Recovery codes")}
            >
              Copy All
            </Button>
            <Button type="primary" onClick={() => setMfaModal(null)}>
              Done
            </Button>
          </Space>
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
          <Alert
            type="warning"
            showIcon
            title="Store these single-use codes safely. They will not be shown again."
          />
          <div
            className="font-mono-meta"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 8,
              padding: 14,
              borderRadius: 8,
              border: "1px solid var(--cl-border)",
              background: "var(--cl-surface-subtle)",
              fontSize: 13,
            }}
          >
            {recoveryCodes.map((c) => (
              <div key={c}>{c}</div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Disable / Regenerate MFA Modal */}
      <Modal
        open={mfaModal === "disable" || mfaModal === "regen"}
        onCancel={() => {
          setMfaModal(null);
          setMfaPassword("");
          setTotpCode("");
        }}
        title={
          mfaModal === "disable"
            ? "Disable Two-Factor Authentication"
            : "Regenerate Recovery Codes"
        }
        closeIcon={<X size={16} />}
        onOk={mfaModal === "disable" ? handleDisableMfa : handleRegenCodes}
        okText={mfaModal === "disable" ? "Disable 2FA" : "Regenerate"}
        okButtonProps={{
          danger: mfaModal === "disable",
          disabled: !mfaPassword || totpCode.trim().length < 6,
        }}
        confirmLoading={mfaLoading}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
          <FormField label="Current password" htmlFor="mfa-pw" required>
            <Input.Password
              id="mfa-pw"
              value={mfaPassword}
              onChange={(e) => setMfaPassword(e.target.value)}
            />
          </FormField>
          <FormField label="6-digit authenticator code (or recovery code)" htmlFor="mfa-code" required>
            <Input
              id="mfa-code"
              className="font-mono-meta"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="123456"
            />
          </FormField>
        </div>
      </Modal>

      {/* User Details & Permissions Modal */}
      <Modal
        open={Boolean(viewingMember)}
        onCancel={() => setViewingMember(null)}
        title={viewingMember ? `${viewingMember.full_name} — Details & Permissions` : ""}
        width={620}
        closeIcon={<X size={16} />}
        footer={
          <Button type="primary" onClick={() => setViewingMember(null)}>
            Close
          </Button>
        }
      >
        {viewingMember ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
            <div className="cl-panel">
              <div className="cl-kv-row">
                <span className="cl-kv-label">Email</span>
                <span className="cl-kv-value font-mono-meta">{viewingMember.email}</span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">User Type</span>
                <span className="cl-kv-value">{viewingMember.user_type}</span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Role(s)</span>
                <span className="cl-kv-value">
                  {(viewingMember.roles || []).join(", ") || "—"}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Designation</span>
                <span className="cl-kv-value">{viewingMember.job_title || "—"}</span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Email Verified</span>
                <span className="cl-kv-value">
                  <StatusPill
                    status={viewingMember.email_verified ? "Verified" : "Not verified"}
                    tone={viewingMember.email_verified ? "success" : "warning"}
                  />
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Two-Factor Auth (2FA)</span>
                <span className="cl-kv-value">
                  <StatusPill
                    status={viewingMember.mfa_enabled ? "Enabled" : "Disabled"}
                    tone={viewingMember.mfa_enabled ? "success" : "neutral"}
                  />
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Last Login</span>
                <span className="cl-kv-value">
                  {viewingMember.last_login_at
                    ? new Date(viewingMember.last_login_at).toLocaleString()
                    : "Never"}
                </span>
              </div>
              <div className="cl-kv-row">
                <span className="cl-kv-label">Joined</span>
                <span className="cl-kv-value">
                  {viewingMember.joined_at
                    ? new Date(viewingMember.joined_at).toLocaleString()
                    : "—"}
                </span>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>
                Effective Permissions ({(viewingMember.permissions || []).length})
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 6,
                  maxHeight: 220,
                  overflowY: "auto",
                  padding: 12,
                  borderRadius: 8,
                  border: "1px solid var(--cl-border)",
                  background: "var(--cl-surface-subtle)",
                }}
              >
                {(viewingMember.permissions || []).length === 0 ? (
                  <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                    No permissions assigned.
                  </span>
                ) : (
                  viewingMember.permissions.map((code) => (
                    <span
                      key={code}
                      className="font-mono-meta"
                      style={{
                        fontSize: 11.5,
                        padding: "3px 8px",
                        borderRadius: 6,
                        border: "1px solid var(--cl-border)",
                        background: "var(--cl-surface)",
                      }}
                    >
                      {code}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Admin Create User Modal */}
      <Modal
        open={createUserOpen}
        onCancel={() => setCreateUserOpen(false)}
        title="Create Workspace User"
        closeIcon={<X size={16} />}
        onOk={handleCreateUser}
        okText="Create User"
        confirmLoading={creatingUser}
      >
        <Row gutter={[12, 12]} style={{ paddingTop: 4 }}>
          <Col xs={24} md={12}>
            <FormField label="Full Name" htmlFor="nu-name" required>
              <Input
                id="nu-name"
                value={newUser.full_name}
                onChange={(e) => setNewUser((u) => ({ ...u, full_name: e.target.value }))}
                placeholder="Jane Doe"
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Email" htmlFor="nu-email" required>
              <Input
                id="nu-email"
                type="email"
                value={newUser.email}
                onChange={(e) => setNewUser((u) => ({ ...u, email: e.target.value }))}
                placeholder="jane@company.com"
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Role" htmlFor="nu-role">
              <Select
                id="nu-role"
                allowClear
                style={{ width: "100%" }}
                placeholder="Select role..."
                value={newUser.role_id || undefined}
                onChange={(val) => setNewUser((u) => ({ ...u, role_id: val || "" }))}
                options={(rolesQuery.data || []).map((r) => ({
                  value: r.id,
                  label: r.name,
                }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Designation" htmlFor="nu-title">
              <Input
                id="nu-title"
                value={newUser.job_title}
                onChange={(e) => setNewUser((u) => ({ ...u, job_title: e.target.value }))}
                placeholder="Legal Reviewer, Approver..."
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField
              label="Initial Password (optional)"
              htmlFor="nu-pw"
              hint="Recommended: leave blank to send a single Welcome email with a 24-hour Set Password & Sign In link (no separate verification email needed)."
            >
              <Input.Password
                id="nu-pw"
                value={newUser.password}
                onChange={(e) => setNewUser((u) => ({ ...u, password: e.target.value }))}
                placeholder="Optional (min 8 characters)"
              />
            </FormField>
          </Col>
          <Col span={24}>
            <Checkbox
              checked={newUser.send_welcome_email}
              onChange={(e) =>
                setNewUser((u) => ({ ...u, send_welcome_email: e.target.checked }))
              }
            >
              Send branded Welcome email immediately
            </Checkbox>
          </Col>
        </Row>
      </Modal>

      <Modal
        open={Boolean(editingMember)}
        onCancel={() => setEditingMember(null)}
        title={editingMember ? `Edit Member — ${editingMember.full_name}` : "Edit Member"}
        closeIcon={<X size={16} />}
        onOk={async () => {
          try {
            const body = { job_title: jobTitle.trim() || null };
            if (!editingMember.is_owner && editRoleId) {
              body.role_id = editRoleId;
            }
            await apiRequest(`/organizations/current/members/${editingMember.id}`, {
              method: "PATCH",
              body: JSON.stringify(body),
            });
            queryClient.invalidateQueries({ queryKey: ["org-members"] });
            setEditingMember(null);
            notify({
              title: "Member updated",
              description: "Permissions & dashboard access update automatically.",
              tone: "success",
            });
          } catch (err) {
            notify({ title: "Failed", description: err.message, tone: "danger" });
          }
        }}
        okText="Save Changes"
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <FormField
            label="Role"
            htmlFor="mem-role"
            hint={
              editingMember?.is_owner
                ? "Organization owner role is locked."
                : "Permissions, navigation, and dashboard panel update automatically based on the selected role."
            }
          >
            <Select
              id="mem-role"
              disabled={Boolean(editingMember?.is_owner)}
              style={{ width: "100%" }}
              placeholder="Select role..."
              value={editRoleId || undefined}
              onChange={(val) => setEditRoleId(val || "")}
              options={(rolesQuery.data || [])
                .filter((rl) => rl.slug !== "owner" || editingMember?.is_owner)
                .map((rl) => ({
                  value: rl.id,
                  label: `${rl.name} (${(rl.permission_codes || []).length} permissions)`,
                }))}
            />
          </FormField>
          <FormField label="Designation" htmlFor="mem-title">
            <Input
              id="mem-title"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="CEO, CFO, Legal Counsel, Manager..."
            />
          </FormField>
        </div>
      </Modal>
    </div>
  );
}
