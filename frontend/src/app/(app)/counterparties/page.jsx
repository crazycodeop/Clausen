"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Input, Space } from "antd";
import { Pencil, Plus, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { OrganizationFormModal } from "@/components/organizations/OrganizationFormModal";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function CounterpartiesPage() {
  const queryClient = useQueryClient();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState(null);

  const listQuery = useQuery({
    queryKey: ["counterparties", activeOrganizationId, query],
    queryFn: () => {
      const p = new URLSearchParams({ page_size: "100" });
      if (query.trim()) p.set("q", query.trim());
      return apiRequest(`/counterparties?${p.toString()}`);
    },
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const rows = listQuery.data?.items || [];

  return (
    <div>
      <PageHeader
        title="Organizations"
        count={rows.length}
        subtitle="Internal legal entities, vendors, clients, and partner organizations."
        actions={
          <Button
            type="primary"
            icon={<Plus size={14} />}
            onClick={() => {
              setEditingOrg(null);
              setModalOpen(true);
            }}
          >
            Add Organization
          </Button>
        }
      />

      <DataTable
        paginated
        pageSize={15}
        showFooterSummary
        toolbarRight={
          <Input
            allowClear
            placeholder="Search organizations..."
            prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="cl-dt-search"
            style={{ width: "100%", maxWidth: 260, minWidth: 160 }}
          />
        }
        columns={[
          {
            key: "legal_name",
            header: "Organization",
            sortable: true,
            render: (r) => (
              <Link
                href={`/counterparties/${r.id}`}
                style={{ fontWeight: 500, color: "var(--cl-text)" }}
              >
                {r.legal_name}
              </Link>
            ),
          },
          {
            key: "organization_type",
            header: "Type",
            sortable: true,
            width: 140,
            render: (r) => {
              const t = String(r.organization_type || "");
              const label =
                t === "internal"
                  ? "Internal Party"
                  : t
                    ? `${t.charAt(0).toUpperCase()}${t.slice(1)}`
                    : "—";
              return (
                <StatusBadge tone={t === "internal" ? "accent" : "neutral"}>
                  {label}
                </StatusBadge>
              );
            },
          },
          {
            key: "industry",
            header: "Industry",
            render: (r) => (
              <span style={{ color: "var(--cl-text-secondary)" }}>
                {r.industry || "—"}
              </span>
            ),
          },
          {
            key: "country_code",
            header: "Country",
            width: 110,
            render: (r) => (
              <span className="font-mono-meta" style={{ color: "var(--cl-text-secondary)" }}>
                {r.country_code || "—"}
              </span>
            ),
          },
          {
            key: "actions",
            header: "",
            align: "right",
            width: 164,
            render: (r) => (
              <Space size={6}>
                <Button
                  size="small"
                  icon={<Pencil size={12} />}
                  onClick={() => {
                    setEditingOrg(r);
                    setModalOpen(true);
                  }}
                >
                  Edit
                </Button>
                <Link href={`/counterparties/${r.id}`}>
                  <Button size="small">Manage</Button>
                </Link>
              </Space>
            ),
          },
        ]}
        rows={rows}
        loading={listQuery.isLoading}
        emptyTitle="No organizations yet"
        emptyDescription="Add an internal party or external party organization to associate with contracts."
      />

      <OrganizationFormModal
        open={modalOpen}
        organization={editingOrg}
        onClose={() => {
          setModalOpen(false);
          setEditingOrg(null);
        }}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ["counterparties"] })}
      />
    </div>
  );
}
