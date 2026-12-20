"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ExternalLink, Plus, Search } from "lucide-react";
import { CreateContractWizard } from "@/components/contracts/CreateContractWizard";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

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

  const statusesQuery = useQuery({
    queryKey: ["contract-statuses", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/statuses"),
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

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title="Contracts"
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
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
        emptyDescription="Adjust filters or create a contract."
        emptyAction={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New Contract
          </Button>
        }
      />

      <CreateContractWizard open={createOpen} onOpenChange={setCreateOpen} />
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
