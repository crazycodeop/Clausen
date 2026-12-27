"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Col, Input, Modal, Row, Space, Tabs } from "antd";
import { Check, Monitor, Moon, Sun, UserPlus, X } from "lucide-react";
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
  const { user, activeOrganization, activeOrganizationId, isAuthenticated } = useAuth();
  const { mode, setMode } = useTheme();

  const [tab, setTab] = useState("profile");
  const [inviteEmail, setInviteEmail] = useState("");
  const [editingMember, setEditingMember] = useState(null);
  const [jobTitle, setJobTitle] = useState("");

  const membersQuery = useQuery({
    queryKey: ["org-members", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rolesQuery = useQuery({
    queryKey: ["rbac-roles", activeOrganizationId],
    queryFn: () => apiRequest("/rbac/roles"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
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

  return (
    <div>
      <PageHeader
        title="Profile & Settings"
        subtitle="Manage your account preferences, workspace appearance, and team roles."
      />

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "profile",
            label: "Profile & Appearance",
            children: (
              <Row gutter={[20, 20]}>
                <Col xs={24} md={12}>
                  <div className="cl-panel" style={{ height: "100%" }}>
                    <div className="cl-panel-header">
                      <h2 className="cl-panel-title">Account</h2>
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
                        <span className="cl-kv-label">Two factor authentication</span>
                        <span className="cl-kv-value">
                          <StatusPill
                            status={user?.mfa_enabled ? "Enabled" : "Disabled"}
                            tone={user?.mfa_enabled ? "success" : "warning"}
                          />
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
                    <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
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
                              transition: "border-color 120ms ease, background-color 120ms ease",
                            }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 11 }}>
                              <Icon
                                size={16}
                                style={{
                                  color: active
                                    ? "var(--cl-primary)"
                                    : "var(--cl-text-muted)",
                                }}
                              />
                              <span>
                                <span style={{ fontWeight: 600, fontSize: 13, display: "block" }}>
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
          {
            key: "team",
            label: "Team & Designations",
            children: (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <form onSubmit={handleInvite} style={{ maxWidth: 420 }}>
                  <Space.Compact style={{ width: "100%" }}>
                    <Input
                      type="email"
                      placeholder="teammate@company.com"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                    />
                    <Button type="primary" htmlType="submit" icon={<UserPlus size={14} />}>
                      Invite
                    </Button>
                  </Space.Compact>
                </form>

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
                        </div>
                      ),
                    },
                    {
                      key: "job_title",
                      header: "Designation",
                      render: (r) =>
                        r.job_title ? (
                          <StatusBadge tone="neutral">{r.job_title}</StatusBadge>
                        ) : (
                          "—"
                        ),
                    },
                    {
                      key: "status",
                      header: "Status",
                      render: (r) => (
                        <StatusPill status={r.is_owner ? "Owner" : r.status} tone="success" />
                      ),
                    },
                    {
                      key: "actions",
                      header: "",
                      align: "right",
                      width: 80,
                      render: (r) => (
                        <Button
                          size="small"
                          onClick={() => {
                            setEditingMember(r);
                            setJobTitle(r.job_title || "");
                          }}
                        >
                          Edit
                        </Button>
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
        ]}
      />

      <Modal
        open={Boolean(editingMember)}
        onCancel={() => setEditingMember(null)}
        title="Edit Designation"
        closeIcon={<X size={16} />}
        onOk={async () => {
          try {
            await apiRequest(`/organizations/current/members/${editingMember.id}`, {
              method: "PATCH",
              body: JSON.stringify({ job_title: jobTitle.trim() || null }),
            });
            queryClient.invalidateQueries({ queryKey: ["org-members"] });
            setEditingMember(null);
            notify({ title: "Member updated", tone: "success" });
          } catch (err) {
            notify({ title: "Failed", description: err.message, tone: "danger" });
          }
        }}
        okText="Save"
      >
        <FormField label="Designation" htmlFor="mem-title">
          <Input
            id="mem-title"
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            placeholder="CEO, CFO, Legal Counsel, Manager..."
          />
        </FormField>
      </Modal>
    </div>
  );
}
