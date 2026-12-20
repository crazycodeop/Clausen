"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Plus } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

/**
 * Dashboard layout aligned with Studio Admin's restrained structure.
 */
export default function DashboardPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const analyticsQuery = useQuery({
    queryKey: ["analytics-dashboard", activeOrganizationId],
    queryFn: () => apiRequest("/analytics/dashboard"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const recentContractsQuery = useQuery({
    queryKey: ["dashboard-recent-contracts", activeOrganizationId],
    queryFn: () => apiRequest("/contracts?page_size=6"),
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

  const statusRows = analyticsQuery.data?.by_status || [];
  const maxStatusCount = Math.max(1, ...statusRows.map((s) => s.count));

  return (
    <div className="@container/main flex w-full flex-col gap-6">
      <PageHeader
        title="Dashboard"
        actions={
          <Button asChild size="sm">
            <Link href="/contracts?new=1">
              <Plus className="size-4" />
              New Contract
            </Link>
          </Button>
        }
      />

      {/* Metric strip: clean hairline-divided surface, zero boxed icons or gradients */}
      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-2 sm:divide-x xl:grid-cols-4">
        <div className="flex flex-col justify-between gap-3 border-b border-border p-5 xl:border-b-0">
          <div className="text-xs font-medium text-muted-foreground">
            Portfolio value
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                ${Number(summary.total_portfolio_value).toLocaleString()}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {summary.active_contracts} active
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{summary.total_contracts} contracts</span>
              <Link
                href="/contracts"
                className="inline-flex items-center gap-0.5 font-medium text-foreground/80 transition-colors hover:text-foreground"
              >
                View <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 border-b border-border p-5 xl:border-b-0">
          <div className="text-xs font-medium text-muted-foreground">
            Expiring in 30 days
          </div>
          <div className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {summary.expiring_30d}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Notice window</span>
              <Link
                href="/renewals"
                className="inline-flex items-center gap-0.5 font-medium text-foreground/80 transition-colors hover:text-foreground"
              >
                Renewals <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 border-b border-border p-5 sm:border-b-0">
          <div className="text-xs font-medium text-muted-foreground">
            Pending approvals
          </div>
          <div className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {summary.pending_approvals}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Avg {summary.avg_approval_turnaround_hours}h turnaround</span>
              <Link
                href="/approvals"
                className="inline-flex items-center gap-0.5 font-medium text-foreground/80 transition-colors hover:text-foreground"
              >
                Inbox <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">
              Open obligations
            </span>
            {summary.overdue_obligations > 0 ? (
              <Badge variant="destructive">{summary.overdue_obligations} overdue</Badge>
            ) : null}
          </div>
          <div className="space-y-1">
            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {summary.open_obligations}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{summary.overdue_obligations} overdue</span>
              <Link
                href="/renewals"
                className="inline-flex items-center gap-0.5 font-medium text-foreground/80 transition-colors hover:text-foreground"
              >
                Track <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* Analytics split */}
      <div className="grid gap-6 xl:grid-cols-2 xl:items-start">
        <Card className="gap-4">
          <CardHeader className="items-center">
            <CardTitle className="text-sm font-medium">Status breakdown</CardTitle>
            <CardAction>
              <Button asChild variant="ghost" size="xs">
                <Link href="/contracts">All contracts</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {statusRows.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted-foreground">
                No contracts yet.
              </p>
            ) : (
              <div className="space-y-3">
                {statusRows.map((st) => (
                  <div key={st.status_name} className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{st.status_name}</span>
                      <span className="font-mono-meta text-muted-foreground tabular-nums">
                        {st.count} · ${Number(st.total_value).toLocaleString()}
                      </span>
                    </div>
                    <Progress
                      value={
                        st.count === 0
                          ? 0
                          : Math.max(4, Math.round((st.count / maxStatusCount) * 100))
                      }
                      className="h-1.5"
                    />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="gap-0 overflow-hidden pb-0">
          <CardHeader className="items-center border-b border-border pb-4">
            <CardTitle className="text-sm font-medium">Top counterparties</CardTitle>
            <CardAction>
              <Button asChild variant="ghost" size="xs">
                <Link href="/counterparties">Directory</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="p-0">
            {(analyticsQuery.data?.top_counterparties || []).length === 0 ? (
              <p className="px-5 py-10 text-center text-xs text-muted-foreground">
                No linked counterparties
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-surface-subtle text-left text-xs font-medium text-muted-foreground">
                      <th className="h-9 px-5 font-medium">Counterparty</th>
                      <th className="h-9 px-4 font-medium">Contracts</th>
                      <th className="h-9 px-5 text-right font-medium">Exposure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(analyticsQuery.data?.top_counterparties || []).map((row) => (
                      <tr key={row.id} className="transition-colors hover:bg-muted/40">
                        <td className="px-5 py-3 text-[13px] font-medium text-foreground">
                          <Link
                            href={`/counterparties/${row.id}`}
                            className="hover:underline"
                          >
                            {row.counterparty_name}
                          </Link>
                        </td>
                        <td className="px-4 py-3 font-mono-meta text-xs text-muted-foreground tabular-nums">
                          {row.contract_count}
                        </td>
                        <td className="px-5 py-3 text-right font-mono-meta text-xs text-foreground tabular-nums">
                          ${Number(row.total_value).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent contracts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-foreground">Recent contracts</h2>
          <Button asChild variant="ghost" size="xs">
            <Link href="/contracts">View all</Link>
          </Button>
        </div>
        <DataTable
          columns={[
            {
              key: "contract_number",
              header: "Number",
              cellClassName: "font-mono-meta text-xs whitespace-nowrap",
              render: (row) => (
                <Link
                  href={`/contracts/${row.id}`}
                  className="font-medium hover:underline"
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
              align: "right",
              cellClassName: "font-mono-meta text-xs tabular-nums whitespace-nowrap",
              render: (row) =>
                row.contract_value
                  ? `${row.currency} ${Number(row.contract_value).toLocaleString()}`
                  : "—",
            },
          ]}
          rows={recentContractsQuery.data?.items || []}
          loading={recentContractsQuery.isLoading}
          emptyTitle="No contracts yet"
          emptyAction={
            <Button asChild size="sm">
              <Link href="/contracts?new=1">
                <Plus className="size-4" />
                New Contract
              </Link>
            </Button>
          }
        />
      </section>
    </div>
  );
}
