"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardCheck,
  FileText,
  PenLine,
  Plus,
  RefreshCw,
} from "lucide-react";
import { DataTable } from "@/components/data-table";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { apiRequest, fetchApiHealth } from "@/services/apiClient";

/**
 * Dashboard layout recreated from Studio Admin (MIT License) default/page.tsx & metric-cards.tsx.
 */
export default function DashboardPage() {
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

  const maxStatusCount = Math.max(
    1,
    ...(analyticsQuery.data?.by_status || []).map((s) => s.count)
  );

  return (
    <div className="@container/main flex w-full flex-col gap-4 md:gap-6">
      {/* Compact Page Heading Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Executive Dashboard
          </h1>
          <p className="text-sm text-muted-foreground">
            Contract portfolio exposure, lifecycle status, approvals, and upcoming renewals.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            loading={healthQuery.isFetching}
            onClick={async () => {
              const res = await healthQuery.refetch();
              notify({
                title: res.isError ? "Workspace service unreachable" : "Workspace service healthy",
                description: res.isError
                  ? res.error?.message
                  : "All contract services are responding normally.",
                tone: res.isError ? "danger" : "success",
              });
            }}
          >
            {!healthQuery.isFetching ? <RefreshCw className="size-3.5" /> : null}
            Refresh Status
          </Button>
          <Button asChild size="sm">
            <Link href="/contracts?new=1">
              <Plus className="size-3.5" />
              New Contract
            </Link>
          </Button>
        </div>
      </div>

      {/* Studio Admin Signature Metric Cards */}
      <div className="grid grid-cols-1 gap-4 *:data-[slot=card]:bg-linear-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card *:data-[slot=card]:shadow-xs sm:grid-cols-2 xl:grid-cols-4 dark:*:data-[slot=card]:bg-card">
        <Card>
          <CardHeader>
            <CardTitle>
              <div className="flex size-7 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <BarChart3 className="size-4" strokeWidth={1.75} />
              </div>
            </CardTitle>
            <CardDescription>Total Portfolio Value</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-3xl leading-none font-medium tracking-tight tabular-nums">
                ${Number(summary.total_portfolio_value).toLocaleString()}
              </div>
              <Badge variant="secondary" className="font-normal">
                {summary.active_contracts} active
              </Badge>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>{summary.total_contracts} total agreements</span>
              <Link href="/contracts" className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline">
                View <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <div className="flex size-7 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <CalendarClock className="size-4" strokeWidth={1.75} />
              </div>
            </CardTitle>
            <CardDescription>Expiring Within 30d</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-3xl leading-none font-medium tracking-tight tabular-nums">
                {summary.expiring_30d}
              </div>
              {summary.expiring_30d > 0 ? (
                <Badge variant="outline">Renewal window</Badge>
              ) : null}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Upcoming notice deadlines</span>
              <Link href="/renewals" className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline">
                Review <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <div className="flex size-7 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <ClipboardCheck className="size-4" strokeWidth={1.75} />
              </div>
            </CardTitle>
            <CardDescription>Pending Approvals</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-3xl leading-none font-medium tracking-tight tabular-nums">
                {summary.pending_approvals}
              </div>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Avg turnaround: {summary.avg_approval_turnaround_hours}h</span>
              <Link href="/approvals" className="inline-flex items-center gap-0.5 font-medium text-foreground hover:underline">
                Inbox <ArrowUpRight className="size-3" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              <div className="flex size-7 items-center justify-center rounded-lg border bg-muted text-muted-foreground">
                <AlertCircle className="size-4" strokeWidth={1.75} />
              </div>
            </CardTitle>
            <CardDescription>Open Obligations</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="text-3xl leading-none font-medium tracking-tight tabular-nums">
                {summary.open_obligations}
              </div>
              {summary.overdue_obligations > 0 ? (
                <Badge variant="destructive">{summary.overdue_obligations} overdue</Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              {summary.overdue_obligations} overdue deliverables
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Studio Admin Analytics Split */}
      <div className="grid gap-4 md:gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Contracts by Lifecycle Status</CardTitle>
            <CardDescription>Active distribution across configured workflow stages.</CardDescription>
            <CardAction>
              <Button asChild variant="outline" size="sm">
                <Link href="/contracts">All contracts</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            {(analyticsQuery.data?.by_status || []).length === 0 ? (
              <div className="rounded-lg border border-dashed bg-muted/30 px-4 py-12 text-center text-xs text-muted-foreground">
                Create contracts to visualize lifecycle distribution across stages.
              </div>
            ) : (
              <div className="space-y-3.5">
                {(analyticsQuery.data?.by_status || []).map((st) => (
                  <div key={st.status_name} className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{st.status_name}</span>
                      <span className="font-mono-meta text-muted-foreground tabular-nums">
                        {st.count} · ${Number(st.total_value).toLocaleString()}
                      </span>
                    </div>
                    <Progress
                      value={Math.max(5, Math.round((st.count / maxStatusCount) * 100))}
                      className="h-2"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid gap-2 border-t pt-4 sm:grid-cols-3">
              <Button asChild variant="outline" size="sm" className="justify-start">
                <Link href="/signatures">
                  <PenLine className="size-3.5" />
                  Signatures
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="justify-start">
                <Link href="/counterparties?new=1">
                  <Building2 className="size-3.5" />
                  Counterparties
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="justify-start">
                <Link href="/approvals">
                  <ClipboardCheck className="size-3.5" />
                  Approvals
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top Counterparties by Exposure</CardTitle>
            <CardDescription>Highest value commercial relationships.</CardDescription>
            <CardAction>
              <Button asChild variant="outline" size="sm">
                <Link href="/counterparties">Directory</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="pt-0">
            <DataTable
              columns={[
                {
                  key: "counterparty_name",
                  header: "Counterparty",
                  render: (row) => (
                    <Link
                      href={`/counterparties/${row.id}`}
                      className="font-medium hover:underline"
                    >
                      {row.counterparty_name}
                    </Link>
                  ),
                },
                {
                  key: "contract_count",
                  header: "Contracts",
                  cellClassName: "font-mono-meta text-xs",
                },
                {
                  key: "total_value",
                  header: "Total Exposure",
                  align: "right",
                  cellClassName: "font-mono-meta text-xs tabular-nums",
                  render: (row) => `$${Number(row.total_value).toLocaleString()}`,
                },
              ]}
              rows={analyticsQuery.data?.top_counterparties || []}
              emptyTitle="No counterparty exposure yet"
              emptyDescription="Link counterparties to contracts to monitor portfolio concentration."
            />
          </CardContent>
        </Card>
      </div>

      {/* Studio Admin Recent Records Card */}
      <Card>
        <Tabs defaultValue="recent">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Recent Contracts</CardTitle>
                <CardDescription>
                  Latest agreements created and updated in your workspace.
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {healthQuery.isLoading ? (
                  <StatusBadge tone="neutral">Checking status...</StatusBadge>
                ) : healthQuery.isError ? (
                  <StatusPill status="API Offline" tone="danger" />
                ) : (
                  <StatusPill status="API Connected" tone="success" />
                )}
                <TabsList className="h-8">
                  <TabsTrigger value="recent" className="text-xs">Recent</TabsTrigger>
                  <TabsTrigger value="tips" className="text-xs">Shortcuts</TabsTrigger>
                </TabsList>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-0">
            <TabsContent value="recent" className="mt-0">
              <DataTable
                columns={[
                  {
                    key: "contract_number",
                    header: "Contract #",
                    cellClassName: "font-mono-meta text-xs",
                    render: (row) => (
                      <Link
                        href={`/contracts/${row.id}`}
                        className="inline-flex items-center gap-1.5 font-medium hover:underline"
                      >
                        <FileText className="size-3.5 text-muted-foreground" />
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
                    cellClassName: "font-mono-meta text-xs tabular-nums",
                    render: (row) =>
                      row.contract_value
                        ? `${row.currency} ${Number(row.contract_value).toLocaleString()}`
                        : "—",
                  },
                ]}
                rows={recentContractsQuery.data?.items || []}
                loading={recentContractsQuery.isLoading}
                emptyTitle="No recent contracts"
                emptyDescription="Create your first agreement to start tracking your lifecycle."
              />
            </TabsContent>

            <TabsContent value="tips" className="mt-0">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-lg border bg-muted/30 p-4">
                  <div className="text-xs font-medium">Command Search</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Press Ctrl+K anywhere to jump to contracts, parties, or pages.
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-4">
                  <div className="text-xs font-medium">Sidebar Toggle</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Press [ or click the header toggle to collapse to icon rail.
                  </p>
                </div>
                <div className="rounded-lg border bg-muted/30 p-4">
                  <div className="text-xs font-medium">Table Navigation</div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Use J / K / Enter inside the Contracts list to open agreements rapidly.
                  </p>
                </div>
              </div>
            </TabsContent>
          </CardContent>
        </Tabs>
      </Card>
    </div>
  );
}
