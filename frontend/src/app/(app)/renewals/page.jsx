"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarClock, CheckCircle2 } from "lucide-react";
import { StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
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
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Renewals, Obligations & Notifications
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Track notice deadlines, post-execution obligations, and workspace alerts.
        </p>
      </div>

      <Tabs defaultValue="renewals">
        <TabsList>
          <TabsTrigger value="renewals">
            <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
            Renewals
          </TabsTrigger>
          <TabsTrigger value="obligations">Obligations</TabsTrigger>
          <TabsTrigger value="notifications">
            <Bell className="mr-1.5 h-3.5 w-3.5" />
            Notifications ({notificationsQuery.data?.unread_count || 0})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="renewals" className="mt-4">
          <DataTable
            columns={[
              {
                key: "contract_number",
                header: "Contract",
                render: (r) => (
                  <Link
                    href={`/contracts/${r.contract_id}`}
                    className="font-mono-meta text-xs text-[var(--accent-primary)] hover:underline"
                  >
                    {r.contract_number} — {r.contract_title}
                  </Link>
                ),
              },
              { key: "renewal_type", header: "Type" },
              {
                key: "notice_deadline_date",
                header: "Notice Deadline",
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "next_renewal_date",
                header: "Renewal Date",
                cellClassName: "font-mono-meta text-xs",
              },
              {
                key: "status",
                header: "Status",
                render: (r) => <StatusPill status={r.status} tone="info" />,
              },
            ]}
            rows={renewalsQuery.data || []}
            emptyTitle="No renewal schedules configured"
          />
        </TabsContent>

        <TabsContent value="obligations" className="mt-4">
          <DataTable
            columns={[
              {
                key: "contract_number",
                header: "Contract",
                cellClassName: "font-mono-meta text-xs",
              },
              { key: "title", header: "Obligation" },
              { key: "responsible_party", header: "Owner Party" },
              { key: "due_date", header: "Due Date", cellClassName: "font-mono-meta text-xs" },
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
                render: (o) =>
                  o.status !== "completed" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        await apiRequest(`/obligations/${o.id}/complete`, {
                          method: "POST",
                          body: JSON.stringify({ notes: "Completed in UI" }),
                        });
                        queryClient.invalidateQueries({ queryKey: ["obligations"] });
                        notify({ title: "Obligation marked complete", tone: "success" });
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Complete
                    </Button>
                  ) : null,
              },
            ]}
            rows={obligationsQuery.data || []}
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
            columns={[
              { key: "title", header: "Alert" },
              { key: "body", header: "Details" },
              {
                key: "is_read",
                header: "State",
                render: (n) => (
                  <StatusPill
                    status={n.is_read ? "Read" : "Unread"}
                    tone={n.is_read ? "neutral" : "info"}
                  />
                ),
              },
            ]}
            rows={notificationsQuery.data?.items || []}
            emptyTitle="No notifications yet"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
