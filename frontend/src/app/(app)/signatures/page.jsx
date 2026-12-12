"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileSignature, Send, ShieldAlert, XCircle } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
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
    .map((d) => ({ id: d.current_version_id, label: `${d.title} (v${d.current_version_number})` }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Digital Execution
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Signature Envelopes
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Route contracts for sequential or parallel execution with signed PDF & certificate archival.
          </p>
        </div>
        <Badge tone="warning">
          <AlertTriangle className="mr-1 h-3.5 w-3.5" />
          Sandbox envelopes display non-binding legal disclaimers
        </Badge>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleSendRequest}
          className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-2"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <FileSignature className="h-4 w-4 text-[var(--accent-primary)]" />
            Send Signature Request
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Contract</label>
              <select
                value={contractId}
                onChange={(e) => {
                  setContractId(e.target.value);
                  setDocumentVersionId("");
                }}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
                required
              >
                <option value="">Select contract...</option>
                {(contractsQuery.data?.items || []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.contract_number} — {c.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Document Version</label>
              <select
                value={documentVersionId}
                onChange={(e) => setDocumentVersionId(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
                required
              >
                <option value="">Select uploaded document...</option>
                {versionOptions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Envelope Title</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="MSA Execution Copy"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Signing Order</label>
              <select
                value={signingOrder}
                onChange={(e) => setSigningOrder(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
              >
                <option value="sequential">Sequential</option>
                <option value="parallel">Parallel</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Primary Signer Name</label>
              <Input
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder="Jordan Counsel"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Primary Signer Email</label>
              <Input
                type="email"
                value={signerEmail}
                onChange={(e) => setSignerEmail(e.target.value)}
                placeholder="jordan@counterparty.com"
                required
              />
            </div>
          </div>
          <Button type="submit">
            <Send className="mr-1.5 h-3.5 w-3.5" />
            Dispatch Envelope
          </Button>
        </form>

        <form
          onSubmit={handleAddProvider}
          className="space-y-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
        >
          <div className="text-sm font-semibold">Signature Providers</div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Adapter</label>
            <select
              value={providerCode}
              onChange={(e) => setProviderCode(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
            >
              <option value="sandbox">Sandbox (Built-in Test)</option>
              <option value="docusign">DocuSign</option>
              <option value="leegality">Leegality (India Aadhaar)</option>
              <option value="digio">Digio</option>
              <option value="emudhra">eMudhra</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--text-muted)]">Display Name</label>
            <Input
              value={providerName}
              onChange={(e) => setProviderName(e.target.value)}
              required
            />
          </div>
          <Button type="submit" variant="secondary" className="w-full">
            Save Default Provider
          </Button>
          <div className="pt-2 space-y-1">
            {(providersQuery.data || []).map((p) => (
              <div key={p.id} className="flex items-center justify-between text-xs">
                <span>{p.display_name}</span>
                <Badge tone={p.environment === "sandbox" ? "warning" : "info"}>
                  {p.provider_code}
                </Badge>
              </div>
            ))}
          </div>
        </form>
      </div>

      <DataTable
        columns={[
          {
            key: "title",
            header: "Envelope",
            render: (r) => (
              <div>
                <div className="font-medium text-[var(--text-primary)]">{r.title}</div>
                {r.is_sandbox ? (
                  <div className="mt-1 inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono-meta text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    <ShieldAlert className="h-3 w-3" />
                    {r.sandbox_disclaimer || "SANDBOX / NON-BINDING TEST SIGNATURE"}
                  </div>
                ) : null}
              </div>
            ),
          },
          {
            key: "status",
            header: "Status",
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
              (r.participants || [])
                .map((p) => `${p.name} (${p.status})`)
                .join(", "),
          },
          {
            key: "actions",
            header: "Actions",
            render: (r) => (
              <div className="flex items-center gap-1.5">
                {r.is_sandbox && r.status !== "completed" && r.status !== "voided" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleSimulateSandboxSign(r)}
                  >
                    <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" />
                    Simulate Complete
                  </Button>
                ) : null}
                {r.status !== "completed" && r.status !== "voided" ? (
                  <Button size="sm" variant="ghost" onClick={() => handleVoidRequest(r.id)}>
                    <XCircle className="mr-1 h-3 w-3 text-rose-500" />
                    Void
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]}
        rows={requestsQuery.data || []}
        emptyTitle="No signature envelopes sent yet"
      />
    </div>
  );
}
