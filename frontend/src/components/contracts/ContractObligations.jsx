"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Col, Input, Modal, Row, Select, Space } from "antd";
import { Check, Plus, Sparkles, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const STATUS_TONE = {
  pending_review: "warning",
  upcoming: "info",
  in_progress: "info",
  completed: "success",
  overdue: "danger",
  waived: "neutral",
};

export function ContractObligations({ contractId, canWrite = true }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId, isAuthenticated } = useAuth();

  const [extracting, setExtracting] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    obligation_type: "delivery",
    responsible_party: "our_org",
    due_date: "",
    recurrence_rule: "",
  });

  const oblQuery = useQuery({
    queryKey: ["contract-obligations", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/obligations?contract_id=${contractId}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  async function handleExtractAI() {
    setExtracting(true);
    try {
      const res = await apiRequest(`/contracts/${contractId}/obligations/extract-ai`, {
        method: "POST",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-obligations", activeOrganizationId, contractId],
      });
      notify({
        title: `Extracted ${(res.created || []).length} obligation suggestion(s)`,
        description: "Review and confirm each suggestion before tracking.",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Extraction failed", description: err.message, tone: "danger" });
    } finally {
      setExtracting(false);
    }
  }

  async function handleCreate() {
    if (!form.title.trim()) return;
    try {
      await apiRequest(`/contracts/${contractId}/obligations`, {
        method: "POST",
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          obligation_type: form.obligation_type,
          responsible_party: form.responsible_party,
          due_date: form.due_date || null,
          recurrence_rule: form.recurrence_rule.trim() || null,
        }),
      });
      setAddOpen(false);
      setForm({
        title: "",
        description: "",
        obligation_type: "delivery",
        responsible_party: "our_org",
        due_date: "",
        recurrence_rule: "",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-obligations", activeOrganizationId, contractId],
      });
      notify({ title: "Obligation added", tone: "success" });
    } catch (err) {
      notify({ title: "Could not add obligation", description: err.message, tone: "danger" });
    }
  }

  async function runAction(oblId, action) {
    try {
      await apiRequest(`/obligations/${oblId}/${action}`, { method: "POST" });
      queryClient.invalidateQueries({
        queryKey: ["contract-obligations", activeOrganizationId, contractId],
      });
      notify({ title: `Obligation ${action}ed`, tone: "success" });
    } catch (err) {
      notify({ title: "Action failed", description: err.message, tone: "danger" });
    }
  }

  const rows = oblQuery.data || [];
  const pendingReview = rows.filter((r) => r.status === "pending_review").length;
  const overdue = rows.filter(
    (r) =>
      r.due_date &&
      r.status !== "completed" &&
      r.status !== "waived" &&
      new Date(r.due_date) < new Date()
  ).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Alert
        type="info"
        showIcon
        title="AI-extracted obligations stay in Pending Review until confirmed. Due dates are never invented."
      />

      <Card
        title={
          <Space size={8} wrap>
            <span>Obligations Tracker ({rows.length})</span>
            {pendingReview > 0 ? (
              <StatusBadge tone="warning">{pendingReview} pending review</StatusBadge>
            ) : null}
            {overdue > 0 ? <StatusBadge tone="danger">{overdue} overdue</StatusBadge> : null}
          </Space>
        }
        extra={
          <Space size={8}>
            <Button
              size="small"
              icon={<Sparkles size={13} />}
              loading={extracting}
              onClick={handleExtractAI}
            >
              AI Extract
            </Button>
            {canWrite ? (
              <Button
                size="small"
                type="primary"
                icon={<Plus size={13} />}
                onClick={() => setAddOpen(true)}
              >
                Add Obligation
              </Button>
            ) : null}
          </Space>
        }
      >
        <DataTable
          loading={oblQuery.isLoading}
          rows={rows}
          emptyTitle="No obligations tracked yet"
          emptyDescription="Run AI Extract to suggest obligations from the contract or add one manually."
          columns={[
            {
              key: "title",
              header: "Obligation",
              render: (r) => (
                <div>
                  <div style={{ fontWeight: 500 }}>{r.title}</div>
                  {r.source_ai_extracted ? (
                    <span style={{ fontSize: 11, color: "var(--cl-text-muted)" }}>
                      AI suggestion
                      {r.source_citation?.clause_ref
                        ? ` · ${r.source_citation.clause_ref}`
                        : ""}
                    </span>
                  ) : null}
                </div>
              ),
            },
            {
              key: "obligation_type",
              header: "Type",
              render: (r) => <StatusBadge tone="neutral">{r.obligation_type}</StatusBadge>,
            },
            {
              key: "responsible_party",
              header: "Party",
              render: (r) =>
                r.responsible_party === "our_org"
                  ? "Internal"
                  : r.responsible_party === "counterparty"
                    ? "External Party"
                    : "Both",
            },
            {
              key: "due_date",
              header: "Due Date",
              render: (r) => r.due_date || "Not specified",
            },
            {
              key: "status",
              header: "Status",
              render: (r) => (
                <StatusBadge tone={STATUS_TONE[r.status] || "neutral"}>
                  {String(r.status || "").replace(/_/g, " ")}
                </StatusBadge>
              ),
            },
            {
              key: "actions",
              header: "",
              align: "right",
              render: (r) =>
                canWrite ? (
                  <Space size={4}>
                    {r.status === "pending_review" ? (
                      <Button
                        size="small"
                        type="primary"
                        icon={<Check size={12} />}
                        onClick={() => runAction(r.id, "confirm")}
                      >
                        Confirm
                      </Button>
                    ) : null}
                    {r.status !== "completed" && r.status !== "waived" ? (
                      <Button size="small" onClick={() => runAction(r.id, "complete")}>
                        Complete
                      </Button>
                    ) : null}
                    {r.status !== "completed" && r.status !== "waived" ? (
                      <Button size="small" onClick={() => runAction(r.id, "waive")}>
                        Waive
                      </Button>
                    ) : null}
                  </Space>
                ) : null,
            },
          ]}
        />
      </Card>

      <Modal
        open={addOpen}
        onCancel={() => setAddOpen(false)}
        title="Add Obligation"
        closeIcon={<X size={16} />}
        onOk={handleCreate}
        okText="Add"
      >
        <Row gutter={[12, 12]} style={{ paddingTop: 4 }}>
          <Col span={24}>
            <FormField label="Obligation Title" htmlFor="obl-title" required>
              <Input
                id="obl-title"
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Type" htmlFor="obl-type">
              <Select
                id="obl-type"
                style={{ width: "100%" }}
                value={form.obligation_type}
                onChange={(v) => setForm((f) => ({ ...f, obligation_type: v }))}
                options={[
                  { value: "payment", label: "Payment" },
                  { value: "delivery", label: "Service Delivery" },
                  { value: "reporting", label: "Reporting" },
                  { value: "confidentiality", label: "Confidentiality" },
                  { value: "renewal", label: "Renewal / Notice" },
                  { value: "support", label: "Support & Maintenance" },
                  { value: "compliance", label: "Compliance" },
                ]}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Responsible Party" htmlFor="obl-party">
              <Select
                id="obl-party"
                style={{ width: "100%" }}
                value={form.responsible_party}
                onChange={(v) => setForm((f) => ({ ...f, responsible_party: v }))}
                options={[
                  { value: "our_org", label: "Internal Organization" },
                  { value: "counterparty", label: "External Party" },
                  { value: "both", label: "Both Parties" },
                ]}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Due Date (optional)" htmlFor="obl-due">
              <Input
                id="obl-due"
                type="date"
                value={form.due_date}
                onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col xs={24} md={12}>
            <FormField label="Recurrence (optional)" htmlFor="obl-rec">
              <Input
                id="obl-rec"
                placeholder="e.g. Monthly, Quarterly"
                value={form.recurrence_rule}
                onChange={(e) => setForm((f) => ({ ...f, recurrence_rule: e.target.value }))}
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField label="Description" htmlFor="obl-desc">
              <Input.TextArea
                id="obl-desc"
                rows={2}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              />
            </FormField>
          </Col>
        </Row>
      </Modal>
    </div>
  );
}
