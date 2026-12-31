"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Input, Modal, Select, Space, Spin, Upload } from "antd";
import { FileDiff, Link2, Plus, Trash2, Upload as UploadIcon, X } from "lucide-react";
import { FormField } from "@/components/form-field";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, getAccessToken } from "@/services/apiClient";

const REL_OPTIONS = [
  { value: "parent", label: "Parent Agreement" },
  { value: "amendment", label: "Amendment" },
  { value: "addendum", label: "Addendum" },
  { value: "sow", label: "Statement of Work" },
  { value: "nda", label: "NDA" },
  { value: "renewal", label: "Renewal" },
  { value: "supersedes", label: "Supersedes" },
  { value: "related", label: "Related Contract" },
];

export function ContractRedlineReview({ contractId }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId, isAuthenticated } = useAuth();
  const [uploading, setUploading] = useState(false);

  const reviewsQuery = useQuery({
    queryKey: ["contract-redlines", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/redline-reviews`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  async function handleUpload(file) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("title", `Redline — ${file.name}`);
      fd.append("file", file);
      const apiBase = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
      const tok = getAccessToken();
      const res = await fetch(`${apiBase}/contracts/${contractId}/redline-reviews/upload`, {
        method: "POST",
        headers: {
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
          ...(activeOrganizationId ? { "X-Organization-Id": activeOrganizationId } : {}),
        },
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Upload failed");
      queryClient.invalidateQueries({
        queryKey: ["contract-redlines", activeOrganizationId, contractId],
      });
      notify({
        title: `Redline analyzed (+${json.additions_count} / −${json.deletions_count} / ~${json.modifications_count})`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Redline upload failed", description: err.message, tone: "danger" });
    } finally {
      setUploading(false);
    }
  }

  async function decide(reviewId, changeId, decision) {
    try {
      await apiRequest(
        `/contracts/${contractId}/redline-reviews/${reviewId}/changes/${changeId}`,
        {
          method: "PATCH",
          body: JSON.stringify({ decision }),
        }
      );
      queryClient.invalidateQueries({
        queryKey: ["contract-redlines", activeOrganizationId, contractId],
      });
    } catch (err) {
      notify({ title: "Could not save decision", description: err.message, tone: "danger" });
    }
  }

  const reviews = reviewsQuery.data || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <Alert
        type="info"
        showIcon
        title="Redline Review tracks proposed external changes without modifying your original contract."
      />
      <Card
        title={
          <Space size={8}>
            <FileDiff size={15} style={{ color: "var(--cl-primary)" }} />
            <span>Redline Review</span>
          </Space>
        }
        extra={
          <Upload
            showUploadList={false}
            accept=".docx,.pdf,.txt,.md"
            beforeUpload={(file) => {
              handleUpload(file);
              return false;
            }}
          >
            <Button
              size="small"
              type="primary"
              loading={uploading}
              icon={<UploadIcon size={13} />}
            >
              Upload External Party Redline
            </Button>
          </Upload>
        }
      >
        {reviewsQuery.isLoading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <Spin />
          </div>
        ) : reviews.length === 0 ? (
          <Empty
            description="Upload a revised DOCX or PDF from the external party to review proposed changes."
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {reviews.map((rev) => (
              <div key={rev.id} className="cl-panel">
                <div className="cl-panel-header">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{rev.title}</div>
                    <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                      Baseline v{rev.baseline_version_number || "?"} vs {rev.revised_filename} ·{" "}
                      {rev.summary}
                    </div>
                  </div>
                  <Space size={4}>
                    <StatusBadge tone="success">+{rev.additions_count}</StatusBadge>
                    <StatusBadge tone="danger">−{rev.deletions_count}</StatusBadge>
                    <StatusBadge tone="warning">~{rev.modifications_count}</StatusBadge>
                  </Space>
                </div>
                <div className="cl-panel-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {(rev.changes || []).map((ch) => (
                    <div
                      key={ch.id}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                        padding: "12px 14px",
                        borderRadius: 8,
                        border: "1px solid var(--cl-border)",
                        background: "var(--cl-surface-subtle)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        <Space size={6} wrap>
                          <StatusBadge
                            tone={
                              ch.change_type === "inserted"
                                ? "success"
                                : ch.change_type === "deleted"
                                  ? "danger"
                                  : "warning"
                            }
                          >
                            {ch.change_type}
                          </StatusBadge>
                          <StatusBadge tone="neutral">{ch.category}</StatusBadge>
                          <span style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                            {ch.location_label}
                          </span>
                        </Space>
                        <StatusBadge tone="neutral">{ch.decision}</StatusBadge>
                      </div>
                      {ch.original_text ? (
                        <div style={{ fontSize: 12.5, color: "#dc2626", lineHeight: 1.5 }}>
                          − {ch.original_text}
                        </div>
                      ) : null}
                      {ch.proposed_text ? (
                        <div style={{ fontSize: 12.5, color: "#16a34a", lineHeight: 1.5 }}>
                          + {ch.proposed_text}
                        </div>
                      ) : null}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          gap: 6,
                          paddingTop: 8,
                          borderTop: "1px solid var(--cl-border-subtle)",
                        }}
                      >
                        <Button
                          size="small"
                          type={ch.decision === "accepted" ? "primary" : "default"}
                          onClick={() => decide(rev.id, ch.id, "accepted")}
                        >
                          Accept
                        </Button>
                        <Button
                          size="small"
                          danger={ch.decision === "rejected"}
                          onClick={() => decide(rev.id, ch.id, "rejected")}
                        >
                          Reject
                        </Button>
                        <Button
                          size="small"
                          onClick={() => decide(rev.id, ch.id, "flagged")}
                        >
                          Flag
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

export function ContractRelationships({ contractId, canWrite = true }) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId, isAuthenticated } = useAuth();

  const [addOpen, setAddOpen] = useState(false);
  const [relatedId, setRelatedId] = useState("");
  const [relType, setRelType] = useState("amendment");
  const [notes, setNotes] = useState("");

  const relsQuery = useQuery({
    queryKey: ["contract-rels", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/contracts/${contractId}/relationships`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  const allContractsQuery = useQuery({
    queryKey: ["contracts-link-options", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?page_size=100"),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && addOpen,
  });

  async function handleAdd() {
    if (!relatedId) return;
    try {
      await apiRequest(`/contracts/${contractId}/relationships`, {
        method: "POST",
        body: JSON.stringify({
          related_contract_id: relatedId,
          relationship_type: relType,
          notes: notes.trim() || null,
        }),
      });
      setAddOpen(false);
      setRelatedId("");
      setNotes("");
      queryClient.invalidateQueries({
        queryKey: ["contract-rels", activeOrganizationId, contractId],
      });
      notify({ title: "Relationship linked", tone: "success" });
    } catch (err) {
      notify({ title: "Could not link contract", description: err.message, tone: "danger" });
    }
  }

  async function handleRemove(relId) {
    try {
      await apiRequest(`/contracts/${contractId}/relationships/${relId}`, {
        method: "DELETE",
      });
      queryClient.invalidateQueries({
        queryKey: ["contract-rels", activeOrganizationId, contractId],
      });
      notify({ title: "Relationship removed", tone: "success" });
    } catch (err) {
      notify({ title: "Could not remove", description: err.message, tone: "danger" });
    }
  }

  const rels = relsQuery.data || [];

  return (
    <Card
      title={
        <Space size={8}>
          <Link2 size={15} style={{ color: "var(--cl-primary)" }} />
          <span>Related Contracts ({rels.length})</span>
        </Space>
      }
      extra={
        canWrite ? (
          <Button
            size="small"
            type="primary"
            icon={<Plus size={13} />}
            onClick={() => setAddOpen(true)}
          >
            Link Contract
          </Button>
        ) : null
      }
    >
      {relsQuery.isLoading ? (
        <div style={{ textAlign: "center", padding: 32 }}>
          <Spin />
        </div>
      ) : rels.length === 0 ? (
        <Empty
          description="No related contracts linked yet."
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {rels.map((r) => {
            const otherId =
              r.parent_contract_id === contractId
                ? r.child_contract_id
                : r.parent_contract_id;
            return (
              <div
                key={r.id}
                className="cl-list-row"
                style={{
                  border: "1px solid var(--cl-border)",
                  borderRadius: 8,
                  padding: "10px 14px",
                }}
              >
                <Space size={8} wrap>
                  <StatusBadge tone="info">{r.relationship_type}</StatusBadge>
                  <Link href={`/contracts/${otherId}`} style={{ fontWeight: 500 }}>
                    {r.other_contract_number || r.related_contract_number || "Open Contract"}
                    {r.other_contract_title || r.related_contract_title
                      ? ` — ${r.other_contract_title || r.related_contract_title}`
                      : ""}
                  </Link>
                </Space>
                {canWrite ? (
                  <Button
                    size="small"
                    danger
                    icon={<Trash2 size={12} />}
                    onClick={() => handleRemove(r.id)}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={addOpen}
        onCancel={() => setAddOpen(false)}
        title="Link Related Contract"
        closeIcon={<X size={16} />}
        onOk={handleAdd}
        okButtonProps={{ disabled: !relatedId }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
          <FormField label="Relationship Type" htmlFor="rel-type" required>
            <Select
              id="rel-type"
              style={{ width: "100%" }}
              value={relType}
              onChange={setRelType}
              options={REL_OPTIONS}
            />
          </FormField>
          <FormField label="Target Contract" htmlFor="rel-target" required>
            <Select
              id="rel-target"
              showSearch
              optionFilterProp="label"
              style={{ width: "100%" }}
              placeholder="Select contract..."
              value={relatedId || undefined}
              onChange={(v) => setRelatedId(v || "")}
              options={(allContractsQuery.data?.items || [])
                .filter((c) => c.id !== contractId)
                .map((c) => ({
                  value: c.id,
                  label: `${c.contract_number} — ${c.title}`,
                }))}
            />
          </FormField>
          <FormField label="Notes (optional)" htmlFor="rel-notes">
            <Input
              id="rel-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Supersedes 2025 MSA"
            />
          </FormField>
        </div>
      </Modal>
    </Card>
  );
}
