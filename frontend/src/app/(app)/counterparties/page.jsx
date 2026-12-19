"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Plus, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

function CounterpartiesPageInner() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [orgType, setOrgType] = useState("");
  const newParam = searchParams.get("new");
  const [prevNewParam, setPrevNewParam] = useState(newParam);
  const [modalOpen, setModalOpen] = useState(() => newParam === "1");
  const [duplicates, setDuplicates] = useState([]);
  const [form, setForm] = useState({
    legal_name: "",
    organization_type: "vendor",
    gstin: "",
    pan: "",
    country_code: "IN",
    industry: "",
    parent_counterparty_id: "",
  });

  if (newParam !== prevNewParam) {
    setPrevNewParam(newParam);
    if (newParam === "1") {
      setModalOpen(true);
    }
  }

  const listQuery = useQuery({
    queryKey: ["counterparties", activeOrganizationId, query, orgType],
    queryFn: () => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (orgType) params.set("organization_type", orgType);
      return apiRequest(`/counterparties?${params.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function submitCounterparty(ignoreDuplicates = false) {
    try {
      await apiRequest("/counterparties", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          gstin: form.gstin || null,
          pan: form.pan || null,
          country_code: form.country_code || null,
          parent_counterparty_id: form.parent_counterparty_id || null,
          ignore_duplicate_warning: ignoreDuplicates,
        }),
      });
      setModalOpen(false);
      setDuplicates([]);
      setForm({
        legal_name: "",
        organization_type: "vendor",
        gstin: "",
        pan: "",
        country_code: "IN",
        industry: "",
        parent_counterparty_id: "",
      });
      queryClient.invalidateQueries({ queryKey: ["counterparties"] });
      notify({ title: "Counterparty created", tone: "success" });
    } catch (err) {
      if (err.code === "DUPLICATE_COUNTERPARTY_DETECTED") {
        setDuplicates(err.details || []);
      } else {
        notify({ title: "Failed to create counterparty", description: err.message, tone: "danger" });
      }
    }
  }

  return (
    <div className="w-full space-y-5">
      <PageHeader
        eyebrow="Entity Directory"
        title="Counterparties CRM"
        description="Manage vendors, customers, partners, tax identifiers, hierarchies, and authorized signatories."
        actions={
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="size-3.5" />
            New Counterparty
          </Button>
        }
      />

      <DataTable
        columnToggle
        paginated
        pageSize={15}
        toolbarLeft={
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-60 max-w-md flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search legal name, GSTIN, PAN..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <NativeSelect
              size="sm"
              value={orgType}
              onChange={(e) => setOrgType(e.target.value)}
              aria-label="Filter by counterparty type"
              className="w-40"
            >
              <NativeSelectOption value="">All types</NativeSelectOption>
              <NativeSelectOption value="vendor">Vendor</NativeSelectOption>
              <NativeSelectOption value="customer">Customer</NativeSelectOption>
              <NativeSelectOption value="partner">Partner</NativeSelectOption>
              <NativeSelectOption value="landlord">Landlord</NativeSelectOption>
            </NativeSelect>
          </div>
        }
        columns={[
          {
            key: "legal_name",
            header: "Legal Name",
            sortable: true,
            render: (row) => (
              <Link
                href={`/counterparties/${row.id}`}
                className="flex items-center gap-2 font-medium text-foreground hover:text-primary hover:underline"
              >
                <Building2 className="size-3.5 text-primary/70" />
                <span>{row.legal_name}</span>
              </Link>
            ),
          },
          {
            key: "organization_type",
            header: "Type",
            sortable: true,
            render: (row) => <StatusBadge tone="neutral">{row.organization_type}</StatusBadge>,
          },
          {
            key: "gstin",
            header: "GSTIN / Tax ID",
            cellClassName: "font-mono-meta text-xs text-muted-foreground",
            render: (row) => row.gstin || row.pan || row.tax_id_other || "—",
          },
          {
            key: "contacts_count",
            header: "Contacts",
            sortable: true,
            cellClassName: "font-mono-meta text-xs",
          },
          {
            key: "status",
            header: "Status",
            sortable: true,
            render: (row) => (
              <StatusPill
                status={row.status}
                tone={row.status === "active" ? "success" : "neutral"}
              />
            ),
          },
        ]}
        rows={listQuery.data?.items || []}
        loading={listQuery.isLoading}
        emptyTitle="No counterparties yet"
        emptyDescription="Add your first vendor, customer, or partner organization."
        emptyAction={
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="size-3.5" />
            New Counterparty
          </Button>
        }
      />

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Counterparty Organization</DialogTitle>
            <DialogDescription>
              Duplicate checks run automatically against legal names and tax identifiers.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitCounterparty(false);
            }}
            className="space-y-4"
          >
            <FormField label="Legal Name" htmlFor="cp-legal-name" required>
              <Input
                id="cp-legal-name"
                required
                className="h-9"
                value={form.legal_name}
                onChange={(e) => setForm((f) => ({ ...f, legal_name: e.target.value }))}
                placeholder="Acme Cloud Services Pvt Ltd"
              />
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="Type" htmlFor="cp-type">
                <NativeSelect
                  id="cp-type"
                  className="w-full"
                  value={form.organization_type}
                  onChange={(e) => setForm((f) => ({ ...f, organization_type: e.target.value }))}
                >
                  <NativeSelectOption value="vendor">Vendor</NativeSelectOption>
                  <NativeSelectOption value="customer">Customer</NativeSelectOption>
                  <NativeSelectOption value="partner">Partner</NativeSelectOption>
                  <NativeSelectOption value="landlord">Landlord</NativeSelectOption>
                </NativeSelect>
              </FormField>
              <FormField label="Country (ISO)" htmlFor="cp-country">
                <Input
                  id="cp-country"
                  maxLength={2}
                  value={form.country_code}
                  onChange={(e) => setForm((f) => ({ ...f, country_code: e.target.value.toUpperCase() }))}
                  className="h-9 font-mono-meta"
                />
              </FormField>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField label="GSTIN" htmlFor="cp-gstin">
                <Input
                  id="cp-gstin"
                  value={form.gstin}
                  onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))}
                  placeholder="27AABCU9603R1ZM"
                  className="h-9 font-mono-meta"
                />
              </FormField>
              <FormField label="PAN" htmlFor="cp-pan">
                <Input
                  id="cp-pan"
                  value={form.pan}
                  onChange={(e) => setForm((f) => ({ ...f, pan: e.target.value }))}
                  placeholder="AABCU9603R"
                  className="h-9 font-mono-meta"
                />
              </FormField>
            </div>

            {duplicates.length > 0 ? (
              <Alert className="border-warning/40 bg-warning-subtle text-foreground">
                <AlertTriangle className="size-4 text-warning" />
                <AlertTitle className="text-xs font-semibold">
                  Possible duplicate counterparties detected
                </AlertTitle>
                <AlertDescription className="space-y-2 text-xs">
                  <ul className="space-y-1">
                    {duplicates.map((d) => (
                      <li key={d.id}>
                        {d.legal_name} ({d.match_reason}, score {d.similarity_score})
                      </li>
                    ))}
                  </ul>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => submitCounterparty(true)}
                  >
                    Create Anyway
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Counterparty</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function CounterpartiesPage() {
  return (
    <Suspense fallback={null}>
      <CounterpartiesPageInner />
    </Suspense>
  );
}
