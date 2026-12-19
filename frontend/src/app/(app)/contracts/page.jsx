"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ExternalLink, Plus, Search } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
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

const createContractSchema = z.object({
  title: z.string().trim().min(2, "Enter a contract title."),
  category_id: z.string().optional(),
  counterparty_id: z.string().optional(),
  contract_value: z.string().optional(),
  currency: z.string().trim().min(3).max(3).default("USD"),
  effective_date: z.string().optional(),
  expiry_date: z.string().optional(),
  tags: z.string().optional(),
});

function ContractsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const newParam = searchParams.get("new");
  const [prevNewParam, setPrevNewParam] = useState(newParam);
  const [createOpen, setCreateOpen] = useState(() => newParam === "1");

  if (newParam !== prevNewParam) {
    setPrevNewParam(newParam);
    if (newParam === "1") {
      setCreateOpen(true);
    }
  }

  const form = useForm({
    resolver: zodResolver(createContractSchema),
    defaultValues: {
      title: "",
      category_id: "",
      counterparty_id: "",
      contract_value: "",
      currency: "USD",
      effective_date: "",
      expiry_date: "",
      tags: "",
    },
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

  const rows = useMemo(() => contractsQuery.data?.items || [], [contractsQuery.data]);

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

  async function onCreateSubmit(values) {
    try {
      const created = await apiRequest("/contracts", {
        method: "POST",
        body: JSON.stringify({
          title: values.title,
          category_id: values.category_id || null,
          contract_value: values.contract_value ? Number(values.contract_value) : null,
          currency: (values.currency || "USD").toUpperCase(),
          effective_date: values.effective_date || null,
          expiry_date: values.expiry_date || null,
          parties: values.counterparty_id
            ? [{ counterparty_id: values.counterparty_id, party_role: "vendor", is_primary: true }]
            : [],
          tags: values.tags
            ? values.tags.split(",").map((t) => t.trim()).filter(Boolean)
            : [],
        }),
      });
      setCreateOpen(false);
      form.reset();
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      notify({ title: `Created ${created.contract_number}`, tone: "success" });
      router.push(`/contracts/${created.id}`);
    } catch (err) {
      notify({ title: "Create failed", description: err.message, tone: "danger" });
    }
  }

  async function handleBulkArchive(selectedRows, clearSelection) {
    try {
      await Promise.all(
        selectedRows.map((row) =>
          apiRequest(`/contracts/${row.id}/archive`, {
            method: "POST",
            body: JSON.stringify({ reason: "Bulk archived from contracts table" }),
          })
        )
      );
      clearSelection();
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      notify({
        title: `Archived ${selectedRows.length} contract${selectedRows.length > 1 ? "s" : ""}`,
        tone: "success",
      });
    } catch (err) {
      notify({ title: "Bulk archive failed", description: err.message, tone: "danger" });
    }
  }

  function handleDialogChange(open) {
    if (!open && form.formState.isDirty) {
      const proceed = window.confirm("Discard unsaved contract details?");
      if (!proceed) return;
    }
    setCreateOpen(open);
    if (!open) form.reset();
  }

  return (
    <div className="w-full space-y-5">
      <PageHeader
        eyebrow="Agreement Repository"
        title="Contracts"
        description="Search, filter, sort, and manage agreements across every stage of your organization's lifecycle."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New Contract
          </Button>
        }
      />

      <DataTable
        columnToggle
        paginated
        pageSize={15}
        selectable
        bulkActions={(selectedRows, clearSelection) => (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => handleBulkArchive(selectedRows, clearSelection)}
          >
            <Archive className="size-3" />
            Archive
          </Button>
        )}
        toolbarLeft={
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-60 max-w-md flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search contract number, title, description..."
                className="h-8 pl-8 text-xs"
              />
            </div>
            <NativeSelect
              size="sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="w-44"
            >
              <NativeSelectOption value="">All statuses</NativeSelectOption>
              {(statusesQuery.data || []).map((s) => (
                <NativeSelectOption key={s.id} value={s.id}>
                  {s.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        }
        columns={[
          {
            key: "contract_number",
            header: "Contract #",
            sortable: true,
            cellClassName: "font-mono-meta text-xs whitespace-nowrap",
            render: (row) => (
              <Link
                href={`/contracts/${row.id}`}
                className="font-medium text-primary hover:underline"
              >
                {row.contract_number}
              </Link>
            ),
          },
          {
            key: "title",
            header: "Title",
            sortable: true,
            render: (row) => (
              <Link href={`/contracts/${row.id}`} className="font-medium hover:underline">
                {row.title}
              </Link>
            ),
          },
          {
            key: "category_name",
            header: "Category",
            sortable: true,
            render: (row) => <StatusBadge tone="neutral">{row.category_name}</StatusBadge>,
          },
          {
            key: "parties",
            header: "Counterparty",
            sortValue: (row) => row.parties?.[0]?.counterparty_name || "",
            sortable: true,
            render: (row) => row.parties?.[0]?.counterparty_name || "—",
          },
          {
            key: "status_name",
            header: "Status",
            sortable: true,
            render: (row) => (
              <StatusPill
                status={row.status_name}
                tone={row.status_color_token || "neutral"}
              />
            ),
          },
          {
            key: "expiry_date",
            header: "Expiry",
            sortable: true,
            cellClassName: "font-mono-meta text-xs text-muted-foreground whitespace-nowrap",
            render: (row) => row.expiry_date || "—",
          },
          {
            key: "contract_value",
            header: "Value",
            sortable: true,
            align: "right",
            sortValue: (row) => Number(row.contract_value || 0),
            cellClassName: "font-mono-meta text-xs tabular-nums whitespace-nowrap",
            render: (row) =>
              row.contract_value
                ? `${row.currency} ${Number(row.contract_value).toLocaleString()}`
                : "—",
          },
          {
            key: "actions",
            header: "",
            hideable: false,
            align: "right",
            render: (row) => (
              <Button asChild variant="ghost" size="xs">
                <Link href={`/contracts/${row.id}`}>
                  Open
                  <ExternalLink className="size-3" />
                </Link>
              </Button>
            ),
          },
        ]}
        rows={rows}
        loading={contractsQuery.isLoading}
        emptyTitle="No contracts found"
        emptyDescription="Create your first contract or adjust your search and status filters."
        emptyAction={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New Contract
          </Button>
        }
      />

      <Dialog open={createOpen} onOpenChange={handleDialogChange}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>New Contract</DialogTitle>
            <DialogDescription>
              Establish the core contract record. You can attach documents, counterparties, and approvals immediately after creation.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onCreateSubmit)} className="space-y-4">
            <FormField
              label="Contract Title"
              htmlFor="contract-title"
              required
              error={form.formState.errors.title?.message}
            >
              <Input
                id="contract-title"
                placeholder="Master Cloud Services Agreement 2026"
                className="h-9"
                aria-invalid={Boolean(form.formState.errors.title) || undefined}
                {...form.register("title")}
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Category" htmlFor="contract-category">
                <NativeSelect
                  id="contract-category"
                  className="w-full"
                  {...form.register("category_id")}
                >
                  <NativeSelectOption value="">Default Category</NativeSelectOption>
                  {(categoriesQuery.data || []).map((c) => (
                    <NativeSelectOption key={c.id} value={c.id}>
                      {c.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField label="Primary Counterparty" htmlFor="contract-counterparty">
                <NativeSelect
                  id="contract-counterparty"
                  className="w-full"
                  {...form.register("counterparty_id")}
                >
                  <NativeSelectOption value="">Optional...</NativeSelectOption>
                  {(counterpartiesQuery.data?.items || []).map((cp) => (
                    <NativeSelectOption key={cp.id} value={cp.id}>
                      {cp.legal_name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Contract Value" htmlFor="contract-value">
                <Input
                  id="contract-value"
                  type="number"
                  step="0.01"
                  placeholder="50000"
                  className="h-9"
                  {...form.register("contract_value")}
                />
              </FormField>
              <FormField label="Currency" htmlFor="contract-currency">
                <Input
                  id="contract-currency"
                  maxLength={3}
                  className="h-9 font-mono-meta uppercase"
                  {...form.register("currency")}
                />
              </FormField>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="Effective Date" htmlFor="contract-effective">
                <Input
                  id="contract-effective"
                  type="date"
                  className="h-9"
                  {...form.register("effective_date")}
                />
              </FormField>
              <FormField label="Expiry Date" htmlFor="contract-expiry">
                <Input
                  id="contract-expiry"
                  type="date"
                  className="h-9"
                  {...form.register("expiry_date")}
                />
              </FormField>
            </div>

            <FormField
              label="Tags"
              htmlFor="contract-tags"
              description="Comma-separated keywords for quick filtering."
            >
              <Input
                id="contract-tags"
                placeholder="saas, annual, enterprise"
                className="h-9"
                {...form.register("tags")}
              />
            </FormField>

            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => handleDialogChange(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={form.formState.isSubmitting}>
                Create Contract
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ContractsPage() {
  return (
    <Suspense fallback={null}>
      <ContractsPageInner />
    </Suspense>
  );
}
