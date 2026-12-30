"use client";

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Col, Input, Modal, Row, Segmented } from "antd";
import { ExternalLink, Plus, X } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

const DEFAULT_BASE_URL = "https://demo.docusign.net/restapi";
const DEFAULT_CLIENT_ID = "744dc395-496a-4651-bb48-a1d12a53aec1";
const DEFAULT_ACCOUNT_ID = "08b54f23-23e2-4e95-b200-8c6d79e06f90";
const DEFAULT_USER_ID = "78a83492-24a7-4b7f-ac52-de097e10fa38";

export default function IntegrationsPage({ embedded = false } = {}) {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState("jwt");
  const [accountId, setAccountId] = useState(DEFAULT_ACCOUNT_ID);
  const [integrationKey, setIntegrationKey] = useState(DEFAULT_CLIENT_ID);
  const [userId, setUserId] = useState(DEFAULT_USER_ID);
  const [privateKey, setPrivateKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(DEFAULT_BASE_URL);
  const [accessToken, setAccessToken] = useState("");
  const [makeDefault, setMakeDefault] = useState(true);
  const [saving, setSaving] = useState(false);

  const consentUrl = integrationKey.trim()
    ? `https://account-d.docusign.com/oauth/auth?response_type=token&scope=${encodeURIComponent(
        "signature impersonation"
      )}&client_id=${encodeURIComponent(
        integrationKey.trim()
      )}&redirect_uri=${encodeURIComponent("http://localhost:3000/integrations")}`
    : "";

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    if (window.location.hash.includes("access_token=")) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const tok = params.get("access_token");
      if (tok) {
        const id = window.setTimeout(() => {
          setAuthMode("manual");
          setAccessToken(tok);
          setModalOpen(true);
          window.history.replaceState(
            null,
            "",
            window.location.pathname + window.location.search
          );
        }, 0);
        return () => window.clearTimeout(id);
      }
    }
    if (window.location.search.includes("code=")) {
      const id = window.setTimeout(() => {
        notify({
          title: "DocuSign consent granted — now paste your RSA Private Key and save",
          tone: "success",
        });
        setAuthMode("jwt");
        setModalOpen(true);
        window.history.replaceState(null, "", window.location.pathname);
      }, 0);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [notify]);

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
    setSaving(true);
    try {
      const normalizedBase = baseUrl.trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
      const finalBase = normalizedBase.endsWith("/restapi")
        ? normalizedBase
        : `${normalizedBase}/restapi`;

      if (authMode === "jwt") {
        if (
          !accountId.trim() ||
          !integrationKey.trim() ||
          !userId.trim() ||
          !privateKey.trim()
        ) {
          notify({
            title:
              "Enter API Account ID, Integration Key, API Username (User ID), and RSA Private Key",
            tone: "danger",
          });
          setSaving(false);
          return;
        }
        await apiRequest("/integrations/docusign/connect-jwt", {
          method: "POST",
          body: JSON.stringify({
            account_id: accountId.trim(),
            integration_key: integrationKey.trim(),
            user_id: userId.trim(),
            private_key: privateKey.trim(),
            base_url: finalBase,
            environment: "sandbox",
            is_default: makeDefault,
          }),
        });
        setPrivateKey("");
        notify({
          title: "DocuSign JWT Grant connected (auto-refresh enabled)",
          tone: "success",
        });
      } else {
        if (!accountId.trim() || !accessToken.trim()) {
          notify({
            title: "Enter your API Account ID and Access Token",
            tone: "danger",
          });
          setSaving(false);
          return;
        }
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
        notify({ title: "DocuSign Sandbox connected", tone: "success" });
      }

      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ["integrations-creds"] });
      queryClient.invalidateQueries({ queryKey: ["sig-providers"] });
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
    <div style={{ display: "flex", flexDirection: "column", gap: embedded ? 18 : 24 }}>
      {embedded ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
          }}
        >
          <span style={{ fontSize: 13, color: "var(--cl-text-muted)" }}>
            Encrypted DocuSign credentials and signing provider configuration.
          </span>
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={() => setModalOpen(true)}
          >
            Connect DocuSign Sandbox
          </Button>
        </div>
      ) : (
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
      )}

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
                  tone={
                    r.status === "connected" || r.status === "active"
                      ? "success"
                      : "neutral"
                  }
                />
              ),
            },
          ]}
          rows={credsQuery.data || []}
          loading={credsQuery.isLoading}
          emptyTitle="No external credentials configured"
          emptyDescription="Connect DocuSign Developer Sandbox with JWT Grant for automatic token refresh."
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
        width={600}
        closeIcon={<X size={16} />}
        onOk={handleConnectDocuSign}
        okText={authMode === "jwt" ? "Verify & Enable Auto-Refresh" : "Save Token"}
        confirmLoading={saving}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <Segmented
            block
            value={authMode}
            onChange={setAuthMode}
            options={[
              { value: "jwt", label: "JWT Grant (Auto-Refresh)" },
              { value: "manual", label: "Manual Token (8h)" },
            ]}
          />

          <Row gutter={[12, 12]}>
            <Col xs={24} md={12}>
              <FormField label="API Account ID" htmlFor="ds-account-id" required>
                <Input
                  id="ds-account-id"
                  className="font-mono-meta"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                />
              </FormField>
            </Col>
            <Col xs={24} md={12}>
              <FormField label="Account Base URI" htmlFor="ds-base-url">
                <Input
                  id="ds-base-url"
                  className="font-mono-meta"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </FormField>
            </Col>

            {authMode === "jwt" ? (
              <>
                <Col xs={24} md={12}>
                  <FormField
                    label="Integration Key (Client ID)"
                    htmlFor="ds-client-id"
                    required
                  >
                    <Input
                      id="ds-client-id"
                      className="font-mono-meta"
                      value={integrationKey}
                      onChange={(e) => setIntegrationKey(e.target.value)}
                    />
                  </FormField>
                </Col>
                <Col xs={24} md={12}>
                  <FormField
                    label="API Username (User ID)"
                    htmlFor="ds-user-id"
                    required
                  >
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
                    label="RSA Private Key (PEM)"
                    htmlFor="ds-private-key"
                    required
                    hint="From DocuSign Apps & Keys → Service Integration → Generate RSA. Encrypted with AES-256-GCM."
                  >
                    <Input.TextArea
                      id="ds-private-key"
                      className="font-mono-meta"
                      rows={5}
                      value={privateKey}
                      onChange={(e) => setPrivateKey(e.target.value)}
                      placeholder="-----BEGIN RSA PRIVATE KEY-----&#10;...&#10;-----END RSA PRIVATE KEY-----"
                    />
                  </FormField>
                </Col>
                <Col span={24}>
                  <Alert
                    type="info"
                    showIcon
                    title={
                      <span>
                        One-time consent required before saving:{" "}
                        {consentUrl ? (
                          <a
                            href={consentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                          >
                            Grant JWT Consent <ExternalLink size={12} />
                          </a>
                        ) : (
                          "Enter Integration Key first."
                        )}
                      </span>
                    }
                  />
                </Col>
              </>
            ) : (
              <Col span={24}>
                <FormField
                  label="OAuth Access Token"
                  htmlFor="ds-access-token"
                  required
                  hint="Legacy 8-hour token. Switch to JWT Grant for automatic refresh."
                >
                  <Input.Password
                    id="ds-access-token"
                    value={accessToken}
                    onChange={(e) => setAccessToken(e.target.value)}
                    placeholder="Paste your sandbox OAuth access token"
                  />
                </FormField>
              </Col>
            )}

            <Col span={24}>
              <Checkbox
                checked={makeDefault}
                onChange={(e) => setMakeDefault(e.target.checked)}
              >
                Set as default signature provider for this workspace
              </Checkbox>
            </Col>
          </Row>
        </div>
      </Modal>
    </div>
  );
}
