"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Col, Input, Modal, Row, Select, Space } from "antd";
import { Plus, Search, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const CATEGORIES = [
  "confidentiality",
  "indemnification",
  "limitation_of_liability",
  "termination",
  "payment",
  "ip_ownership",
  "governing_law",
  "force_majeure",
  "data_protection",
  "general",
];

export default function ClauseLibraryPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    title: "",
    category: "general",
    content: "",
  });

  const clausesQuery = useQuery({
    queryKey: ["clause-library", activeOrganizationId],
    queryFn: () => apiRequest("/clauses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const filtered = useMemo(() => {
    const items = clausesQuery.data || [];
    const term = q.trim().toLowerCase();
    return items.filter((c) => {
      if (category && c.category !== category) return false;
      if (!term) return true;
      return (
        (c.title || "").toLowerCase().includes(term) ||
        (c.category || "").toLowerCase().includes(term) ||
        (c.content || "").toLowerCase().includes(term)
      );
    });
  }, [clausesQuery.data, q, category]);

  function openCreate() {
    setEditing(null);
    setForm({ title: "", category: "general", content: "" });
    setModalOpen(true);
  }

  function openEdit(clause) {
    setEditing(clause);
    setForm({
      title: clause.title || "",
      category: clause.category || "general",
      content: clause.content || "",
    });
    setModalOpen(true);
  }

  async function handleSave() {
    if (!form.title.trim() || !form.content.trim()) {
      notify({ title: "Enter clause title and content", tone: "danger" });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/clauses/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify(form),
        });
        notify({ title: "Clause updated", tone: "success" });
      } else {
        await apiRequest("/clauses", {
          method: "POST",
          body: JSON.stringify(form),
        });
        notify({ title: "Clause added to library", tone: "success" });
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["clause-library"] });
    } catch (err) {
      notify({ title: "Could not save clause", description: err.message, tone: "danger" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title="Clause Library"
        count={(clausesQuery.data || []).length}
        subtitle="Reusable standard clauses for drafting and Clause Intelligence comparisons."
        actions={
          <Button type="primary" icon={<Plus size={14} />} onClick={openCreate}>
            New Clause
          </Button>
        }
      />

      <div className="cl-panel">
        <div className="cl-panel-body">
          <Row gutter={[12, 12]}>
            <Col xs={24} md={10}>
              <Input
                allowClear
                prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
                placeholder="Search title or clause wording..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </Col>
            <Col xs={24} md={6}>
              <Select
                allowClear
                style={{ width: "100%" }}
                placeholder="All categories"
                value={category || undefined}
                onChange={(v) => setCategory(v || "")}
                options={CATEGORIES.map((c) => ({
                  value: c,
                  label: c.replace(/_/g, " "),
                }))}
              />
            </Col>
          </Row>
        </div>
      </div>

      <DataTable
        paginated
        loading={clausesQuery.isLoading}
        rows={filtered}
        emptyTitle="No clauses in library yet"
        emptyDescription="Add approved standard clauses so your team can reuse them and run automated clause comparisons."
        columns={[
          {
            key: "title",
            header: "Clause",
            render: (c) => (
              <div style={{ maxWidth: 460 }}>
                <div style={{ fontWeight: 500, color: "var(--cl-text)" }}>{c.title}</div>
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--cl-text-muted)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {c.content}
                </div>
              </div>
            ),
          },
          {
            key: "category",
            header: "Category",
            render: (c) => (
              <StatusBadge tone="neutral">
                {String(c.category || "general").replace(/_/g, " ")}
              </StatusBadge>
            ),
          },
          {
            key: "current_version_number",
            header: "Version",
            render: (c) => `v${c.current_version_number || 1}`,
          },
          {
            key: "actions",
            header: "",
            align: "right",
            render: (c) => (
              <Space size={6}>
                <Button size="small" onClick={() => setViewing(c)}>
                  View
                </Button>
                <Button size="small" onClick={() => openEdit(c)}>
                  Edit
                </Button>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        title={editing ? "Edit Clause" : "New Standard Clause"}
        closeIcon={<X size={16} />}
        width={620}
        onOk={handleSave}
        okText={editing ? "Save Changes" : "Create Clause"}
        confirmLoading={saving}
      >
        <Row gutter={[12, 12]} style={{ paddingTop: 4 }}>
          <Col xs={24} md={14}>
            <FormField label="Clause Name" htmlFor="cl-title" required>
              <Input
                id="cl-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="e.g. Standard Mutual Confidentiality"
              />
            </FormField>
          </Col>
          <Col xs={24} md={10}>
            <FormField label="Category" htmlFor="cl-cat">
              <Select
                id="cl-cat"
                style={{ width: "100%" }}
                value={form.category}
                onChange={(v) => setForm((f) => ({ ...f, category: v }))}
                options={CATEGORIES.map((c) => ({
                  value: c,
                  label: c.replace(/_/g, " "),
                }))}
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField label="Clause Content" htmlFor="cl-body" required>
              <Input.TextArea
                id="cl-body"
                rows={7}
                value={form.content}
                onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
                placeholder="Enter the approved standard clause text..."
              />
            </FormField>
          </Col>
        </Row>
      </Modal>

      <Modal
        open={Boolean(viewing)}
        onCancel={() => setViewing(null)}
        title={viewing?.title || "Clause"}
        closeIcon={<X size={16} />}
        width={620}
        footer={
          <Button type="primary" onClick={() => setViewing(null)}>
            Close
          </Button>
        }
      >
        {viewing ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <Space size={8}>
              <StatusBadge tone="neutral">
                {String(viewing.category || "general").replace(/_/g, " ")}
              </StatusBadge>
              <span style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                v{viewing.current_version_number || 1}
              </span>
            </Space>
            <div
              style={{
                whiteSpace: "pre-wrap",
                fontSize: 13.5,
                lineHeight: 1.6,
                padding: 14,
                borderRadius: 8,
                border: "1px solid var(--cl-border)",
                background: "var(--cl-surface-subtle)",
              }}
            >
              {viewing.content}
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
