"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarClock, CheckCircle2 } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusPill } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function RenewalsAndNotificationsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const renewalsQuery = useQuery({
    queryKey: ["renewals", activeOrganizationId],
    queryFn: () => apiRequest("/renewals"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const obligationsQuery = useQuery({
    queryKey: ["obligations", activeOrganizationId],
    queryFn: () => apiRequest("/obligations"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications", activeOrganizationId],
    queryFn: () => apiRequest("/notifications"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Post-Execution"
        title="Renewals, Obligations & Notifications"
        description="Track notice deadlines, contractual deliverables, and workspace alerts."
      />

      <Tabs defaultValue="renewals">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="renewals">
              <CalendarClock className="size-3.5" />
              Renewals
            </TabsTrigger>
            <TabsTrigger value="obligations">Obligations</TabsTrigger>
            <TabsTrigger value="notifications">
              <Bell className="size-3.5" />
              Notifications ({notificationsQuery.data?.unread_count || 0})
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="renewals" className="mt-4">
          <DataTable
            searchable
            paginated
            pageSize={15}
            columns={[
              {
                key: "contract_number",
                header: "Contract",
                sortable: true,
                render: (r) => (
                  <Link
                    href={`/contracts/${r.contract_id}`}
                    className="font-mono-meta text-xs font-medium text-primary hover:underline"
                  >
                    {r.contract_number} — {r.contract_title}
                  </Link>
                ),
              },
              { key: "renewal_type", header: "Type", sortable: true },
              {
                key: "notice_deadline_date",
                header: "Notice Deadline",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "next_renewal_date",
                header: "Renewal Date",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "status",
                header: "Status",
                render: (r) => <StatusPill status={r.status} tone="info" />,
              },
            ]}
            rows={renewalsQuery.data || []}
            loading={renewalsQuery.isLoading}
            emptyTitle="No renewal schedules configured"
          />
        </TabsContent>

        <TabsContent value="obligations" className="mt-4">
          <DataTable
            searchable
            paginated
            pageSize={15}
            columns={[
              {
                key: "contract_number",
                header: "Contract",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
              { key: "title", header: "Obligation", sortable: true },
              { key: "responsible_party", header: "Owner Party", sortable: true },
              {
                key: "due_date",
                header: "Due Date",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "status",
                header: "Status",
                render: (o) => (
                  <StatusPill
                    status={o.status}
                    tone={o.status === "completed" ? "success" : "warning"}
                  />
                ),
              },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (o) =>
                  o.status !== "completed" ? (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={async () => {
                        await apiRequest(`/obligations/${o.id}/complete`, {
                          method: "POST",
                          body: JSON.stringify({ notes: "Completed in UI" }),
                        });
                        queryClient.invalidateQueries({ queryKey: ["obligations"] });
                        notify({ title: "Obligation marked complete", tone: "success" });
                      }}
                    >
                      <CheckCircle2 className="size-3" />
                      Complete
                    </Button>
                  ) : null,
              },
            ]}
            rows={obligationsQuery.data || []}
            loading={obligationsQuery.isLoading}
            emptyTitle="No obligations recorded"
          />
        </TabsContent>

        <TabsContent value="notifications" className="mt-4 space-y-3">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                await apiRequest("/notifications/read-all", { method: "POST" });
                queryClient.invalidateQueries({ queryKey: ["notifications"] });
              }}
            >
              Mark all read
            </Button>
          </div>
          <DataTable
            paginated
            pageSize={15}
            columns={[
              { key: "title", header: "Alert" },
              { key: "body", header: "Details" },
              {
                key: "is_read",
                header: "State",
                render: (n) => (
                  <StatusPill
                    status={n.is_read ? "Read" : "Unread"}
                    tone={n.is_read ? "neutral" : "accent"}
                  />
                ),
              },
            ]}
            rows={notificationsQuery.data?.items || []}
            loading={notificationsQuery.isLoading}
            emptyTitle="No notifications yet"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
