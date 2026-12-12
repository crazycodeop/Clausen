"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Filter, Shield, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/Toast";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ReportsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [reportType, setReportType] = useState("contracts_portfolio");
  const [exportFormat, setExportFormat] = useState("csv");
  const [filterName, setFilterName] = useState("");
  const [filterQuery, setFilterQuery] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");

  const exportsQuery = useQuery({
    queryKey: ["report-exports", activeOrganizationId],
    queryFn: () => apiRequest("/reports/exports"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const savedFiltersQuery = useQuery({
    queryKey: ["saved-filters", activeOrganizationId],
    queryFn: () => apiRequest("/reports/saved-filters"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const auditLogsQuery = useQuery({
    queryKey: ["audit-logs", activeOrganizationId, auditActionFilter],
    queryFn: () =>
      apiRequest(
        `/audit-logs?limit=50${
          auditActionFilter.trim() ? `&action=${encodeURIComponent(auditActionFilter.trim())}` : ""
        }`
      ),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleGenerateExport(e) {
    e.preventDefault();
    try {
      await apiRequest("/reports/export", {
        method: "POST",
        body: JSON.stringify({
          report_type: reportType,
          export_format: exportFormat,
          filters: {},
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["report-exports", activeOrganizationId] });
      notify({ title: "Report export ready for download", tone: "success" });
    } catch (err) {
      notify({ title: "Export failed", description: err.message, tone: "danger" });
    }
  }

  async function handleCreateFilter(e) {
    e.preventDefault();
    if (!filterName.trim()) return;
    try {
      await apiRequest("/reports/saved-filters", {
        method: "POST",
        body: JSON.stringify({
          name: filterName.trim(),
          entity_type: "contract",
          filter_definition: { q: filterQuery.trim() },
          is_shared: true,
        }),
      });
      setFilterName("");
      setFilterQuery("");
      queryClient.invalidateQueries({ queryKey: ["saved-filters", activeOrganizationId] });
      notify({ title: "Saved filter created", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save filter", description: err.message, tone: "danger" });
    }
  }

  async function handleDeleteFilter(id) {
    await apiRequest(`/reports/saved-filters/${id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["saved-filters", activeOrganizationId] });
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border-subtle)] pb-4">
        <p className="font-mono-meta text-xs uppercase tracking-wider text-[var(--text-muted)]">
          Reporting & Compliance
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
          Exports, Saved Views & Audit Logs
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Generate CSV/PDF portfolio reports and inspect the immutable append-only audit trail.
        </p>
      </div>

      <Tabs defaultValue="exports">
        <TabsList>
          <TabsTrigger value="exports">
            <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
            Report Exports
          </TabsTrigger>
          <TabsTrigger value="filters">
            <Filter className="mr-1.5 h-3.5 w-3.5" />
            Saved Filters
          </TabsTrigger>
          <TabsTrigger value="audit">
            <Shield className="mr-1.5 h-3.5 w-3.5" />
            Audit Trail
          </TabsTrigger>
        </TabsList>

        <TabsContent value="exports" className="mt-4 space-y-5">
          <form
            onSubmit={handleGenerateExport}
            className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-3"
          >
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Dataset</label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
              >
                <option value="contracts_portfolio">Contracts Portfolio</option>
                <option value="obligations_tracker">Obligations Tracker</option>
                <option value="audit_summary">Audit Events Summary</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-muted)]">Format</label>
              <select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-sm"
              >
                <option value="csv">CSV Spreadsheet</option>
                <option value="pdf">PDF Summary</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full">
                Generate Report
              </Button>
            </div>
          </form>

          <DataTable
            columns={[
              { key: "report_type", header: "Report", cellClassName: "font-mono-meta text-xs" },
              {
                key: "export_format",
                header: "Format",
                render: (r) => <Badge tone="neutral">{r.export_format.toUpperCase()}</Badge>,
              },
              { key: "created_at", header: "Generated", cellClassName: "font-mono-meta text-xs" },
              {
                key: "download",
                header: "File",
                render: (r) =>
                  r.download_url ? (
                    <a
                      href={r.download_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>
                  ) : (
                    "—"
                  ),
              },
            ]}
            rows={exportsQuery.data || []}
            emptyTitle="No exports generated yet"
          />
        </TabsContent>

        <TabsContent value="filters" className="mt-4 space-y-5">
          <form
            onSubmit={handleCreateFilter}
            className="grid gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:grid-cols-3"
          >
            <Input
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              placeholder="View name (e.g. High-Value MSAs)"
              required
            />
            <Input
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search keyword criteria"
            />
            <Button type="submit">Save Shared Filter</Button>
          </form>

          <DataTable
            columns={[
              { key: "name", header: "Filter Name" },
              { key: "entity_type", header: "Scope" },
              {
                key: "filter_definition",
                header: "Definition",
                render: (f) => (
                  <code className="font-mono-meta text-xs">
                    {JSON.stringify(f.filter_definition)}
                  </code>
                ),
              },
              {
                key: "actions",
                header: "Actions",
                render: (f) => (
                  <Button size="sm" variant="ghost" onClick={() => handleDeleteFilter(f.id)}>
                    <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                  </Button>
                ),
              },
            ]}
            rows={savedFiltersQuery.data || []}
            emptyTitle="No saved filters yet"
          />
        </TabsContent>

        <TabsContent value="audit" className="mt-4 space-y-4">
          <div className="flex items-center gap-2">
            <Input
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value)}
              placeholder="Filter by action (e.g. contract.created, auth.login)..."
              className="max-w-sm"
            />
          </div>

          <DataTable
            columns={[
              { key: "action", header: "Action", cellClassName: "font-mono-meta text-xs" },
              { key: "resource_type", header: "Resource" },
              { key: "actor_type", header: "Actor" },
              { key: "created_at", header: "Timestamp", cellClassName: "font-mono-meta text-xs" },
            ]}
            rows={auditLogsQuery.data?.items || []}
            emptyTitle="No matching audit events"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
