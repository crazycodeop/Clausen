"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Breadcrumb, Button, Card, Checkbox, Col, Input, Row } from "antd";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { OrganizationFormModal } from "@/components/organizations/OrganizationFormModal";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function CounterpartyDetailPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { activeOrganizationId } = useAuth();

  const [editOpen, setEditOpen] = useState(false);
  const [contact, setContact] = useState({
    full_name: "",
    email: "",
    phone: "",
    is_authorized_signatory: false,
  });
  const [saving, setSaving] = useState(false);

  const cpQuery = useQuery({
    queryKey: ["counterparty", activeOrganizationId, id],
    queryFn: () => apiRequest(`/counterparties/${id}`),
    enabled: Boolean(activeOrganizationId),
  });

  const contactsQuery = useQuery({
    queryKey: ["cp-contacts", activeOrganizationId, id],
    queryFn: () => apiRequest(`/counterparties/${id}/contacts`),
    enabled: Boolean(activeOrganizationId),
  });

  async function handleAddContact(e) {
    e.preventDefault();
    if (!contact.full_name.trim() || !contact.email.trim() || !contact.phone.trim()) {
      notify({ title: "Name, email, and mobile are required", tone: "danger" });
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/counterparties/${id}/contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: contact.full_name.trim(),
          email: contact.email.trim(),
          phone: contact.phone.trim(),
          is_authorized_signatory: contact.is_authorized_signatory,
        }),
      });
      setContact({ full_name: "", email: "", phone: "", is_authorized_signatory: false });
      queryClient.invalidateQueries({ queryKey: ["cp-contacts", activeOrganizationId, id] });
      notify({ title: "Contact added", tone: "success" });
    } catch (err) {
      notify({
        title: "Could not add contact",
        description: err.message,
        tone: "danger",
      });
    } finally {
      setSaving(false);
    }
  }

  const cp = cpQuery.data;
  const orgType = String(cp?.organization_type || "");
  const orgTypeLabel =
    orgType === "internal"
      ? "Internal Party"
      : orgType
        ? `${orgType.charAt(0).toUpperCase()}${orgType.slice(1)}`
        : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <PageHeader
        title={cp?.legal_name || "Organization"}
        subtitle={
          cp
            ? [orgTypeLabel, cp.industry, cp.country_code].filter(Boolean).join(" · ")
            : ""
        }
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link href="/counterparties">Organizations</Link> },
              { title: cp?.legal_name || "Organization" },
            ]}
          />
        }
        actions={
          cp ? (
            <Button icon={<Pencil size={14} />} onClick={() => setEditOpen(true)}>
              Edit Organization
            </Button>
          ) : null
        }
      />

      <Card title="Add Contact">
        <form onSubmit={handleAddContact}>
          <Row gutter={[12, 12]} align="bottom">
            <Col xs={24} md={6}>
              <FormField label="Name" htmlFor="c-name" required>
                <Input
                  id="c-name"
                  required
                  value={contact.full_name}
                  onChange={(e) => setContact((c) => ({ ...c, full_name: e.target.value }))}
                />
              </FormField>
            </Col>
            <Col xs={24} md={6}>
              <FormField label="Email" htmlFor="c-email" required>
                <Input
                  id="c-email"
                  type="email"
                  required
                  value={contact.email}
                  onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
                />
              </FormField>
            </Col>
            <Col xs={24} md={5}>
              <FormField label="Mobile" htmlFor="c-phone" required>
                <Input
                  id="c-phone"
                  required
                  value={contact.phone}
                  onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
                />
              </FormField>
            </Col>
            <Col xs={24} md={4}>
              <Checkbox
                checked={contact.is_authorized_signatory}
                onChange={(e) =>
                  setContact((c) => ({ ...c, is_authorized_signatory: e.target.checked }))
                }
                style={{ paddingBottom: 6 }}
              >
                Signatory
              </Checkbox>
            </Col>
            <Col xs={24} md={3}>
              <Button
                type="primary"
                htmlType="submit"
                block
                loading={saving}
                icon={<Plus size={14} />}
              >
                Add
              </Button>
            </Col>
          </Row>
        </form>
      </Card>

      <DataTable
        showFooterSummary
        columns={[
          { key: "full_name", header: "Name" },
          { key: "email", header: "Email", cellClassName: "font-mono-meta" },
          {
            key: "phone",
            header: "Mobile",
            cellClassName: "font-mono-meta",
            render: (r) => r.phone || "—",
          },
          {
            key: "is_authorized_signatory",
            header: "Role",
            render: (r) =>
              r.is_authorized_signatory ? (
                <StatusBadge tone="success">Authorized Signatory</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Contact</StatusBadge>
              ),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            width: 64,
            render: (r) => (
              <Button
                size="small"
                danger
                aria-label="Delete contact"
                icon={<Trash2 size={13} />}
                onClick={async () => {
                  await apiRequest(`/counterparties/${id}/contacts/${r.id}`, {
                    method: "DELETE",
                  });
                  queryClient.invalidateQueries({
                    queryKey: ["cp-contacts", activeOrganizationId, id],
                  });
                }}
              />
            ),
          },
        ]}
        rows={contactsQuery.data || []}
        loading={contactsQuery.isLoading}
        emptyTitle="No contacts added yet"
      />

      <OrganizationFormModal
        open={editOpen}
        organization={cp}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          queryClient.invalidateQueries({
            queryKey: ["counterparty", activeOrganizationId, id],
          });
          queryClient.invalidateQueries({ queryKey: ["counterparties"] });
        }}
      />
    </div>
  );
}
