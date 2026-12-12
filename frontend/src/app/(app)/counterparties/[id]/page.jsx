"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Trash2, UserCheck } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function CounterpartyDetailPage({ params }) {
  const { id } = use(params);
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [contactForm, setContactForm] = useState({
    full_name: "",
    email: "",
    designation: "",
    contact_type: "business",
    is_primary: false,
    is_authorized_signatory: false,
  });

  const cpQuery = useQuery({
    queryKey: ["counterparty", activeOrganizationId, id],
    queryFn: () => apiRequest(`/counterparties/${id}`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contactsQuery = useQuery({
    queryKey: ["counterparty-contacts", activeOrganizationId, id],
    queryFn: () => apiRequest(`/counterparties/${id}/contacts`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractsQuery = useQuery({
    queryKey: ["counterparty-contracts", activeOrganizationId, id],
    queryFn: () => apiRequest(`/counterparties/${id}/contracts`),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleAddContact(e) {
    e.preventDefault();
    try {
      await apiRequest(`/counterparties/${id}/contacts`, {
        method: "POST",
        body: JSON.stringify({
          ...contactForm,
          email: contactForm.email || null,
          designation: contactForm.designation || null,
        }),
      });
      setContactForm({
        full_name: "",
        email: "",
        designation: "",
        contact_type: "business",
        is_primary: false,
        is_authorized_signatory: false,
      });
      queryClient.invalidateQueries({ queryKey: ["counterparty-contacts", activeOrganizationId, id] });
      notify({ title: "Contact added", tone: "success" });
    } catch (err) {
      notify({ title: "Failed to add contact", description: err.message, tone: "danger" });
    }
  }

  const cp = cpQuery.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/counterparties"
          className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Counterparties
        </Link>
      </div>

      {cp ? (
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl font-semibold text-[var(--text-primary)]">
                {cp.legal_name}
              </h1>
              <Badge tone="neutral">{cp.organization_type}</Badge>
              <StatusPill status={cp.status} tone={cp.status === "active" ? "success" : "neutral"} />
            </div>
            <div className="mt-2 flex flex-wrap gap-4 font-mono-meta text-xs text-[var(--text-secondary)]">
              <span>GSTIN: {cp.gstin || "—"}</span>
              <span>PAN: {cp.pan || "—"}</span>
              <span>Country: {cp.country_code || "—"}</span>
            </div>
          </div>
        </div>
      ) : null}

      <Tabs defaultValue="contacts">
        <TabsList>
          <TabsTrigger value="contacts">Contacts & Signatories</TabsTrigger>
          <TabsTrigger value="contracts">Linked Contracts</TabsTrigger>
        </TabsList>

        <TabsContent value="contacts" className="mt-4 space-y-5">
          <form
            onSubmit={handleAddContact}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">Add Point of Contact / Signatory</h2>
            <div className="grid gap-2 sm:grid-cols-4">
              <Input
                required
                placeholder="Full name"
                value={contactForm.full_name}
                onChange={(e) => setContactForm((f) => ({ ...f, full_name: e.target.value }))}
              />
              <Input
                type="email"
                placeholder="Email"
                value={contactForm.email}
                onChange={(e) => setContactForm((f) => ({ ...f, email: e.target.value }))}
              />
              <Input
                placeholder="Designation"
                value={contactForm.designation}
                onChange={(e) => setContactForm((f) => ({ ...f, designation: e.target.value }))}
              />
              <select
                value={contactForm.contact_type}
                onChange={(e) => setContactForm((f) => ({ ...f, contact_type: e.target.value }))}
                className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
              >
                <option value="business">Business</option>
                <option value="legal">Legal</option>
                <option value="billing">Billing</option>
                <option value="signatory">Signatory</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-4 text-xs text-[var(--text-secondary)]">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contactForm.is_primary}
                    onChange={(e) => setContactForm((f) => ({ ...f, is_primary: e.target.checked }))}
                  />
                  Primary POC
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contactForm.is_authorized_signatory}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, is_authorized_signatory: e.target.checked }))
                    }
                  />
                  Authorized Signatory
                </label>
              </div>
              <Button type="submit" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Add Contact
              </Button>
            </div>
          </form>

          <DataTable
            columns={[
              {
                key: "full_name",
                header: "Name",
                render: (row) => (
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{row.full_name}</span>
                    {row.is_primary ? <Badge tone="info">Primary</Badge> : null}
                    {row.is_authorized_signatory ? (
                      <Badge tone="success">
                        <UserCheck className="mr-1 h-3 w-3" />
                        Signatory
                      </Badge>
                    ) : null}
                  </div>
                ),
              },
              { key: "email", header: "Email" },
              { key: "designation", header: "Designation" },
              { key: "contact_type", header: "Type" },
              {
                key: "actions",
                header: "",
                render: (row) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      await apiRequest(`/counterparties/${id}/contacts/${row.id}`, {
                        method: "DELETE",
                      });
                      queryClient.invalidateQueries({
                        queryKey: ["counterparty-contacts", activeOrganizationId, id],
                      });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--status-danger)]" />
                  </Button>
                ),
              },
            ]}
            rows={contactsQuery.data || []}
            emptyTitle="No contacts added yet"
          />
        </TabsContent>

        <TabsContent value="contracts" className="mt-4">
          <DataTable
            columns={[
              {
                key: "contract_number",
                header: "Number",
                cellClassName: "font-mono-meta text-xs",
                render: (r) => (
                  <Link href={`/contracts/${r.id}`} className="text-[var(--accent-primary)] hover:underline">
                    {r.contract_number}
                  </Link>
                ),
              },
              { key: "title", header: "Title" },
              { key: "party_role", header: "Role" },
              {
                key: "contract_value",
                header: "Value",
                cellClassName: "font-mono-meta text-xs tabular-nums",
                render: (r) => (r.contract_value ? `${r.currency} ${r.contract_value.toLocaleString()}` : "—"),
              },
            ]}
            rows={contractsQuery.data || []}
            emptyTitle="No contracts linked to this counterparty"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
