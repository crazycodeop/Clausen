"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, KeyRound, RefreshCw, ShieldCheck, Trash2, Webhook } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Integrations & Events"
        title="Credential Vault & Webhooks"
        description="Configure organization-owned AI, signature, and storage credentials alongside outbound event webhooks."
        actions={
          <StatusBadge tone="success" className="h-6 px-2.5">
            <ShieldCheck className="size-3.5" />
            Secrets are encrypted and masked after creation
          </StatusBadge>
        }
      />

      <Tabs defaultValue="credentials">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="credentials">
              <KeyRound className="size-3.5" />
              Encrypted Credentials
            </TabsTrigger>
            <TabsTrigger value="webhooks">
              <Webhook className="size-3.5" />
              Outbound Webhooks
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="credentials" className="mt-4 space-y-5">
          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form
                onSubmit={handleCreateCredential}
                className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-[1fr_0.9fr_1.35fr_1fr_1.15fr_auto]"
              >
                <FormField label="Category" htmlFor="cred-category">
                  <NativeSelect
                    id="cred-category"
                    className="w-full"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                  >
                    <NativeSelectOption value="ai">AI Provider</NativeSelectOption>
                    <NativeSelectOption value="signature">Signature</NativeSelectOption>
                    <NativeSelectOption value="email">Email Delivery</NativeSelectOption>
                    <NativeSelectOption value="storage">Cloud Storage</NativeSelectOption>
                    <NativeSelectOption value="webhook_signing">
                      Webhook Signing
                    </NativeSelectOption>
                  </NativeSelect>
                </FormField>
                <FormField label="Provider Code" htmlFor="cred-provider" required>
                  <Input
                    id="cred-provider"
                    value={providerCode}
                    onChange={(e) => setProviderCode(e.target.value)}
                    placeholder="groq / openai / docusign"
                    required
                  />
                </FormField>
                <FormField label="Label" htmlFor="cred-label" required>
                  <Input
                    id="cred-label"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Production Provider Key"
                    required
                  />
                </FormField>
                <FormField label="Key / Secret" htmlFor="cred-key" required>
                  <Input
                    id="cred-key"
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="••••••••"
                    required
                  />
                </FormField>
                <FormField label="Endpoint URL" htmlFor="cred-url">
                  <Input
                    id="cred-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </FormField>
                <div className="flex items-end">
                  <Button type="submit" loading={submittingCred} className="w-full">
                    Store Credential
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <DataTable
            columns={[
              { key: "label", header: "Label" },
              {
                key: "category",
                header: "Category",
                render: (c) => <StatusBadge tone="neutral">{c.category}</StatusBadge>,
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
                    tone={
                      c.status === "active"
                        ? "success"
                        : c.status === "error"
                          ? "danger"
                          : "neutral"
                    }
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                align: "right",
                render: (c) => (
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => handleTestCredential(c.id)}
                    >
                      <RefreshCw className="size-3" />
                      Test
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setSelectedCredentialId(c.id)}
                    >
                      Logs
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Revoke credential"
                      onClick={() => handleRevokeCredential(c.id)}
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={credentialsQuery.data || []}
            emptyTitle="No encrypted credentials stored yet"
          />

          {selectedCredentialId ? (
            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="flex flex-row items-center justify-between px-5 pb-0">
                <CardTitle className="text-sm font-semibold">
                  Credential Health & Verification Logs
                </CardTitle>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedCredentialId(null)}
                >
                  Close
                </Button>
              </CardHeader>
              <CardContent className="px-5">
                <DataTable
                  columns={[
                    {
                      key: "operation",
                      header: "Operation",
                      cellClassName: "font-mono-meta text-xs",
                    },
                    { key: "status", header: "Result" },
                    {
                      key: "latency_ms",
                      header: "Latency (ms)",
                      cellClassName: "font-mono-meta text-xs",
                    },
                    {
                      key: "created_at",
                      header: "Timestamp",
                      cellClassName: "font-mono-meta text-xs",
                    },
                  ]}
                  rows={credLogsQuery.data || []}
                  emptyTitle="No test logs recorded yet"
                />
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        <TabsContent value="webhooks" className="mt-4 space-y-5">
          {newSigningSecret ? (
            <Alert className="border-warning/40 bg-warning-subtle text-foreground">
              <AlertTriangle className="size-4 text-warning" />
              <AlertTitle className="text-xs font-semibold">
                Copy Webhook Signing Secret Now (Shown Once)
              </AlertTitle>
              <AlertDescription className="mt-1 font-mono-meta text-xs break-all">
                {newSigningSecret}
              </AlertDescription>
            </Alert>
          ) : null}

          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form
                onSubmit={handleCreateWebhook}
                className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
              >
                <FormField label="Target URL" htmlFor="wh-url" required>
                  <Input
                    id="wh-url"
                    type="url"
                    value={webhookUrl}
                    onChange={(e) => setWebhookUrl(e.target.value)}
                    placeholder="https://hooks.example.com/clausen-events"
                    required
                  />
                </FormField>
                <FormField label="Subscribed Events" htmlFor="wh-events">
                  <Input
                    id="wh-events"
                    value={webhookEvents}
                    onChange={(e) => setWebhookEvents(e.target.value)}
                    placeholder="contract.created,signature.completed"
                  />
                </FormField>
                <FormField label="Description" htmlFor="wh-desc">
                  <Input
                    id="wh-desc"
                    value={webhookDesc}
                    onChange={(e) => setWebhookDesc(e.target.value)}
                    placeholder="ERP contract sync"
                  />
                </FormField>
                <div className="flex items-end">
                  <Button type="submit" className="w-full">
                    Register Webhook
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <DataTable
            columns={[
              {
                key: "url",
                header: "Endpoint URL",
                cellClassName: "font-mono-meta text-xs",
              },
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
                align: "right",
                render: (w) => (
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => handleToggleWebhook(w)}
                    >
                      {w.is_active ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => setSelectedWebhookId(w.id)}
                    >
                      Deliveries
                    </Button>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Delete webhook"
                      onClick={() => handleDeleteWebhook(w.id)}
                    >
                      <Trash2 className="size-3.5 text-destructive" />
                    </Button>
                  </div>
                ),
              },
            ]}
            rows={webhooksQuery.data || []}
            emptyTitle="No outbound webhook endpoints registered"
          />

          {selectedWebhookId ? (
            <Card className="gap-3 py-5 shadow-[var(--shadow-sm)]">
              <CardHeader className="flex flex-row items-center justify-between px-5 pb-0">
                <CardTitle className="text-sm font-semibold">
                  Recent Webhook Deliveries
                </CardTitle>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setSelectedWebhookId(null)}
                >
                  Close
                </Button>
              </CardHeader>
              <CardContent className="px-5">
                <DataTable
                  columns={[
                    {
                      key: "event_type",
                      header: "Event",
                      cellClassName: "font-mono-meta text-xs",
                    },
                    { key: "status", header: "Status" },
                    { key: "response_status", header: "HTTP" },
                    { key: "attempt_number", header: "Attempt" },
                  ]}
                  rows={webhookDeliveriesQuery.data || []}
                  emptyTitle="No deliveries sent yet"
                />
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>
      </Tabs>
    </div>
  );
}
