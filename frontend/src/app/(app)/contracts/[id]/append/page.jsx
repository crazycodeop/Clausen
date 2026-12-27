"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Breadcrumb, Button, Card, Space, Switch } from "antd";
import { ArrowDown, ArrowUp, FileText, Save, Trash2 } from "lucide-react";
import { FileDropzone } from "@/components/documents/FileDropzone";
import { PageHeader } from "@/components/page-header";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function AppendDocumentsPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId } = useAuth();

  const [draftIds, setDraftIds] = useState(null);
  const [draftAuthoritative, setDraftAuthoritative] = useState(null);
  const [saving, setSaving] = useState(false);
  const [building, setBuilding] = useState(false);

  const contractQuery = useQuery({
    queryKey: ["contract", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const docsQuery = useQuery({
    queryKey: ["contract-documents", activeOrganizationId, id],
    queryFn: () => apiRequest(`/documents?contract_id=${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const appendicesQuery = useQuery({
    queryKey: ["contract-appendices", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}/appendices`),
    enabled: Boolean(activeOrganizationId),
  });

  const selectedIds =
    draftIds ?? (appendicesQuery.data?.appendices || []).map((a) => a.document_id);
  const authoritative =
    draftAuthoritative ?? Boolean(appendicesQuery.data?.authoritative_merged_pdf);
  const setSelectedIds = (updater) => {
    setDraftIds((prev) => {
      const base =
        prev ?? (appendicesQuery.data?.appendices || []).map((a) => a.document_id);
      return typeof updater === "function" ? updater(base) : updater;
    });
  };
  const setAuthoritative = (val) => setDraftAuthoritative(val);

  const allDocs = docsQuery.data?.items || [];
  const candidateDocs = allDocs.filter((d) => d.document_type === "supporting_document");
  const docsById = Object.fromEntries(candidateDocs.map((d) => [d.id, d]));

  const includedDocs = selectedIds.map((oid) => docsById[oid]).filter(Boolean);
  const excludedDocs = candidateDocs.filter((d) => !selectedIds.includes(d.id));

  async function persist(nextIds, nextAuth) {
    setSaving(true);
    try {
      await apiRequest(`/contracts/${id}/appendices`, {
        method: "PUT",
        body: JSON.stringify({
          document_ids: nextIds,
          authoritative_merged_pdf: nextAuth,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["contract-appendices", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({ title: "Appendix order saved", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save order", description: err.message, tone: "danger" });
    } finally {
      setSaving(false);
    }
  }

  function move(idx, dir) {
    const ids = [...selectedIds];
    const target = idx + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    setSelectedIds(ids);
  }

  async function handleBuild() {
    setBuilding(true);
    try {
      await apiRequest(`/contracts/${id}/appendices`, {
        method: "PUT",
        body: JSON.stringify({
          document_ids: selectedIds,
          authoritative_merged_pdf: authoritative,
        }),
      });
      const res = await apiRequest(`/contracts/${id}/final-agreement/build`, {
        method: "POST",
      });
      queryClient.invalidateQueries({ queryKey: ["contract-documents", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-appendices", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      notify({
        title: `Combined PDF generated (${res.page_count} pages, v${res.version_number || 1})`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Could not combine PDFs", description: err.message, tone: "danger" });
    } finally {
      setBuilding(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Append & Merge PDFs"
        subtitle={
          contractQuery.data
            ? `${contractQuery.data.contract_number} — Stamp paper first, then main agreement, then selected appendices.`
            : ""
        }
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link href="/contracts">Contracts</Link> },
              {
                title: (
                  <Link href={`/contracts/${id}`}>
                    {contractQuery.data?.contract_number || "Contract"}
                  </Link>
                ),
              },
              { title: "Append PDFs" },
            ]}
          />
        }
        actions={
          <Space>
            <Button
              icon={<Save size={14} />}
              loading={saving}
              onClick={() => persist(selectedIds, authoritative)}
            >
              Save Order
            </Button>
            <Button type="primary" loading={building} onClick={handleBuild}>
              Generate Combined PDF
            </Button>
          </Space>
        }
      />

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <Card styles={{ body: { padding: "14px 16px" } }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Authoritative merged PDF</div>
              <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                Automatically rebuild the combined PDF whenever the main DOCX is saved through WebDAV.
              </div>
            </div>
            <Switch checked={authoritative} onChange={(val) => setAuthoritative(val)} />
          </div>
        </Card>

        <Card title="Upload Appendix PDF">
          <FileDropzone
            contractId={id}
            documentType="supporting_document"
            onUploaded={() =>
              queryClient.invalidateQueries({
                queryKey: ["contract-documents", activeOrganizationId, id],
              })
            }
          />
        </Card>

        <Card
          title={`Included Appendices (${includedDocs.length})`}
          styles={{ body: { padding: 0 } }}
        >
          {includedDocs.length === 0 ? (
            <div
              style={{
                textAlign: "center",
                padding: "28px 16px",
                fontSize: 13,
                color: "var(--cl-text-muted)",
              }}
            >
              No appendices selected for merge. Ordinary supporting documents stay excluded.
            </div>
          ) : (
            includedDocs.map((d, idx) => (
              <div
                key={d.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 16px",
                  borderBottom:
                    idx < includedDocs.length - 1 ? "1px solid var(--cl-border)" : "none",
                }}
              >
                <Space>
                  <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                    {idx + 1}.
                  </span>
                  <FileText size={15} style={{ color: "var(--cl-text-muted)" }} />
                  <span style={{ fontWeight: 500, fontSize: 13 }}>{d.title}</span>
                </Space>
                <Space size={6}>
                  <Button
                    size="small"
                    disabled={idx === 0}
                    icon={<ArrowUp size={13} />}
                    onClick={() => move(idx, -1)}
                  />
                  <Button
                    size="small"
                    disabled={idx === includedDocs.length - 1}
                    icon={<ArrowDown size={13} />}
                    onClick={() => move(idx, 1)}
                  />
                  <Button
                    size="small"
                    danger
                    icon={<Trash2 size={13} />}
                    onClick={() => setSelectedIds((ids) => ids.filter((x) => x !== d.id))}
                  />
                </Space>
              </div>
            ))
          )}
        </Card>

        {excludedDocs.length > 0 ? (
          <Card
            title="Available Supporting Documents (Excluded from Merge)"
            styles={{ body: { padding: 0 } }}
          >
            {excludedDocs.map((d, idx) => (
              <div
                key={d.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "10px 16px",
                  borderBottom:
                    idx < excludedDocs.length - 1 ? "1px solid var(--cl-border)" : "none",
                }}
              >
                <Space>
                  <FileText size={15} style={{ color: "var(--cl-text-muted)" }} />
                  <span style={{ fontSize: 13 }}>{d.title}</span>
                </Space>
                <Button
                  size="small"
                  onClick={() => setSelectedIds((ids) => [...ids, d.id])}
                >
                  Include in PDF
                </Button>
              </div>
            ))}
          </Card>
        ) : null}
      </div>
    </div>
  );
}
