"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Filter, Shield, Trash2 } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
      queryClient.invalidateQueries({ queryKey: ["report-exports"] });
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
      queryClient.invalidateQueries({ queryKey: ["saved-filters"] });
      notify({ title: "Saved filter created", tone: "success" });
    } catch (err) {
      notify({ title: "Could not save filter", description: err.message, tone: "danger" });
    }
  }

  async function handleDeleteFilter(id) {
    await apiRequest(`/reports/saved-filters/${id}`, { method: "DELETE" });
    queryClient.invalidateQueries({ queryKey: ["saved-filters"] });
  }

  return (
    <div className="w-full space-y-6">
      <PageHeader
        eyebrow="Reporting & Compliance"
        title="Exports, Saved Views & Audit Logs"
        description="Generate CSV and PDF portfolio reports and inspect the immutable append-only audit trail."
      />

      <Tabs defaultValue="exports">
        <div className="border-b border-border">
          <TabsList variant="line" className="h-10">
            <TabsTrigger value="exports">
              <FileSpreadsheet className="size-3.5" />
              Report Exports
            </TabsTrigger>
            <TabsTrigger value="filters">
              <Filter className="size-3.5" />
              Saved Filters
            </TabsTrigger>
            <TabsTrigger value="audit">
              <Shield className="size-3.5" />
              Audit Trail
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="exports" className="mt-4 space-y-5">
          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form onSubmit={handleGenerateExport} className="grid gap-4 sm:grid-cols-3">
                <FormField label="Dataset" htmlFor="report-dataset">
                  <NativeSelect
                    id="report-dataset"
                    className="w-full"
                    value={reportType}
                    onChange={(e) => setReportType(e.target.value)}
                  >
                    <NativeSelectOption value="contracts_portfolio">
                      Contracts Portfolio
                    </NativeSelectOption>
                    <NativeSelectOption value="obligations_tracker">
                      Obligations Tracker
                    </NativeSelectOption>
                    <NativeSelectOption value="audit_summary">
                      Audit Events Summary
                    </NativeSelectOption>
                  </NativeSelect>
                </FormField>
                <FormField label="Format" htmlFor="report-format">
                  <NativeSelect
                    id="report-format"
                    className="w-full"
                    value={exportFormat}
                    onChange={(e) => setExportFormat(e.target.value)}
                  >
                    <NativeSelectOption value="csv">CSV Spreadsheet</NativeSelectOption>
                    <NativeSelectOption value="pdf">PDF Summary</NativeSelectOption>
                  </NativeSelect>
                </FormField>
                <div className="flex items-end">
                  <Button type="submit" className="w-full">
                    Generate Report
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <DataTable
            paginated
            pageSize={15}
            columns={[
              { key: "report_type", header: "Report", cellClassName: "font-mono-meta text-xs" },
              {
                key: "export_format",
                header: "Format",
                render: (r) => (
                  <StatusBadge tone="neutral">{r.export_format.toUpperCase()}</StatusBadge>
                ),
              },
              { key: "created_at", header: "Generated", cellClassName: "font-mono-meta text-xs" },
              {
                key: "download",
                header: "File",
                align: "right",
                render: (r) =>
                  r.download_url ? (
                    <Button asChild variant="ghost" size="xs">
                      <a href={r.download_url} target="_blank" rel="noreferrer">
                        <Download className="size-3.5" />
                        Download
                      </a>
                    </Button>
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
          <Card className="py-5 shadow-[var(--shadow-sm)]">
            <CardContent className="px-5">
              <form onSubmit={handleCreateFilter} className="grid gap-3 sm:grid-cols-3">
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
            </CardContent>
          </Card>

          <DataTable
            columns={[
              { key: "name", header: "Filter Name" },
              { key: "entity_type", header: "Scope" },
              {
                key: "filter_definition",
                header: "Criteria",
                render: (f) => (
                  <span className="font-mono-meta text-xs text-muted-foreground">
                    {f.filter_definition?.q || "All records"}
                  </span>
                ),
              },
              {
                key: "actions",
                header: "",
                align: "right",
                render: (f) => (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Delete saved filter"
                    onClick={() => handleDeleteFilter(f.id)}
                  >
                    <Trash2 className="size-3.5 text-destructive" />
                  </Button>
                ),
              },
            ]}
            rows={savedFiltersQuery.data || []}
            emptyTitle="No saved filters yet"
          />
        </TabsContent>

        <TabsContent value="audit" className="mt-4 space-y-4">
          <DataTable
            paginated
            pageSize={20}
            toolbarLeft={
              <Input
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                placeholder="Filter by action (e.g. contract.created)..."
                className="h-8 max-w-sm text-xs"
              />
            }
            columns={[
              {
                key: "action",
                header: "Action",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
              { key: "resource_type", header: "Resource", sortable: true },
              { key: "actor_type", header: "Actor", sortable: true },
              {
                key: "created_at",
                header: "Timestamp",
                sortable: true,
                cellClassName: "font-mono-meta text-xs",
              },
            ]}
            rows={auditLogsQuery.data?.items || []}
            emptyTitle="No matching audit events"
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
