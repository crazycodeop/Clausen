"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ContractsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    category_id: "",
    counterparty_id: "",
    contract_value: "",
    currency: "USD",
    effective_date: "",
    expiry_date: "",
    tags: "",
  });

  const statusesQuery = useQuery({
    queryKey: ["contract-statuses", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/statuses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const categoriesQuery = useQuery({
    queryKey: ["contract-categories", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/categories"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const counterpartiesQuery = useQuery({
    queryKey: ["counterparties-options", activeOrganizationId],
    queryFn: () => apiRequest("/counterparties?page_size=100"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const contractsQuery = useQuery({
    queryKey: ["contracts", activeOrganizationId, query, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      if (statusFilter) params.set("status_id", statusFilter);
      return apiRequest(`/contracts?${params.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rows = useMemo(
    () => contractsQuery.data?.items || [],
    [contractsQuery.data]
  );

  useEffect(() => {
    function onKeyDown(e) {
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === "j" && rows.length > 0) {
        setSelectedIndex((i) => Math.min(rows.length - 1, i + 1));
      } else if (e.key === "k" && rows.length > 0) {
        setSelectedIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && rows[selectedIndex]) {
        router.push(`/contracts/${rows[selectedIndex].id}`);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rows, selectedIndex, router]);

  async function handleCreate(e) {
    e.preventDefault();
    try {
      const created = await apiRequest("/contracts", {
        method: "POST",
        body: JSON.stringify({
          title: form.title,
          category_id: form.category_id || null,
          contract_value: form.contract_value ? Number(form.contract_value) : null,
          currency: form.currency,
          effective_date: form.effective_date || null,
          expiry_date: form.expiry_date || null,
          parties: form.counterparty_id
            ? [{ counterparty_id: form.counterparty_id, party_role: "vendor", is_primary: true }]
            : [],
          tags: form.tags
            ? form.tags.split(",").map((t) => t.trim()).filter(Boolean)
            : [],
        }),
      });
      setCreateOpen(false);
      setForm({
        title: "",
        category_id: "",
        counterparty_id: "",
        contract_value: "",
        currency: "USD",
        effective_date: "",
        expiry_date: "",
        tags: "",
      });
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      notify({ title: `Created ${created.contract_number}`, tone: "success" });
      router.push(`/contracts/${created.id}`);
    } catch (err) {
      notify({ title: "Create failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Contracts
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Flexible lifecycle repository. Use <kbd className="font-mono-meta text-xs">j</kbd>/<kbd className="font-mono-meta text-xs">k</kbd> and <kbd className="font-mono-meta text-xs">Enter</kbd> to navigate.
          </p>
        </div>

        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Contract
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-60">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contract number, title, description..."
            className="pl-9"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm"
        >
          <option value="">All statuses</option>
          {(statusesQuery.data || []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <DataTable
        columns={[
          {
            key: "contract_number",
            header: "Contract #",
            cellClassName: "font-mono-meta text-xs",
            render: (row) => (
              <Link
                href={`/contracts/${row.id}`}
                className="font-medium text-[var(--accent-primary)] hover:underline"
              >
                {row.contract_number}
              </Link>
            ),
          },
          {
            key: "title",
            header: "Title",
            render: (row) => (
              <Link href={`/contracts/${row.id}`} className="font-medium hover:underline">
                {row.title}
              </Link>
            ),
          },
          {
            key: "category_name",
            header: "Category",
            render: (row) => <Badge tone="neutral">{row.category_name}</Badge>,
          },
          {
            key: "parties",
            header: "Counterparty",
            render: (row) => row.parties?.[0]?.counterparty_name || "—",
          },
          {
            key: "status_name",
            header: "Status",
            render: (row) => (
              <StatusPill
                status={row.status_name}
                tone={row.status_color_token || "neutral"}
              />
            ),
          },
          {
            key: "contract_value",
            header: "Value",
            cellClassName: "font-mono-meta text-xs tabular-nums",
            render: (row) =>
              row.contract_value
                ? `${row.currency} ${Number(row.contract_value).toLocaleString()}`
                : "—",
          },
        ]}
        rows={rows}
        loading={contractsQuery.isLoading}
        emptyTitle="No contracts found"
        emptyDescription="Create your first contract or adjust search filters."
      />

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Contract</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="mt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Contract Title
              </label>
              <Input
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Master Cloud Services Agreement 2026"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Category
                </label>
                <select
                  value={form.category_id}
                  onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}
                  className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
                >
                  <option value="">Default Category</option>
                  {(categoriesQuery.data || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Primary Counterparty
                </label>
                <select
                  value={form.counterparty_id}
                  onChange={(e) => setForm((f) => ({ ...f, counterparty_id: e.target.value }))}
                  className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-sm"
                >
                  <option value="">Optional...</option>
                  {(counterpartiesQuery.data?.items || []).map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.legal_name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Value
                </label>
                <Input
                  type="number"
                  step="0.01"
                  value={form.contract_value}
                  onChange={(e) => setForm((f) => ({ ...f, contract_value: e.target.value }))}
                  placeholder="50000"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Currency
                </label>
                <Input
                  maxLength={3}
                  value={form.currency}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value.toUpperCase() }))}
                  className="font-mono-meta"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Effective Date
                </label>
                <Input
                  type="date"
                  value={form.effective_date}
                  onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Expiry Date
                </label>
                <Input
                  type="date"
                  value={form.expiry_date}
                  onChange={(e) => setForm((f) => ({ ...f, expiry_date: e.target.value }))}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tags (comma-separated)
              </label>
              <Input
                value={form.tags}
                onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))}
                placeholder="saas, annual, gdpr"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Create Contract</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
