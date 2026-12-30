"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Col, Input, Row, Select, Space } from "antd";
import { Download, FileSpreadsheet, FileText, RotateCcw, Search } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { formatCurrency } from "@/lib/currency";
import { apiRequest } from "@/services/apiClient";

const DATASET_OPTIONS = [
  { value: "contracts_portfolio", label: "Contracts Portfolio" },
  { value: "expiring_renewals", label: "Upcoming Renewals & Expiries" },
  { value: "approval_turnaround", label: "Approval & Review Turnaround" },
  { value: "execution_signing", label: "Execution & Signing Status" },
  { value: "obligations_tracker", label: "Obligations Tracker" },
  { value: "team_workload", label: "Team Workload" },
  { value: "stopped_rejected", label: "Stopped, Rejected & Returned" },
  { value: "audit_summary", label: "Audit Events Summary" },
];

const STAGE_OPTIONS = [
  { value: "", label: "All stages" },
  { value: "Draft", label: "Draft" },
  { value: "Under Review", label: "Under Review" },
  { value: "Reviewed", label: "Reviewed" },
  { value: "Under Approval", label: "Under Approval" },
  { value: "Approved", label: "Approved" },
  { value: "Returned", label: "Returned" },
  { value: "Rejected", label: "Rejected" },
  { value: "Under Execution", label: "Under Execution" },
  { value: "Executed", label: "Executed" },
  { value: "Stopped", label: "Stopped" },
];

const FORMAT_OPTIONS = [
  { value: "xlsx", label: "Excel (.xlsx) — Multi-sheet + Chart" },
  { value: "pdf", label: "PDF (.pdf) — Executive Report" },
  { value: "csv", label: "CSV (.csv) — Raw Data" },
];

function formatBytes(bytes) {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function ReportsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();

  const [reportType, setReportType] = useState("contracts_portfolio");
  const [exportFormat, setExportFormat] = useState("xlsx");
  const [stage, setStage] = useState("");
  const [counterpartyId, setCounterpartyId] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchText, setSearchText] = useState("");
  const [exporting, setExporting] = useState(false);

  const activeFilters = useMemo(() => {
    const f = {};
    if (stage) f.stage = stage;
    if (counterpartyId) f.counterparty_id = counterpartyId;
    if (dateFrom) f.date_from = dateFrom;
    if (dateTo) f.date_to = dateTo;
    if (searchText.trim()) f.q = searchText.trim();
    return f;
  }, [stage, counterpartyId, dateFrom, dateTo, searchText]);

  const analyticsQuery = useQuery({
    queryKey: ["analytics-dashboard", activeOrganizationId],
    queryFn: () => apiRequest("/analytics/dashboard"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const orgsQuery = useQuery({
    queryKey: ["counterparties-options", activeOrganizationId],
    queryFn: () => apiRequest("/counterparties?page_size=100"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const exportsQuery = useQuery({
    queryKey: ["report-exports", activeOrganizationId],
    queryFn: () => apiRequest("/reports/exports"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const summary = analyticsQuery.data?.summary || {};

  function resetFilters() {
    setStage("");
    setCounterpartyId("");
    setDateFrom("");
    setDateTo("");
    setSearchText("");
  }

  async function handleExport(e) {
    if (e?.preventDefault) e.preventDefault();
    setExporting(true);
    try {
      const created = await apiRequest("/reports/export", {
        method: "POST",
        body: JSON.stringify({
          report_type: reportType,
          export_format: exportFormat,
          filters: activeFilters,
        }),
      });
      queryClient.invalidateQueries({ queryKey: ["report-exports"] });
      notify({
        title: `${created.dataset_label} (${exportFormat.toUpperCase()}) generated`,
        tone: "success",
      });
      if (created?.download_url) {
        window.open(created.download_url, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      notify({ title: "Export failed", description: err.message, tone: "danger" });
    } finally {
      setExporting(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
      <PageHeader
        title="Reports"
        subtitle="Dynamic CLM analytics with live preview and Excel, PDF, or CSV exports."
      />

      {/* Live Portfolio KPI Strip */}
      <div className="cl-kpi-strip">
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Total contracts</span>
          <span className="cl-kpi-value">{summary.total_contracts ?? 0}</span>
          <span className="cl-kpi-meta">{summary.executed_count ?? 0} executed</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Portfolio value</span>
          <span className="cl-kpi-value">
            {formatCurrency(summary.total_portfolio_value || 0, "INR")}
          </span>
          <span className="cl-kpi-meta">Across all active records</span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Pending approvals</span>
          <span className="cl-kpi-value">{summary.pending_approvals ?? 0}</span>
          <span className="cl-kpi-meta">
            Avg turnaround {summary.avg_approval_turnaround_hours ?? 0} hrs
          </span>
        </div>
        <div className="cl-kpi-cell">
          <span className="cl-kpi-label">Expiring in 30 days</span>
          <span className="cl-kpi-value">{summary.expiring_30d ?? 0}</span>
          <span className="cl-kpi-meta">
            {summary.overdue_obligations ?? 0} overdue obligations
          </span>
        </div>
      </div>

      {/* Report Builder & Dynamic Filters */}
      <Card styles={{ body: { padding: 18 } }}>
        <form onSubmit={handleExport} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <Row gutter={[12, 12]} align="bottom">
            <Col xs={24} md={9}>
              <FormField label="Report Dataset" htmlFor="rep-ds">
                <Select
                  id="rep-ds"
                  style={{ width: "100%" }}
                  value={reportType}
                  onChange={setReportType}
                  options={DATASET_OPTIONS}
                />
              </FormField>
            </Col>
            <Col xs={24} md={9}>
              <FormField label="Export Format" htmlFor="rep-fmt">
                <Select
                  id="rep-fmt"
                  style={{ width: "100%" }}
                  value={exportFormat}
                  onChange={setExportFormat}
                  options={FORMAT_OPTIONS}
                />
              </FormField>
            </Col>
            <Col xs={24} md={6}>
              <Button
                type="primary"
                htmlType="submit"
                loading={exporting}
                block
                icon={
                  exportFormat === "xlsx" ? (
                    <FileSpreadsheet size={14} />
                  ) : (
                    <FileText size={14} />
                  )
                }
              >
                Generate &amp; Download
              </Button>
            </Col>
          </Row>

          <Row gutter={[12, 12]} align="bottom">
            <Col xs={24} sm={12} md={5}>
              <FormField label="Stage" htmlFor="rep-stage">
                <Select
                  id="rep-stage"
                  style={{ width: "100%" }}
                  value={stage}
                  onChange={setStage}
                  options={STAGE_OPTIONS}
                />
              </FormField>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <FormField label="Organization" htmlFor="rep-org">
                <Select
                  id="rep-org"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="All organizations"
                  style={{ width: "100%" }}
                  value={counterpartyId || undefined}
                  onChange={(v) => setCounterpartyId(v || "")}
                  options={(orgsQuery.data?.items || []).map((o) => ({
                    value: o.id,
                    label: o.legal_name,
                  }))}
                />
              </FormField>
            </Col>
            <Col xs={12} md={4}>
              <FormField label="From Date" htmlFor="rep-from">
                <Input
                  id="rep-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </FormField>
            </Col>
            <Col xs={12} md={4}>
              <FormField label="To Date" htmlFor="rep-to">
                <Input
                  id="rep-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </FormField>
            </Col>
            <Col xs={24} md={5}>
              <Space.Compact style={{ width: "100%" }}>
                <Input
                  placeholder="Search..."
                  prefix={<Search size={13} style={{ color: "var(--cl-text-muted)" }} />}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
                <Button
                  icon={<RotateCcw size={13} />}
                  title="Reset filters"
                  onClick={resetFilters}
                />
              </Space.Compact>
            </Col>
          </Row>
        </form>
      </Card>

      {/* Team Workload */}
      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Team Workload
        </h2>
        <DataTable
          columns={[
            { key: "full_name", header: "Member" },
            { key: "owned_contracts", header: "Owned Contracts", align: "right" },
            { key: "pending_approvals", header: "Pending Approvals", align: "right" },
            { key: "open_tasks", header: "Open Tasks", align: "right" },
          ]}
          rows={analyticsQuery.data?.team_workload || []}
          rowKey={(r, idx) => r.user_id ?? r.full_name ?? idx}
          emptyTitle="No active team members"
        />
      </div>

      {/* Exports History */}
      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Export History
        </h2>
        <DataTable
          columns={[
            {
              key: "dataset_label",
              header: "Report",
              render: (r) => (
                <div>
                  <div style={{ fontWeight: 500, fontSize: 13 }}>
                    {r.dataset_label || r.report_type}
                  </div>
                  {r.filters_summary ? (
                    <div style={{ fontSize: 11.5, color: "var(--cl-text-muted)" }}>
                      {r.filters_summary}
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              key: "export_format",
              header: "Format",
              render: (r) => (
                <StatusBadge
                  tone={
                    r.export_format === "xlsx"
                      ? "success"
                      : r.export_format === "pdf"
                        ? "info"
                        : "neutral"
                  }
                >
                  {String(r.export_format || "").toUpperCase()}
                </StatusBadge>
              ),
            },
            {
              key: "file_size_bytes",
              header: "Size",
              align: "right",
              render: (r) => (
                <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                  {formatBytes(r.file_size_bytes)}
                </span>
              ),
            },
            {
              key: "created_at",
              header: "Generated",
              render: (r) => (
                <span className="font-mono-meta" style={{ color: "var(--cl-text-muted)" }}>
                  {r.created_at ? new Date(r.created_at).toLocaleString() : "—"}
                </span>
              ),
            },
            {
              key: "download",
              header: "",
              align: "right",
              render: (r) =>
                r.download_url ? (
                  <Button
                    size="small"
                    href={r.download_url}
                    target="_blank"
                    icon={<Download size={13} />}
                  >
                    Download
                  </Button>
                ) : (
                  "—"
                ),
            },
          ]}
          rows={exportsQuery.data || []}
          emptyTitle="No exports yet"
        />
      </div>
    </div>
  );
}
