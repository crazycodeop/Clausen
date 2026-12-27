"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Col, Row, Select } from "antd";
import { Download } from "lucide-react";
import { DataTable } from "@/components/data-table";
import { FormField } from "@/components/form-field";
import { PageHeader } from "@/components/page-header";
import { useToast } from "@/components/toast-provider";
import { useAuth } from "@/context/AuthContext";
import { apiRequest } from "@/services/apiClient";

export default function ReportsPage() {
  const queryClient = useQueryClient();
  const { notify } = useToast();
  const { isAuthenticated, activeOrganizationId } = useAuth();
  const [reportType, setReportType] = useState("contracts_portfolio");
  const [exportFormat, setExportFormat] = useState("csv");

  const analyticsQuery = useQuery({
    queryKey: ["analytics-dashboard", activeOrganizationId],
    queryFn: () => apiRequest("/analytics/dashboard"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  const exportsQuery = useQuery({
    queryKey: ["report-exports", activeOrganizationId],
    queryFn: () => apiRequest("/reports/exports"),
    enabled: isAuthenticated && Boolean(activeOrganizationId),
  });

  async function handleExport(e) {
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
      notify({ title: "Report export generated", tone: "success" });
    } catch (err) {
      notify({ title: "Export failed", description: err.message, tone: "danger" });
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <PageHeader
        title="Reports"
        subtitle="Generate CSV or PDF exports and monitor team contract workload."
      />

      <Card>
        <form onSubmit={handleExport}>
          <Row gutter={[12, 12]} align="bottom">
            <Col xs={24} md={10}>
              <FormField label="Dataset" htmlFor="rep-ds">
                <Select
                  id="rep-ds"
                  style={{ width: "100%" }}
                  value={reportType}
                  onChange={setReportType}
                  options={[
                    { value: "contracts_portfolio", label: "Contracts Portfolio" },
                    { value: "obligations_tracker", label: "Obligations Tracker" },
                    { value: "audit_summary", label: "Audit Events Summary" },
                  ]}
                />
              </FormField>
            </Col>
            <Col xs={24} md={8}>
              <FormField label="Format" htmlFor="rep-fmt">
                <Select
                  id="rep-fmt"
                  style={{ width: "100%" }}
                  value={exportFormat}
                  onChange={setExportFormat}
                  options={[
                    { value: "csv", label: "CSV" },
                    { value: "pdf", label: "PDF" },
                  ]}
                />
              </FormField>
            </Col>
            <Col xs={24} md={6}>
              <Button type="primary" htmlType="submit" block>
                Generate Report
              </Button>
            </Col>
          </Row>
        </form>
      </Card>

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
          emptyTitle="No active team members"
        />
      </div>

      <div>
        <h2 style={{ fontSize: 14, fontWeight: 600, margin: "0 0 10px" }}>
          Exports
        </h2>
        <DataTable
          columns={[
            { key: "report_type", header: "Report" },
            { key: "export_format", header: "Format" },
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
