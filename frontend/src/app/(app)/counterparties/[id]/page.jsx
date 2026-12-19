"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, UserCheck } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
      queryClient.invalidateQueries({
        queryKey: ["counterparty-contacts", activeOrganizationId, id],
      });
      notify({ title: "Contact added", tone: "success" });
    } catch (err) {
      notify({ title: "Failed to add contact", description: err.message, tone: "danger" });
    }
  }

  const cp = cpQuery.data;

  return (
    <div className="w-full space-y-6">
      <Breadcrumb>
        <BreadcrumbList className="text-xs">
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/counterparties">Counterparties</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          {cp ? (
            <>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{cp.legal_name}</BreadcrumbPage>
              </BreadcrumbItem>
            </>
          ) : null}
        </BreadcrumbList>
      </Breadcrumb>

      {cp ? (
        <Card className="py-5 shadow-[var(--shadow-sm)]">
          <CardContent className="px-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
                {cp.legal_name}
              </h1>
              <StatusBadge tone="neutral">{cp.organization_type}</StatusBadge>
              <StatusPill
                status={cp.status}
                tone={cp.status === "active" ? "success" : "neutral"}
              />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-5 font-mono-meta text-xs text-muted-foreground">
              <span>GSTIN: {cp.gstin || "—"}</span>
              <span>PAN: {cp.pan || "—"}</span>
              <span>Country: {cp.country_code || "—"}</span>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Tabs defaultValue="contacts">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="contacts">Contacts & Signatories</TabsTrigger>
            <TabsTrigger value="contracts">Linked Contracts</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="contacts" className="mt-4 space-y-5">
          <Card className="gap-4 py-5 shadow-[var(--shadow-sm)]">
            <CardHeader className="px-5 pb-0">
              <CardTitle className="text-sm font-semibold">
                Add Point of Contact / Signatory
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <form onSubmit={handleAddContact} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Input
                    required
                    placeholder="Full name"
                    value={contactForm.full_name}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, full_name: e.target.value }))
                    }
                  />
                  <Input
                    type="email"
                    placeholder="Email"
                    value={contactForm.email}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, email: e.target.value }))
                    }
                  />
                  <Input
                    placeholder="Designation"
                    value={contactForm.designation}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, designation: e.target.value }))
                    }
                  />
                  <NativeSelect
                    className="w-full"
                    value={contactForm.contact_type}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, contact_type: e.target.value }))
                    }
                  >
                    <NativeSelectOption value="business">Business</NativeSelectOption>
                    <NativeSelectOption value="legal">Legal</NativeSelectOption>
                    <NativeSelectOption value="billing">Billing</NativeSelectOption>
                    <NativeSelectOption value="signatory">Signatory</NativeSelectOption>
                  </NativeSelect>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-5 text-xs text-muted-foreground">
                    <label className="flex cursor-pointer items-center gap-2">
                      <Checkbox
                        checked={contactForm.is_primary}
                        onCheckedChange={(checked) =>
                          setContactForm((f) => ({ ...f, is_primary: Boolean(checked) }))
                        }
                      />
                      Primary POC
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <Checkbox
                        checked={contactForm.is_authorized_signatory}
                        onCheckedChange={(checked) =>
                          setContactForm((f) => ({
                            ...f,
                            is_authorized_signatory: Boolean(checked),
                          }))
                        }
                      />
                      Authorized Signatory
                    </label>
                  </div>
                  <Button type="submit" size="sm">
                    <Plus className="size-3.5" />
                    Add Contact
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <DataTable
            columns={[
              {
                key: "full_name",
                header: "Name",
                render: (row) => (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{row.full_name}</span>
                    {row.is_primary ? (
                      <StatusBadge tone="accent">Primary</StatusBadge>
                    ) : null}
                    {row.is_authorized_signatory ? (
                      <StatusBadge tone="success">
                        <UserCheck className="size-3" />
                        Signatory
                      </StatusBadge>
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
                align: "right",
                render: (row) => (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Remove contact"
                    onClick={async () => {
                      await apiRequest(`/counterparties/${id}/contacts/${row.id}`, {
                        method: "DELETE",
                      });
                      queryClient.invalidateQueries({
                        queryKey: ["counterparty-contacts", activeOrganizationId, id],
                      });
                    }}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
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
                  <Link
                    href={`/contracts/${r.id}`}
                    className="font-medium text-primary hover:underline"
                  >
                    {r.contract_number}
                  </Link>
                ),
              },
              { key: "title", header: "Title" },
              { key: "party_role", header: "Role" },
              {
                key: "contract_value",
                header: "Value",
                align: "right",
                cellClassName: "font-mono-meta text-xs tabular-nums",
                render: (r) =>
                  r.contract_value
                    ? `${r.currency} ${r.contract_value.toLocaleString()}`
                    : "—",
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
