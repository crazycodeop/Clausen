"use client";

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Breadcrumb, Button, Card, Col, Input, Row, Segmented, Select, Space } from "antd";
import { Mail, Phone, Send, User } from "lucide-react";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function InitiateContractPage({ params }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { user, activeOrganizationId } = useAuth();

  const [action, setAction] = useState("review"); // "review" | "approval" | "execution"
  const [assigneeId, setAssigneeId] = useState("");
  const [title, setTitle] = useState("Internal Review");
  const [remarks, setRemarks] = useState("");
  const [draftProviderId, setDraftProviderId] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const contractQuery = useQuery({
    queryKey: ["contract", activeOrganizationId, id],
    queryFn: () => apiRequest(`/contracts/${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const membersQuery = useQuery({
    queryKey: ["org-members", activeOrganizationId],
    queryFn: () => apiRequest("/organizations/current/members"),
    enabled: Boolean(activeOrganizationId),
  });

  const docsQuery = useQuery({
    queryKey: ["contract-documents", activeOrganizationId, id],
    queryFn: () => apiRequest(`/documents?contract_id=${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const providersQuery = useQuery({
    queryKey: ["sig-providers", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/providers"),
    enabled: Boolean(activeOrganizationId),
  });

  const contract = contractQuery.data;
  const members = useMemo(
    () => (membersQuery.data || []).filter((m) => m.status === "active"),
    [membersQuery.data]
  );
  const providers = useMemo(() => providersQuery.data || [], [providersQuery.data]);
  const defaultProviderId =
    providers.find((p) => p.is_default)?.id || providers[0]?.id || undefined;
  const selectedProviderId = draftProviderId ?? defaultProviderId;

  // Read-only signatories pulled directly from the contract parties (single source of truth)
  const attachedContacts = useMemo(() => contract?.contacts || [], [contract]);
  const internalSigner = useMemo(() => {
    const internalContact = attachedContacts.find((c) =>
      String(c.role_in_contract || "").toLowerCase().includes("internal")
    );
    if (internalContact?.email) {
      return {
        name: internalContact.full_name || "",
        email: internalContact.email || "",
        phone: internalContact.phone || "",
        org: internalContact.organization_name || "",
      };
    }
    const owner = members.find((m) => m.user_id === contract?.owner_user_id);
    if (owner?.email) {
      return { name: owner.full_name || "", email: owner.email, phone: "", org: "" };
    }
    if (user?.email) {
      return { name: user.full_name || "", email: user.email, phone: "", org: "" };
    }
    return { name: "", email: "", phone: "", org: "" };
  }, [attachedContacts, members, contract, user]);

  const counterpartySigner = useMemo(() => {
    const nonInternal = attachedContacts.filter(
      (c) =>
        !String(c.role_in_contract || "").toLowerCase().includes("internal") &&
        c.email !== internalSigner.email
    );
    const sigContact =
      nonInternal.find((c) =>
        String(c.role_in_contract || "").toLowerCase().includes("sign")
      ) || nonInternal[0];
    if (sigContact) {
      return {
        name: sigContact.full_name || "",
        email: sigContact.email || "",
        phone: sigContact.phone || "",
        org: sigContact.organization_name || contract?.counterparty?.legal_name || "",
      };
    }
    return {
      name: "",
      email: "",
      phone: "",
      org: contract?.counterparty?.legal_name || "",
    };
  }, [attachedContacts, internalSigner.email, contract]);

  const signerName = internalSigner.name;
  const signerEmail = internalSigner.email;
  const cpName = counterpartySigner.name;
  const cpEmail = counterpartySigner.email;
  const executionMissingSigner =
    action === "execution" && (!signerEmail.trim() || !cpEmail.trim());

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const docs = docsQuery.data?.items || [];
      const primary =
        docs.find((d) => d.id === contract?.primary_document_id) ||
        docs.find(
          (d) =>
            d.document_type !== "supporting_document" && d.document_type !== "stamp_paper"
        );

      if (action === "review" || action === "approval") {
        if (!assigneeId) {
          notify({ title: "Select a user", tone: "danger" });
          setSubmitting(false);
          return;
        }
        await apiRequest(`/contracts/${id}/approvals`, {
          method: "POST",
          body: JSON.stringify({
            title:
              title.trim() ||
              (action === "review" ? "Internal Review" : "Contract Approval"),
            review_type: action,
            instructions: remarks.trim() || null,
            document_version_id: primary?.current_version_id || null,
            approval_mode: "single",
            approver_user_ids: [assigneeId],
          }),
        });
        notify({
          title: action === "review" ? "Review initiated" : "Approval initiated",
          tone: "success",
        });
      } else {
        if (!primary?.current_version_id) {
          throw new Error("Attach a main agreement document first.");
        }
        const participants = [];
        if (signerName.trim() && signerEmail.trim()) {
          participants.push({
            name: signerName.trim(),
            email: signerEmail.trim(),
            participant_type: "internal",
            role: "signer",
            routing_order: 1,
          });
        }
        if (cpName.trim() && cpEmail.trim()) {
          participants.push({
            name: cpName.trim(),
            email: cpEmail.trim(),
            participant_type: "external",
            role: "signer",
            routing_order: 2,
          });
        }
        if (participants.length === 0) {
          throw new Error("Enter at least one signer.");
        }
        await apiRequest("/signatures/requests", {
          method: "POST",
          body: JSON.stringify({
            contract_id: id,
            document_version_id: primary.current_version_id,
            ...(selectedProviderId ? { signature_provider_id: selectedProviderId } : {}),
            title: contract?.title || "Contract Execution",
            signing_order: "sequential",
            participants,
          }),
        });
        notify({ title: "Execution initiated and signer notified", tone: "success" });
      }
      queryClient.invalidateQueries({ queryKey: ["contract", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      queryClient.invalidateQueries({ queryKey: ["contract-approvals", activeOrganizationId, id] });
      queryClient.invalidateQueries({ queryKey: ["contract-sig-requests", activeOrganizationId, id] });
      queryClient.invalidateQueries({
        queryKey: ["contract-execution-summary", activeOrganizationId, id],
      });
      queryClient.invalidateQueries({ queryKey: ["contract-timeline", activeOrganizationId, id] });
      router.push(`/contracts/${id}`);
    } catch (err) {
      notify({ title: "Could not initiate", description: err.message, tone: "danger" });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Initiate"
        subtitle={contract ? `${contract.contract_number} — ${contract.title}` : ""}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link href="/contracts">Contracts</Link> },
              {
                title: (
                  <Link href={`/contracts/${id}`}>
                    {contract?.contract_number || "Contract"}
                  </Link>
                ),
              },
              { title: "Initiate" },
            ]}
          />
        }
      />

      <Card>
        <form
          onSubmit={handleSubmit}
          style={{ display: "flex", flexDirection: "column", gap: 16 }}
        >
          <Segmented
            block
            value={action}
            onChange={(val) => {
              setAction(val);
              if (val === "review") setTitle("Internal Review");
              if (val === "approval") setTitle("Contract Approval");
            }}
            options={[
              { label: "Review", value: "review" },
              { label: "Approval", value: "approval" },
              { label: "Execution", value: "execution" },
            ]}
          />

          {action === "review" || action === "approval" ? (
            <>
              <FormField label="Label" htmlFor="init-title">
                <Input
                  id="init-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </FormField>
              <FormField
                label={action === "review" ? "Select Reviewer" : "Select Approver"}
                htmlFor="init-user"
                required
              >
                <Select
                  id="init-user"
                  showSearch
                  optionFilterProp="label"
                  placeholder="Choose team member..."
                  value={assigneeId || undefined}
                  onChange={(val) => setAssigneeId(val)}
                  style={{ width: "100%" }}
                  options={members.map((m) => ({
                    value: m.user_id,
                    label: `${m.full_name}${m.job_title ? ` — ${m.job_title}` : ""} (${m.email})`,
                  }))}
                />
              </FormField>
              <FormField label="Remarks / instructions (optional)" htmlFor="init-remarks">
                <Input.TextArea
                  id="init-remarks"
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                />
              </FormField>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              {providers.length > 0 ? (
                <FormField label="Signature Provider" htmlFor="ex-provider">
                  <Select
                    id="ex-provider"
                    style={{ width: "100%" }}
                    value={selectedProviderId}
                    onChange={(val) => setDraftProviderId(val)}
                    options={providers.map((p) => ({
                      value: p.id,
                      label: `${p.display_name} (${p.environment})${
                        p.is_default ? " — Default" : ""
                      }`,
                    }))}
                  />
                </FormField>
              ) : null}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--cl-text)" }}>
                  Signatories (from contract)
                </span>
                <Link
                  href={`/contracts/${id}`}
                  style={{ fontSize: 12.5, fontWeight: 500 }}
                >
                  Edit parties on contract
                </Link>
              </div>

              {executionMissingSigner ? (
                <Alert
                  type="warning"
                  showIcon
                  title="Both internal and external party signatories need a valid email on the contract before initiating execution."
                />
              ) : null}

              <Row gutter={[16, 16]}>
                {[
                  { label: "Internal Signatory", data: internalSigner },
                  { label: "External Party Signatory", data: counterpartySigner },
                ].map(({ label, data }) => (
                  <Col xs={24} md={12} key={label}>
                    <div
                      style={{
                        border: "1px solid var(--cl-border)",
                        borderRadius: 8,
                        padding: "14px 16px",
                        background: "var(--cl-surface-subtle)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          fontSize: 11.5,
                          fontWeight: 600,
                          textTransform: "uppercase",
                          letterSpacing: "0.04em",
                          color: "var(--cl-text-muted)",
                        }}
                      >
                        {label}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 13.5,
                          fontWeight: 600,
                          color: data.name ? "var(--cl-text)" : "var(--cl-text-muted)",
                        }}
                      >
                        <User size={13} />
                        <span>{data.name || "Not assigned"}</span>
                      </div>
                      {data.org ? (
                        <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                          {data.org}
                        </div>
                      ) : null}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 12.5,
                          color: data.email ? "var(--cl-text-secondary)" : "var(--cl-danger-text)",
                        }}
                      >
                        <Mail size={12} />
                        <span>{data.email || "Missing email"}</span>
                      </div>
                      {data.phone ? (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12.5,
                            color: "var(--cl-text-secondary)",
                          }}
                        >
                          <Phone size={12} />
                          <span>{data.phone}</span>
                        </div>
                      ) : null}
                    </div>
                  </Col>
                ))}
              </Row>
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 6 }}>
            <Space>
              <Link href={`/contracts/${id}`}>
                <Button>Cancel</Button>
              </Link>
              <Button
                type="primary"
                htmlType="submit"
                loading={submitting}
                disabled={executionMissingSigner}
                icon={<Send size={14} />}
              >
                {`Initiate ${
                  action === "review"
                    ? "Review"
                    : action === "approval"
                      ? "Approval"
                      : "Execution"
                }`}
              </Button>
            </Space>
          </div>
        </form>
      </Card>
    </div>
  );
}
