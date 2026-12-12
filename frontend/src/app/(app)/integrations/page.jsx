"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, RefreshCw, ShieldCheck, Trash2, Webhook } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [category, setCategory] = useState("ai");
  const [providerCode, setProviderCode] = useState("groq");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [submittingCred, setSubmittingCred] = useState(false);

  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhookDesc, setWebhookDesc] = useState("");
  const [webhookEvents, setWebhookEvents] = useState("contract.created,signature.completed");
  const [newSigningSecret, setNewSigningSecret] = useState(null);
  const [selectedCredentialId, setSelectedCredentialId] = useState(null);
  const [selectedWebhookId, setSelectedWebhookId] = useState(null);

  const credentialsQuery = useQuery({
    queryKey: ["integrations", activeOrganizationId],
    queryFn: () => apiRequest("/integrations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const webhooksQuery = useQuery({
    queryKey: ["webhooks", activeOrganizationId],
    queryFn: () => apiRequest("/webhooks"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const credLogsQuery = useQuery({
    queryKey: ["integration-logs", activeOrganizationId, selectedCredentialId],
    queryFn: () => apiRequest(`/integrations/${selectedCredentialId}/logs`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(selectedCredentialId),
  });

  const webhookDeliveriesQuery = useQuery({
    queryKey: ["webhook-deliveries", activeOrganizationId, selectedWebhookId],
    queryFn: () => apiRequest(`/webhooks/${selectedWebhookId}/deliveries`),
    enabled: isAuthenticated && Boolean(activeOrganizationId) && Boolean(selectedWebhookId),
  });

  async function handleCreateCredential(e) {
    e.preventDefault();
    if (!label.trim() || !apiKey.trim()) return;
    setSubmittingCred(true);
    try {
      await apiRequest("/integrations", {
        method: "POST",
        body: JSON.stringify({
          category,
          provider_code: providerCode.trim(),
          label: label.trim(),
          secret_payload: { api_key: apiKey.trim() },
          config_metadata: baseUrl.trim() ? { base_url: baseUrl.trim() } : {},
        }),
      });
      setLabel("");
      setApiKey("");
      setBaseUrl("");
      queryClient.invalidateQueries({ queryKey: ["integrations", activeOrganizationId] });
      notify({ title: "Encrypted credential stored", tone: "success" });
    } catch (err) {
      notify({ title: "Credential error", description: err.message, tone: "danger" });
    } finally {
      setSubmittingCred(false);
    }
  }

  async function handleTestCredential(id) {
    try {
      const res = await apiRequest(`/integrations/${id}/test`, { method: "POST" });
      queryClient.invalidateQueries({ queryKey: ["integrations", activeOrganizationId] });
      notify({
        title: res.ok ? "Connection healthy" : "Connection check failed",
        description: `${res.provider} (${res.latency_ms}ms)`,
        tone: res.ok ? "success" : "danger",
      });
    } catch (err) {
      notify({ title: "Test failed", description: err.message, tone: "danger" });
    }
  }

  async function handleRevokeCredential(id) {
    try {
      await apiRequest(`/integrations/${id}`, { method: "DELETE" });
      queryClient.invalidateQueries({ queryKey: ["integrations", activeOrganizationId] });
      notify({ title: "Credential revoked", tone: "neutral" });
    } catch (err) {
      notify({ title: "Revoke failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCreateWebhook(e) {
    e.preventDefault();
    if (!webhookUrl.trim()) return;
    try {
      const events = webhookEvents
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await apiRequest("/webhooks", {
        method: "POST",
        body: JSON.stringify({
          url: webhookUrl.trim(),
          description: webhookDesc.trim() || null,
          subscribed_events: events.length > 0 ? events : ["*"],
        }),
      });
      setWebhookUrl("");
      setWebhookDesc("");
      setNewSigningSecret(res.signing_secret);
      queryClient.invalidateQueries({ queryKey: ["webhooks", activeOrganizationId] });
      notify({ title: "Webhook endpoint registered", tone: "success" });
    } catch (err) {
      notify({ title: "Webhook failed", description: err.message, tone: "danger" });
    }
  }

  async function handleToggleWebhook(endpoint) {
    try {
      await apiRequest(`/webhooks/${endpoint.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !endpoint.is_active }),
      });
      queryClient.invalidateQueries({ queryKey: ["webhooks", activeOrganizationId] });
    } catch (err) {
      notify({ title: "Update failed", description: err.message, tone: "danger" });
    }
  }

  async function handleDeleteWebhook(id) {
    try {
      await apiRequest(`/webhooks/${id}`, { method: "DELETE" });
      queryClient.invalidateQueries({ queryKey: ["webhooks", activeOrganizationId] });
      notify({ title: "Webhook deleted", tone: "neutral" });
    } catch (err) {
      notify({ title: "Delete failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Integrations & Outbound Events
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Credential Vault & Webhooks
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Tenant-isolated AES-256-GCM encrypted secrets (AAD-bound) and HMAC-SHA256 webhooks.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          Secrets are never returned in plaintext after creation.
        </div>
      </div>

      <Tabs defaultValue="credentials">
        <TabsList>
          <TabsTrigger value="credentials">
            <KeyRound className="mr-1.5 h-3.5 w-3.5" />
            Encrypted Credentials
          </TabsTrigger>
          <TabsTrigger value="webhooks">
            <Webhook className="mr-1.5 h-3.5 w-3.5" />
            Outbound Webhooks
          </TabsTrigger>
        </TabsList>

        <TabsContent value="credentials" className="mt-4 space-y-5">
          <form
            onSubmit={handleCreateCredential}
            className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-6"
          >
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
              >
                <option value="ai">AI Provider</option>
                <option value="signature">Signature</option>
                <option value="email">Email SMTP/API</option>
                <option value="storage">Storage S3/R2</option>
                <option value="webhook_signing">Webhook Signing</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Provider Code</label>
              <Input
                value={providerCode}
                onChange={(e) => setProviderCode(e.target.value)}
                placeholder="groq / openai / docusign"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Label</label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Production Groq Key"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">API Key / Secret</label>
              <Input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="sk_..."
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Base URL (optional)</label>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.groq.com/openai/v1"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={submittingCred} className="w-full">
                {submittingCred ? "Encrypting..." : "Store Credential"}
              </Button>
            </div>
          </form>

          <DataTable
            columns={[
              { key: "label", header: "Label" },
              {
                key: "category",
                header: "Category",
                render: (c) => <Badge tone="neutral">{c.category}</Badge>,
              },
              {
                key: "provider_code",
                header: "Provider",
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "secret_hint",
                header: "Secret Hint",
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "status",
                header: "Status",
                render: (c) => (
                  <StatusPill
                    status={c.status}
                    tone={c.status === "active" ? "success" : c.status === "error" ? "danger" : "neutral"}
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                render: (c) => (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => handleTestCredential(c.id)}>
                      <RefreshCw className="mr-1 h-3 w-3" />
                      Test
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setSelectedCredentialId(c.id)}>
                      Logs
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleRevokeCredential(c.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={credentialsQuery.data || []}
            emptyTitle="No encrypted credentials stored yet"
          />

          {selectedCredentialId ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Credential Health & Verification Logs</h2>
                <Button size="sm" variant="ghost" onClick={() => setSelectedCredentialId(null)}>
                  Close
                </Button>
              </div>
              <DataTable
                columns={[
                  { key: "operation", header: "Operation", cellClassName: "font-mono-meta text-xs" },
                  { key: "status", header: "Result" },
                  { key: "latency_ms", header: "Latency (ms)", cellClassName: "font-mono-meta text-xs" },
                  { key: "created_at", header: "Timestamp", cellClassName: "font-mono-meta text-xs" },
                ]}
                rows={credLogsQuery.data || []}
                emptyTitle="No test logs recorded yet"
              />
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="webhooks" className="mt-4 space-y-5">
          {newSigningSecret ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              <div className="font-semibold text-amber-700 dark:text-amber-300">
                Copy HMAC Signing Secret Now (Shown Once)
              </div>
              <code className="mt-1 block font-mono-meta text-xs break-all">
                {newSigningSecret}
              </code>
            </div>
          ) : null}

          <form
            onSubmit={handleCreateWebhook}
            className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-4"
          >
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Target URL</label>
              <Input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://hooks.example.com/pactforge"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Subscribed Events</label>
              <Input
                value={webhookEvents}
                onChange={(e) => setWebhookEvents(e.target.value)}
                placeholder="contract.created,signature.completed"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Description</label>
              <Input
                value={webhookDesc}
                onChange={(e) => setWebhookDesc(e.target.value)}
                placeholder="ERP contract sync"
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                Register Webhook
              </Button>
            </div>
          </form>

          <DataTable
            columns={[
              { key: "url", header: "Endpoint URL", cellClassName: "font-mono-meta text-xs" },
              {
                key: "subscribed_events",
                header: "Events",
                render: (w) => (w.subscribed_events || []).join(", "),
              },
              {
                key: "is_active",
                header: "State",
                render: (w) => (
                  <StatusPill
                    status={w.is_active ? "active" : "paused"}
                    tone={w.is_active ? "success" : "neutral"}
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                render: (w) => (
                  <div className="flex items-center gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => handleToggleWebhook(w)}>
                      {w.is_active ? "Disable" : "Enable"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setSelectedWebhookId(w.id)}>
                      Deliveries
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleDeleteWebhook(w.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={webhooksQuery.data || []}
            emptyTitle="No outbound webhook endpoints registered"
          />

          {selectedWebhookId ? (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-sm font-semibold">Recent Webhook Deliveries</h2>
                <Button size="sm" variant="ghost" onClick={() => setSelectedWebhookId(null)}>
                  Close
                </Button>
              </div>
              <DataTable
                columns={[
                  { key: "event_type", header: "Event", cellClassName: "font-mono-meta text-xs" },
                  { key: "status", header: "Status" },
                  { key: "response_status", header: "HTTP" },
                  { key: "attempt_number", header: "Attempt" },
                ]}
                rows={webhookDeliveriesQuery.data || []}
                emptyTitle="No deliveries sent yet"
              />
            </div>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
