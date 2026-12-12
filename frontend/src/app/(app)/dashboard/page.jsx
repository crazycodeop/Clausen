"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Server, Sparkles } from "lucide-react";
import { Badge, StatusPill } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useCommandPalette } from "@/context/CommandPaletteContext";
import { fetchApiHealth } from "@/services/apiClient";

const FOUNDATION_MODULES = [
  {
    id: "core-api",
    module: "FastAPI Modular Monolith & Alembic",
    phase: "Phase 1",
    status: "Active",
    tone: "success",
  },
  {
    id: "design-system",
    module: "Next.js Design System & AppShell",
    phase: "Phase 1",
    status: "Active",
    tone: "success",
  },
  {
    id: "auth-mfa",
    module: "Authentication, Organizations & TOTP MFA",
    phase: "Phase 2",
    status: "Planned",
    tone: "neutral",
  },
  {
    id: "rbac-rls",
    module: "Configurable RBAC & PostgreSQL RLS",
    phase: "Phase 3",
    status: "Planned",
    tone: "neutral",
  },
  {
    id: "contracts-lifecycle",
    module: "Counterparties & Flexible Contract Lifecycle",
    phase: "Phase 4–5",
    status: "Planned",
    tone: "neutral",
  },
  {
    id: "docs-ai",
    module: "Document Engine, Workflows, Signatures & AI RAG",
    phase: "Phase 6–11",
    status: "Planned",
    tone: "neutral",
  },
];

export default function DashboardPage() {
  const { open: openPalette } = useCommandPalette();
  const { notify } = useToast();
  const [sortDir, setSortDir] = useState("asc");

  const healthQuery = useQuery({
    queryKey: ["api-health"],
    queryFn: fetchApiHealth,
  });

  const sortedRows = [...FOUNDATION_MODULES].sort((a, b) =>
    sortDir === "asc"
      ? a.phase.localeCompare(b.phase)
      : b.phase.localeCompare(a.phase)
  );

  const columns = [
    { key: "module", header: "Platform Module" },
    {
      key: "phase",
      header: "Roadmap Phase",
      sortable: true,
      cellClassName: "font-mono-meta text-xs text-[var(--text-secondary)]",
    },
    {
      key: "status",
      header: "Status",
      render: (row) => <StatusPill status={row.status} tone={row.tone} />,
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace Foundation
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Phase 1 infrastructure, design system, and backend runtime status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={openPalette}>
            <Sparkles className="h-3.5 w-3.5" />
            Command Palette (Ctrl+K)
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={healthQuery.isFetching}
            onClick={async () => {
              const res = await healthQuery.refetch();
              notify({
                title: res.isError
                  ? "Backend API unreachable"
                  : "Backend API healthy",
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
                {healthQuery.data.capabilities?.celery_workers
                  ? "enabled"
                  : "light-drain"}
              </div>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3">
              <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                OCR / Heavy Docs
              </div>
              <div className="mt-1 font-mono-meta text-sm font-medium">
                {healthQuery.data.capabilities?.heavy_doc_processing
                  ? "enabled"
                  : "capped"}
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
        ) : healthQuery.isError ? (
          <p className="mt-3 text-xs text-[var(--status-danger)]">
            {healthQuery.error?.message || "Could not connect to FastAPI API."}
          </p>
        ) : null}
      </section>

      <Tabs defaultValue="modules">
        <TabsList>
          <TabsTrigger value="modules">Module Readiness</TabsTrigger>
          <TabsTrigger value="shortcuts">Keyboard Shortcuts</TabsTrigger>
        </TabsList>

        <TabsContent value="modules" className="mt-4">
          <DataTable
            columns={columns}
            rows={sortedRows}
            sortBy="phase"
            sortDir={sortDir}
            onSort={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          />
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
