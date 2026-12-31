"use client";

import { Suspense, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Segmented, Spin } from "antd";
import { Archive, Plus, Search } from "lucide-react";
import { CreateContractWizard } from "@/components/contracts/CreateContractWizard";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { formatCurrency } from "@/lib/currency";
import { apiRequest } from "@/services/apiClient";

function ContractsPageInner() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, isOwner, activeOrganizationId, hasPermission } = useAuth();
  const canWriteContracts = isOwner || hasPermission("contracts:contract:write");

  const [query, setQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("all");

  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const newParam = searchParams.get("new");
  const [prevNewParam, setPrevNewParam] = useState(newParam);
  const [createOpen, setCreateOpen] = useState(() => newParam === "1");
  if (newParam !== prevNewParam) {
    setPrevNewParam(newParam);
    if (newParam === "1") setCreateOpen(true);
  }

  const statusesQuery = useQuery({
    queryKey: ["contract-statuses", activeOrganizationId],
    queryFn: () => apiRequest("/contracts/statuses"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const isArchivedTab = stageFilter === "__archived";
  const activeStatusId =
    stageFilter !== "all" && !isArchivedTab ? stageFilter : "";

  const contractsQuery = useQuery({
    queryKey: ["contracts", activeOrganizationId, query, activeStatusId, isArchivedTab],
    queryFn: () => {
      const p = new URLSearchParams();
      if (query.trim()) p.set("q", query.trim());
      if (activeStatusId) p.set("status_id", activeStatusId);
      if (isArchivedTab) p.set("include_archived", "true");
      return apiRequest(`/contracts?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rows = useMemo(() => contractsQuery.data?.items || [], [contractsQuery.data]);
  const totalCount = contractsQuery.data?.total ?? rows.length;

  async function handleBulkArchive(selectedRows, clearSelection) {
    try {
      await Promise.all(
        selectedRows.map((row) =>
          apiRequest(`/contracts/${row.id}/archive`, {
            method: "POST",
            body: JSON.stringify({ reason: "Bulk archived" }),
          })
        )
      );
      clearSelection();
      queryClient.invalidateQueries({ queryKey: ["contracts"] });
      notify({ title: `Archived ${selectedRows.length} contract(s)`, tone: "success" });
    } catch (err) {
      notify({ title: "Bulk archive failed", description: err.message, tone: "danger" });
    }
  }

  const quickOptions = useMemo(() => {
    const statusList = statusesQuery.data || [];
    const opts = [{ value: "all", label: "All active" }];
    for (const s of statusList.slice(0, 4)) {
      opts.push({ value: s.id, label: s.name });
    }
    opts.push({ value: "__archived", label: "Archived" });
    return opts;
  }, [statusesQuery.data]);

  return (
    <div>
      <PageHeader
        title="Contracts"
        count={totalCount}
        subtitle="All agreements across drafting, review, execution, and archive."
        actions={
          canWriteContracts ? (
            <Button
              type="primary"
              icon={<Plus size={14} />}
              onClick={() => setCreateOpen(true)}
            >
              New Contract
            </Button>
          ) : null
        }
      />

      <DataTable
        paginated
        pageSize={15}
        selectable
        showFooterSummary
        bulkActions={(selectedRows, clearSelection) => (
          <Button
            size="small"
            icon={<Archive size={13} />}
            onClick={() => handleBulkArchive(selectedRows, clearSelection)}
          >
            Archive
          </Button>
        )}
        toolbarLeft={
          <div className="cl-segmented-scroll">
            <Segmented
              value={stageFilter}
              onChange={(val) => setStageFilter(val)}
              options={quickOptions}
            />
          </div>
        }
        toolbarRight={
          <Input
            allowClear
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search title, ID, organization..."
            prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
            className="cl-dt-search"
            style={{ width: "100%", maxWidth: 260, minWidth: 160 }}
          />
        }
        columns={[
          {
            key: "contract_number",
            header: "ID",
            sortable: true,
            width: 132,
            cellClassName: "font-mono-meta",
            render: (r) => (
              <Link href={`/contracts/${r.id}`} style={{ fontWeight: 500 }}>
                {r.contract_number}
              </Link>
            ),
          },
          {
            key: "title",
            header: "Agreement",
            sortable: true,
            render: (r) => (
              <Link
                href={`/contracts/${r.id}`}
                style={{ fontWeight: 500, color: "var(--cl-text)" }}
              >
                {r.title}
              </Link>
            ),
          },
          {
            key: "parties",
            header: "Organization",
            render: (r) => {
              const cp = (r.parties || []).find((p) => p.party_role !== "internal");
              return (
                <span style={{ color: "var(--cl-text-secondary)" }}>
                  {cp?.counterparty_name || "—"}
                </span>
              );
            },
          },
          {
            key: "category_name",
            header: "Type",
            sortable: true,
            width: 112,
            render: (r) => (
              <span style={{ fontSize: 12.5, color: "var(--cl-text-muted)" }}>
                {r.category_name || "—"}
              </span>
            ),
          },
          {
            key: "status_name",
            header: "Stage",
            sortable: true,
            width: 144,
            render: (r) => (
              <StatusPill
                status={r.stopped_at ? "Stopped" : r.status_name}
                tone={r.stopped_at ? "warning" : r.status_color_token || "neutral"}
              />
            ),
          },
          {
            key: "expiry_date",
            header: "Expiry",
            sortable: true,
            width: 116,
            cellClassName: "font-mono-meta",
            render: (r) => (
              <span style={{ color: "var(--cl-text-muted)" }}>
                {r.expiry_date || "—"}
              </span>
            ),
          },
          {
            key: "contract_value",
            header: "Value",
            align: "right",
            sortable: true,
            width: 132,
            sortValue: (r) => Number(r.contract_value || 0),
            cellClassName: "font-mono-meta",
            render: (r) => (
              <span style={{ color: r.contract_value ? "var(--cl-text)" : "var(--cl-text-muted)" }}>
                {r.contract_value
                  ? formatCurrency(r.contract_value, r.currency || "INR")
                  : "—"}
              </span>
            ),
          },
        ]}
        rows={rows}
        loading={contractsQuery.isLoading}
        emptyTitle="No contracts found"
        emptyDescription="Adjust filters or create a new contract."
        emptyAction={
          <Button
            type="primary"
            size="small"
            icon={<Plus size={13} />}
            onClick={() => setCreateOpen(true)}
          >
            New Contract
          </Button>
        }
      />

      {isClient ? (
        <CreateContractWizard open={createOpen} onOpenChange={setCreateOpen} />
      ) : null}
    </div>
  );
}

export default function ContractsPage() {
  return (
    <Suspense
      fallback={
        <div style={{ padding: 48, textAlign: "center" }}>
          <Spin />
        </div>
      }
    >
      <ContractsPageInner />
    </Suspense>
  );
}
