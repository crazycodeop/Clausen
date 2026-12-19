"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, PenLine, Send, ShieldAlert, XCircle } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Separator } from "@/components/ui/separator";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function SignaturesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [contractId, setContractId] = useState("");
  const [documentVersionId, setDocumentVersionId] = useState("");
  const [title, setTitle] = useState("");
  const [signingOrder, setSigningOrder] = useState("sequential");
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [providerCode, setProviderCode] = useState("sandbox");
  const [providerName, setProviderName] = useState("Built-in Sandbox Signer");

  const providersQuery = useQuery({
    queryKey: ["signature-providers", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/providers"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const requestsQuery = useQuery({
    queryKey: ["signature-requests", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/requests"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts-for-sig", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?limit=50"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractDocsQuery = useQuery({
    queryKey: ["contract-docs-for-sig", activeOrganizationId, contractId],
    queryFn: () => apiRequest(`/documents?contract_id=${contractId}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(contractId),
  });

  async function handleAddProvider(e) {
    e.preventDefault();
    try {
      await apiRequest("/signatures/providers", {
        method: "POST",
        body: JSON.stringify({
          provider_code: providerCode,
          display_name: providerName,
          environment: providerCode === "sandbox" ? "sandbox" : "production",
          is_default: true,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["signature-providers", activeOrganizationId] });
      notify({ title: "Signature provider configured", tone: "success" });
    } catch (err) {
      notify({ title: "Provider setup failed", description: err.message, tone: "danger" });
    }
  }

  async function handleSendRequest(e) {
    e.preventDefault();
    if (!contractId || !documentVersionId || !title.trim() || !signerName.trim() || !signerEmail.trim()) {
      return;
    }
    try {
      await apiRequest("/signatures/requests", {
        method: "POST",
        body: JSON.stringify({
          contract_id: contractId,
          document_version_id: documentVersionId,
          title: title.trim(),
          signing_order: signingOrder,
          participants: [
            {
              name: signerName.trim(),
              email: signerEmail.trim(),
              role: "signer",
              routing_order: 1,
            },
          ],
        }),
      });
      setTitle("");
      setSignerName("");
      setSignerEmail("");
      queryClient.invalidateQueries({ queryKey: ["signature-requests", activeOrganizationId] });
      notify({ title: "Signature envelope sent", tone: "success" });
    } catch (err) {
      notify({ title: "Could not send request", description: err.message, tone: "danger" });
    }
  }

  async function handleSimulateSandboxSign(req) {
    try {
      await apiRequest("/webhooks/signatures/sandbox", {
        method: "POST",
        headers: {
          "X-Webhook-Event-Id": `ui_sim_${req.id}_${Date.now()}`,
        },
        body: JSON.stringify({
          provider_envelope_id: req.provider_envelope_id,
          event_type: "completed",
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["signature-requests", activeOrganizationId] });
      notify({
        title: "Sandbox signing completed",
        description: "Signed PDF and Audit Certificate archived to contract documents.",
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Simulation failed", description: err.message, tone: "danger" });
    }
  }

  async function handleVoidRequest(reqId) {
    try {
      await apiRequest(`/signatures/requests/${reqId}/void`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["signature-requests", activeOrganizationId] });
      notify({ title: "Envelope voided", tone: "neutral" });
    } catch (err) {
      notify({ title: "Void failed", description: err.message, tone: "danger" });
    }
  }

  const versionOptions = (contractDocsQuery.data?.items || [])
    .filter((d) => d.current_version_id)
    .map((d) => ({
      id: d.current_version_id,
      label: `${d.title} (v${d.current_version_number})`,
    }));

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Digital Execution"
        title="Signature Envelopes"
        description="Route contracts for sequential or parallel execution with signed PDF and completion certificate archival."
        actions={
          <StatusBadge tone="warning" className="h-6 px-2.5">
            <AlertTriangle className="size-3" />
            Sandbox envelopes display non-binding legal disclaimers
          </StatusBadge>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3 xl:items-start">
        <Card className="gap-4 py-5 shadow-[var(--shadow-sm)] xl:col-span-2">
          <CardHeader className="px-5 pb-0">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <PenLine className="size-4 text-primary" strokeWidth={1.75} />
              Send Signature Request
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5">
            <form onSubmit={handleSendRequest} className="space-y-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <FormField label="Contract" htmlFor="sig-contract" required>
                  <NativeSelect
                    id="sig-contract"
                    className="w-full"
                    value={contractId}
                    onChange={(e) => {
                      setContractId(e.target.value);
                      setDocumentVersionId("");
                    }}
                    required
                  >
                    <NativeSelectOption value="">Select contract...</NativeSelectOption>
                    {(contractsQuery.data?.items || []).map((c) => (
                      <NativeSelectOption key={c.id} value={c.id}>
                        {c.contract_number} — {c.title}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Document Version" htmlFor="sig-doc" required>
                  <NativeSelect
                    id="sig-doc"
                    className="w-full"
                    value={documentVersionId}
                    onChange={(e) => setDocumentVersionId(e.target.value)}
                    required
                  >
                    <NativeSelectOption value="">
                      Select uploaded document...
                    </NativeSelectOption>
                    {versionOptions.map((v) => (
                      <NativeSelectOption key={v.id} value={v.id}>
                        {v.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label="Envelope Title" htmlFor="sig-title" required>
                  <Input
                    id="sig-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="MSA Execution Copy"
                    required
                  />
                </FormField>
                <FormField label="Signing Order" htmlFor="sig-order">
                  <NativeSelect
                    id="sig-order"
                    className="w-full"
                    value={signingOrder}
                    onChange={(e) => setSigningOrder(e.target.value)}
                  >
                    <NativeSelectOption value="sequential">Sequential</NativeSelectOption>
                    <NativeSelectOption value="parallel">Parallel</NativeSelectOption>
                  </NativeSelect>
                </FormField>
                <FormField label="Primary Signer Name" htmlFor="sig-name" required>
                  <Input
                    id="sig-name"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="Jordan Counsel"
                    required
                  />
                </FormField>
                <FormField label="Primary Signer Email" htmlFor="sig-email" required>
                  <Input
                    id="sig-email"
                    type="email"
                    value={signerEmail}
                    onChange={(e) => setSignerEmail(e.target.value)}
                    placeholder="jordan@counterparty.com"
                    required
                  />
                </FormField>
              </div>
              <Button type="submit" size="sm">
                <Send className="size-3.5" />
                Dispatch Envelope
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
          <CardHeader className="px-5 pb-0">
            <CardTitle className="text-sm font-semibold text-foreground">
              Signature Providers
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 px-5">
            <form onSubmit={handleAddProvider} className="space-y-3.5">
              <FormField label="Provider" htmlFor="sig-provider">
                <NativeSelect
                  id="sig-provider"
                  className="w-full"
                  value={providerCode}
                  onChange={(e) => setProviderCode(e.target.value)}
                >
                  <NativeSelectOption value="sandbox">
                    Sandbox (Test Mode)
                  </NativeSelectOption>
                  <NativeSelectOption value="docusign">DocuSign</NativeSelectOption>
                  <NativeSelectOption value="leegality">
                    Leegality (Aadhaar eSign)
                  </NativeSelectOption>
                  <NativeSelectOption value="digio">Digio</NativeSelectOption>
                  <NativeSelectOption value="emudhra">eMudhra</NativeSelectOption>
                </NativeSelect>
              </FormField>
              <FormField label="Display Name" htmlFor="sig-provider-name" required>
                <Input
                  id="sig-provider-name"
                  value={providerName}
                  onChange={(e) => setProviderName(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" variant="secondary" size="sm" className="w-full">
                Save Default Provider
              </Button>
            </form>

            <Separator />

            <div className="space-y-2">
              {(providersQuery.data || []).map((p) => (
                <div key={p.id} className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">{p.display_name}</span>
                  <StatusBadge tone={p.environment === "sandbox" ? "warning" : "info"}>
                    {p.provider_code}
                  </StatusBadge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <DataTable
        searchable
        searchPlaceholder="Filter signature envelopes..."
        paginated
        pageSize={15}
        columns={[
          {
            key: "title",
            header: "Envelope",
            sortable: true,
            render: (r) => (
              <div>
                <div className="font-medium text-foreground">{r.title}</div>
                {r.is_sandbox ? (
                  <div className="mt-1 inline-flex items-center gap-1 rounded bg-warning-subtle px-1.5 py-0.5 font-mono-meta text-[10px] font-semibold text-warning">
                    <ShieldAlert className="size-3" />
                    {r.sandbox_disclaimer || "SANDBOX / NON-BINDING TEST SIGNATURE"}
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            key: "status",
            header: "Status",
            sortable: true,
            render: (r) => (
              <StatusPill
                status={r.status}
                tone={
                  r.status === "completed"
                    ? "success"
                    : r.status === "voided" || r.status === "declined"
                      ? "danger"
                      : "info"
                }
              />
            ),
          },
          {
            key: "participants",
            header: "Signers",
            render: (r) =>
              (r.participants || []).map((p) => `${p.name} (${p.status})`).join(", "),
          },
          {
            key: "actions",
            header: "Actions",
            align: "right",
            render: (r) => (
              <div className="inline-flex items-center justify-end gap-1.5">
                {r.is_sandbox && r.status !== "completed" && r.status !== "voided" ? (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => handleSimulateSandboxSign(r)}
                  >
                    <CheckCircle2 className="size-3 text-success" />
                    Simulate Complete
                  </Button>
                ) : null}
                {r.status !== "completed" && r.status !== "voided" ? (
                  <Button size="xs" variant="ghost" onClick={() => handleVoidRequest(r.id)}>
                    <XCircle className="size-3 text-destructive" />
                    Void
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]}
        rows={requestsQuery.data || []}
        loading={requestsQuery.isLoading}
        emptyTitle="No signature envelopes sent yet"
        emptyDescription="Select a contract and document above to dispatch your first signature request."
      />
    </div>
  );
}
