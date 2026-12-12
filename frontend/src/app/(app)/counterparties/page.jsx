"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Plus, Search } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function CounterpartiesPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [orgType, setOrgType] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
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
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Counterparties CRM
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage vendors, customers, partners, tax identifiers, hierarchies, and authorized signatories.
          </p>
        </div>

        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Counterparty
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-60">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search legal name, GSTIN, PAN..."
            className="pl-9"
          />
        </div>
        <select
          value={orgType}
          onChange={(e) => setOrgType(e.target.value)}
          className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm"
        >
          <option value="">All types</option>
          <option value="vendor">Vendor</option>
          <option value="customer">Customer</option>
          <option value="partner">Partner</option>
          <option value="landlord">Landlord</option>
        </select>
      </div>

      <DataTable
        columns={[
          {
            key: "legal_name",
            header: "Legal Name",
            render: (row) => (
              <Link
                href={`/counterparties/${row.id}`}
                className="flex items-center gap-2 font-medium text-[var(--text-primary)] hover:text-[var(--accent-primary)]"
              >
                <Building2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>{row.legal_name}</span>
              </Link>
            ),
          },
          {
            key: "organization_type",
            header: "Type",
            render: (row) => <Badge tone="neutral">{row.organization_type}</Badge>,
          },
          {
            key: "gstin",
            header: "GSTIN / Tax ID",
            cellClassName: "font-mono-meta text-xs text-[var(--text-secondary)]",
            render: (row) => row.gstin || row.pan || row.tax_id_other || "—",
          },
          {
            key: "contacts_count",
            header: "Contacts",
            cellClassName: "font-mono-meta text-xs",
          },
          {
            key: "status",
            header: "Status",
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
      />

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Counterparty Organization</DialogTitle>
            <DialogDescription>
              Duplicate checks run automatically against legal names and GSTIN/PAN.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitCounterparty(false);
            }}
            className="mt-4 space-y-3"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Legal Name
              </label>
              <Input
                required
                value={form.legal_name}
                onChange={(e) => setForm((f) => ({ ...f, legal_name: e.target.value }))}
                placeholder="Acme Cloud Services Pvt Ltd"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Type
                </label>
                <select
                  value={form.organization_type}
                  onChange={(e) => setForm((f) => ({ ...f, organization_type: e.target.value }))}
                  className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
                >
                  <option value="vendor">Vendor</option>
                  <option value="customer">Customer</option>
                  <option value="partner">Partner</option>
                  <option value="landlord">Landlord</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Country (ISO)
                </label>
                <Input
                  maxLength={2}
                  value={form.country_code}
                  onChange={(e) => setForm((f) => ({ ...f, country_code: e.target.value.toUpperCase() }))}
                  className="font-mono-meta"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  GSTIN
                </label>
                <Input
                  value={form.gstin}
                  onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))}
                  placeholder="27AABCU9603R1ZM"
                  className="font-mono-meta"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  PAN
                </label>
                <Input
                  value={form.pan}
                  onChange={(e) => setForm((f) => ({ ...f, pan: e.target.value }))}
                  placeholder="AABCU9603R"
                  className="font-mono-meta"
                />
              </div>
            </div>

            {duplicates.length > 0 ? (
              <div className="rounded-md border border-[var(--status-warning)] bg-[var(--status-warning-bg)] p-3 text-xs space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                  <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" />
                  Possible duplicate counterparties detected
                </div>
                <ul className="space-y-1 text-[var(--text-secondary)]">
                  {duplicates.map((d) => (
                    <li key={d.id}>
                      {d.legal_name} ({d.match_reason}, score {d.similarity_score})
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => submitCounterparty(true)}
                >
                  Create Anyway
                </Button>
              </div>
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
