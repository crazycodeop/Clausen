"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button, Tabs } from "antd";
import { ExternalLink } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatusBadge, StatusPill } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function TasksPage() {
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const [tab, setTab] = useState("all");

  const todoQuery = useQuery({
    queryKey: ["todo-queue", activeOrganizationId],
    queryFn: () => apiRequest("/todo"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const data = useMemo(
    () =>
      todoQuery.data || {
        counts: {
          total: 0,
          approvals: 0,
          tasks: 0,
          obligations: 0,
          signatures: 0,
          renewals: 0,
          overdue: 0,
        },
        approvals: [],
        tasks: [],
        obligations: [],
        signatures: [],
        renewals: [],
      },
    [todoQuery.data]
  );

  const rows = useMemo(() => {
    const all = [
      ...(data.approvals || []),
      ...(data.tasks || []),
      ...(data.obligations || []),
      ...(data.signatures || []),
      ...(data.renewals || []),
    ];
    if (tab === "all") return all;
    if (tab === "overdue") return all.filter((i) => i.is_overdue);
    return data[tab] || [];
  }, [data, tab]);

  const c = data.counts || {};

  return (
    <div>
      <PageHeader
        title="To Do"
        count={c.total || 0}
        subtitle="Centralized queue of approvals, tasks, obligations, and signatures."
      />

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: "all", label: `All (${c.total || 0})` },
          { key: "approvals", label: `Approvals (${c.approvals || 0})` },
          { key: "tasks", label: `Tasks (${c.tasks || 0})` },
          { key: "obligations", label: `Obligations (${c.obligations || 0})` },
          { key: "signatures", label: `Signatures (${c.signatures || 0})` },
          { key: "overdue", label: `Overdue (${c.overdue || 0})` },
        ]}
      />

      <DataTable
        searchable
        columns={[
          {
            key: "kind",
            header: "Type",
            render: (r) => <StatusBadge tone="neutral">{r.kind}</StatusBadge>,
          },
          {
            key: "title",
            header: "Item",
            render: (r) => (
              <div>
                <Link href={`/contracts/${r.contract_id}`} style={{ fontWeight: 500 }}>
                  {r.title}
                </Link>
                <div style={{ fontSize: 12, color: "var(--cl-text-muted)" }}>
                  {r.subtitle}
                </div>
              </div>
            ),
          },
          {
            key: "due_date",
            header: "Due",
            cellClassName: "font-mono-meta",
            render: (r) => r.due_date || "—",
          },
          {
            key: "status",
            header: "Status",
            render: (r) => (
              <StatusPill
                status={r.is_overdue ? "Overdue" : r.status}
                tone={r.is_overdue ? "danger" : "info"}
              />
            ),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            render: (r) => (
              <Link href={`/contracts/${r.contract_id}`}>
                <Button size="small" icon={<ExternalLink size={12} />} iconPlacement="end">
                  Open
                </Button>
              </Link>
            ),
          },
        ]}
        rows={rows}
        loading={todoQuery.isLoading}
        emptyTitle="Nothing awaiting action"
      />
    </div>
  );
}
