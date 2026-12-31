"use client";

import { useMemo, useState } from "react";
import { Input, Table } from "antd";
import { Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export function DataTable({
  columns = [],
  rows = [],
  loading = false,
  searchable = false,
  searchPlaceholder = "Search...",
  paginated = false,
  pageSize = 15,
  selectable = false,
  bulkActions = null,
  toolbarLeft = null,
  toolbarRight = null,
  showFooterSummary = false,
  emptyTitle = "No records found",
  emptyDescription = "",
  emptyAction = null,
  rowKey = (row, idx) => row?.id ?? idx,
}) {
  const [query, setQuery] = useState("");
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);

  const filteredRows = useMemo(() => {
    if (!searchable || !query.trim()) return rows;
    const term = query.trim().toLowerCase();
    return rows.filter((row) =>
      Object.values(row || {}).some((val) =>
        String(val ?? "").toLowerCase().includes(term)
      )
    );
  }, [rows, searchable, query]);

  const getKey = (row, idx) => String(rowKey(row, idx));

  const keyedRows = useMemo(
    () =>
      filteredRows.map((r, idx) => ({
        ...r,
        __cl_row_key: getKey(r, idx),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredRows]
  );

  const selectedRows = useMemo(
    () => rows.filter((r, i) => selectedRowKeys.includes(getKey(r, i))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, selectedRowKeys]
  );

  const antColumns = useMemo(
    () =>
      columns.map((col) => ({
        key: col.key,
        dataIndex: col.key,
        title: col.header,
        width: col.width || undefined,
        align: col.align === "right" ? "right" : col.align === "center" ? "center" : "left",
        className: col.cellClassName || undefined,
        sorter: col.sortable
          ? (a, b) => {
              const av = col.sortValue ? col.sortValue(a) : a?.[col.key];
              const bv = col.sortValue ? col.sortValue(b) : b?.[col.key];
              if (typeof av === "number" && typeof bv === "number") return av - bv;
              return String(av ?? "").localeCompare(String(bv ?? ""));
            }
          : undefined,
        render: col.render ? (_, record) => col.render(record) : (val) => val ?? "—",
      })),
    [columns]
  );

  const showToolbar =
    searchable || toolbarLeft || toolbarRight || (selectable && selectedRows.length > 0);

  return (
    <div className="cl-panel">
      {showToolbar ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            padding: "11px 16px",
            borderBottom: "1px solid var(--cl-border-subtle)",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              flex: "1 1 260px",
              minWidth: 0,
            }}
          >
            {toolbarLeft}
          </div>

          <div
            className="cl-dt-toolbar-right"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
              flex: "1 1 200px",
              justifyContent: "flex-end",
              minWidth: 0,
            }}
          >
            {toolbarRight}
            {searchable ? (
              <Input
                allowClear
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                prefix={<Search size={14} style={{ color: "var(--cl-text-muted)" }} />}
                className="cl-dt-search"
                style={{ width: "100%", maxWidth: 260, minWidth: 160 }}
              />
            ) : null}
            {selectable && selectedRows.length > 0 && bulkActions ? (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  paddingLeft: 10,
                  borderLeft: "1px solid var(--cl-border)",
                  fontSize: 12,
                }}
              >
                <span style={{ color: "var(--cl-text-muted)", fontWeight: 500 }}>
                  {selectedRows.length} selected
                </span>
                {bulkActions(selectedRows, () => setSelectedRowKeys([]))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {!loading && keyedRows.length === 0 ? (
        <div style={{ padding: "28px 16px" }}>
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            action={emptyAction}
          />
        </div>
      ) : (
        <Table
          columns={antColumns}
          dataSource={keyedRows}
          loading={loading}
          rowKey="__cl_row_key"
          scroll={{ x: true }}
          size="middle"
          rowSelection={
            selectable
              ? {
                  selectedRowKeys,
                  onChange: (keys) => setSelectedRowKeys(keys.map(String)),
                }
              : undefined
          }
          pagination={
            paginated
              ? {
                  pageSize,
                  showSizeChanger: false,
                  hideOnSinglePage: true,
                  showTotal: (total, range) =>
                    `Showing ${range[0]}–${range[1]} of ${total}`,
                }
              : false
          }
        />
      )}

      {showFooterSummary && (!paginated || filteredRows.length <= pageSize) && filteredRows.length > 0 ? (
        <div className="cl-table-footer">
          <span className="cl-tabular">
            Showing {filteredRows.length} of {filteredRows.length}
          </span>
          <span>Page 1 of 1</span>
        </div>
      ) : null}
    </div>
  );
}
