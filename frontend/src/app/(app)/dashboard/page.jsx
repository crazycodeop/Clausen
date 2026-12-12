"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, BarChart3, Clock, FileCheck2, RefreshCw, Server, Sparkles } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { apiRequest, fetchApiHealth } from "@/services/apiClient";

export default function DashboardPage() {
  const { open: openPalette } = useCommandPalette();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const healthQuery = useQuery({
    queryKey: ["api-health"],
    queryFn: fetchApiHealth,
  });

  const analyticsQuery = useQuery({
    queryKey: ["analytics-dashboard", activeOrganizationId],
    queryFn: () => apiRequest("/analytics/dashboard"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const summary = analyticsQuery.data?.summary || {
    total_contracts: 0,
    total_portfolio_value: 0,
    active_contracts: 0,
    expiring_30d: 0,
    pending_approvals: 0,
    open_obligations: 0,
    overdue_obligations: 0,
    avg_approval_turnaround_hours: 0,
  };

  const maxStatusCount = Math.max(
    1,
    ...(analyticsQuery.data?.by_status || []).map((s) => s.count)
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <p className="font-mono-meta text-xs uppercase tracking-wider text-[var(--text-muted)]">
            Contract Portfolio Overview
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Executive Dashboard
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={openPalette}>
            <Sparkles className="h-3.5 w-3.5" />
            Search / Palette (Ctrl+K)
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={healthQuery.isFetching}
            onClick={async () => {
              const res = await healthQuery.refetch();
              notify({
                title: res.isError ? "Backend API unreachable" : "Backend API healthy",
                description: res.isError
                  ? res.error?.message
                  : `Runtime mode: ${res.data?.runtime_mode}`,
                tone: res.isError ? "danger" : "success",
              });
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Check API Health
          </Button>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Total Portfolio Value</span>
            <BarChart3 className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 font-mono-meta text-2xl font-semibold tabular-nums">
            ${Number(summary.total_portfolio_value).toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            Across {summary.total_contracts} contracts ({summary.active_contracts} active)
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Expiring Within 30d</span>
            <Clock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 font-mono-meta text-2xl font-semibold tabular-nums">
            {summary.expiring_30d}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            <Link href="/renewals" className="text-[var(--accent-primary)] hover:underline">
              Review renewal pipeline →
            </Link>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Pending Approvals</span>
            <FileCheck2 className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="mt-2 font-mono-meta text-2xl font-semibold tabular-nums">
            {summary.pending_approvals}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            Avg turnaround: {summary.avg_approval_turnaround_hours}h
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Open Obligations</span>
            <AlertCircle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 font-mono-meta text-2xl font-semibold tabular-nums">
            {summary.open_obligations}
          </div>
          <div className="mt-1 text-xs text-[var(--text-secondary)]">
            {summary.overdue_obligations} overdue deliverables
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Contracts by Lifecycle Status
          </h2>
          <div className="space-y-2.5">
            {(analyticsQuery.data?.by_status || []).map((st) => (
              <div key={st.status_name} className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-[var(--text-primary)]">{st.status_name}</span>
                  <span className="font-mono-meta text-[var(--text-secondary)]">
                    {st.count} (${Number(st.total_value).toLocaleString()})
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface-elevated)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent-primary)]"
                    style={{ width: `${Math.round((st.count / maxStatusCount) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Top Counterparties by Exposure
          </h2>
          <DataTable
            columns={[
              {
                key: "counterparty_name",
                header: "Counterparty",
                render: (row) => (
                  <Link
                    href={`/counterparties/${row.id}`}
                    className="font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    {row.counterparty_name}
                  </Link>
                ),
              },
              { key: "contract_count", header: "Contracts", cellClassName: "font-mono-meta text-xs" },
              {
                key: "total_value",
                header: "Value",
                render: (row) => (
                  <span className="font-mono-meta text-xs">
                    ${Number(row.total_value).toLocaleString()}
                  </span>
                ),
              },
            ]}
            rows={analyticsQuery.data?.top_counterparties || []}
            emptyTitle="Link counterparties to contracts to see exposure"
          />
        </section>
      </div>

      <Tabs defaultValue="telemetry">
        <TabsList>
          <TabsTrigger value="telemetry">Runtime Telemetry</TabsTrigger>
          <TabsTrigger value="shortcuts">Keyboard Shortcuts</TabsTrigger>
        </TabsList>

        <TabsContent value="telemetry" className="mt-4">
          <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Server className="h-4 w-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                  Backend Runtime Telemetry
                </h2>
              </div>
              {healthQuery.isLoading ? (
                <Badge tone="neutral">Checking API...</Badge>
              ) : healthQuery.isError ? (
                <StatusPill status="API Offline" tone="danger" />
              ) : (
                <StatusPill status="API Connected" tone="success" />
              )}
            </div>
            {healthQuery.data ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Runtime Mode
                  </div>
                  <div className="mt-1 font-mono-meta text-sm font-medium">
                    {healthQuery.data.runtime_mode}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Celery Workers
                  </div>
                  <div className="mt-1 font-mono-meta text-sm font-medium">
                    {healthQuery.data.capabilities?.celery_workers ? "enabled" : "light-drain"}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    OCR / Heavy Docs
                  </div>
                  <div className="mt-1 font-mono-meta text-sm font-medium">
                    {healthQuery.data.capabilities?.heavy_doc_processing ? "enabled" : "capped"}
                  </div>
                </div>
                <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Default AI Provider
                  </div>
                  <div className="mt-1 font-mono-meta text-sm font-medium">
                    {healthQuery.data.capabilities?.ai_default_llm_provider}
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        </TabsContent>

        <TabsContent value="shortcuts" className="mt-4">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-sm">
            <ul className="space-y-2.5 text-[var(--text-secondary)]">
              <li className="flex items-center justify-between">
                <span>Open Global Command Palette</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono-meta text-xs">
                  Ctrl + K
                </kbd>
              </li>
              <li className="flex items-center justify-between">
                <span>Toggle Collapsible Sidebar</span>
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 font-mono-meta text-xs">
                  [
                </kbd>
              </li>
            </ul>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
