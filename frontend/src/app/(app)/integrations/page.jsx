"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Checkbox, Col, Input, Modal, Row } from "antd";
import { Plus, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const DEFAULT_BASE_URL = "https://demo.docusign.net/restapi";

export default function IntegrationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [accountId, setAccountId] = useState("08b54f23-23e2-4e95-b200-8c6d79e06f90");
  const [userId, setUserId] = useState("78a83492-24a7-4b7f-ac52-de097e10fa38");
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [accessToken, setAccessToken] = useState("");
  const [makeDefault, setMakeDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash.includes("access_token=")) {
      return undefined;
    }
    const params = new URLSearchParams(window.location.hash.slice(1));
    const tok = params.get("access_token");
    if (!tok) return undefined;
    const id = window.setTimeout(() => {
      setAccessToken(tok);
      setModalOpen(true);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const credsQuery = useQuery({
    queryKey: ["integrations-creds", activeOrganizationId],
    queryFn: () => apiRequest("/integrations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const providersQuery = useQuery({
    queryKey: ["sig-providers", activeOrganizationId],
    queryFn: () => apiRequest("/signatures/providers"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleConnectDocuSign() {
    if (!accountId.trim() || !accessToken.trim()) {
      notify({
        title: "Enter your API Account ID and Access Token",
        tone: "danger",
      });
      return;
    }
    setSaving(true);
    try {
      const normalizedBase = baseUrl.trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
      const finalBase = normalizedBase.endsWith("/restapi")
        ? normalizedBase
        : `${normalizedBase}/restapi`;

      const cred = await apiRequest("/integrations", {
        method: "POST",
        body: JSON.stringify({
          category: "signature",
          provider_code: "docusign",
          label: "DocuSign Developer Sandbox",
          secret_payload: {
            account_id: accountId.trim(),
            access_token: accessToken.trim(),
            base_url: finalBase,
          },
          config_metadata: {
            user_id: userId.trim() || null,
            account_id: accountId.trim(),
            base_url: finalBase,
            environment: "sandbox",
          },
        }),
      });

      await apiRequest("/signatures/providers", {
        method: "POST",
        body: JSON.stringify({
          provider_code: "docusign",
          display_name: "DocuSign Developer Sandbox",
          environment: "sandbox",
          credential_id: cred.id,
          settings: {
            base_url: finalBase,
            account_id: accountId.trim(),
          },
          is_default: makeDefault,
        }),
      });

      setAccessToken("");
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["integrations-creds"] });
      queryClient.invalidateQueries({ queryKey: ["sig-providers"] });
      notify({ title: "DocuSign Sandbox connected", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not connect DocuSign",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <PageHeader
        title="Integrations"
        subtitle="Encrypted credentials for external signing, email, and AI providers."
        actions={
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={() => setModalOpen(true)}
          >
            Connect DocuSign Sandbox
          </Button>
        }
      />

      <div>
        <h2 style={{ fontSize: 13.5, fontWeight: 600, margin: "0 0 10px" }}>
          Credentials
        </h2>
        <DataTable
          columns={[
            {
              key: "label",
              header: "Credential",
              render: (r) => (
                <div>
                  <div style={{ fontWeight: 500, color: "var(--cl-text)" }}>
                    {r.label || r.display_name}
                  </div>
                  {r.secret_hint ? (
                    <div className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                      {r.secret_hint}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: "provider_code",
              header: "Provider",
              cellClassName: "font-mono-meta",
            },
            {
              key: "category",
              header: "Category",
              render: (r) => (
                <StatusBadge tone="neutral">{r.category || "integration"}</StatusBadge>
              ),
            },
            {
              key: "status",
              header: "Status",
              render: (r) => (
                <StatusPill
                  status={r.status}
                  tone={r.status === "active" ? "success" : "neutral"}
                />
              ),
            },
          ]}
          rows={credsQuery.data || []}
          loading={credsQuery.isLoading}
          emptyTitle="No external credentials configured"
          emptyDescription="Connect DocuSign Developer Sandbox to send real test envelopes."
        />
      </div>

      <div>
        <h2 style={{ fontSize: 13.5, fontWeight: 600, margin: "0 0 10px" }}>
          Signature Providers
        </h2>
        <DataTable
          columns={[
            { key: "display_name", header: "Provider" },
            {
              key: "provider_code",
              header: "Code",
              cellClassName: "font-mono-meta",
            },
            {
              key: "environment",
              header: "Environment",
              render: (p) => <StatusBadge tone="neutral">{p.environment}</StatusBadge>,
            },
            {
              key: "is_default",
              header: "Default",
              render: (p) =>
                p.is_default ? <StatusBadge tone="success">Default</StatusBadge> : "—",
            },
          ]}
          rows={providersQuery.data || []}
          loading={providersQuery.isLoading}
          emptyTitle="Built-in sandbox signer is active by default"
        />
      </div>

      <Modal
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        title="Connect DocuSign Developer Sandbox"
        closeIcon={<X size={16} />}
        onOk={handleConnectDocuSign}
        okText="Save Encrypted Credentials"
        confirmLoading={saving}
      >
        <Row gutter={[12, 14]} style={{ paddingTop: 4 }}>
          <Col span={24}>
            <FormField label="API Account ID" htmlFor="ds-account-id" required>
              <Input
                id="ds-account-id"
                className="font-mono-meta"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField label="User ID (optional metadata)" htmlFor="ds-user-id">
              <Input
                id="ds-user-id"
                className="font-mono-meta"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField
              label="Account Base URI"
              htmlFor="ds-base-url"
              hint="Uses /restapi automatically if omitted."
            >
              <Input
                id="ds-base-url"
                className="font-mono-meta"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </FormField>
          </Col>
          <Col span={24}>
            <FormField
              label="OAuth Access Token"
              htmlFor="ds-access-token"
              required
              hint="Stored encrypted with AES-256-GCM. Sandbox test tokens from the OAuth Token Generator expire after 8 hours."
            >
              <Input.Password
                id="ds-access-token"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="Paste your sandbox OAuth access token"
              />
            </FormField>
          </Col>
          <Col span={24}>
            <Checkbox
              checked={makeDefault}
              onChange={(e) => setMakeDefault(e.target.checked)}
            >
              Set as default signature provider for this workspace
            </Checkbox>
          </Col>
        </Row>
      </Modal>
    </div>
  );
}
