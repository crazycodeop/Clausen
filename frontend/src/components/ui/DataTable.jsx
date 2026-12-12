"use client";

import { ArrowDown, ArrowUp, Inbox } from "lucide-react";
import { cn } from "@/utils/cn";

export function DataTable({
  columns,
  rows = [],
  rowKey = (row) => row.id,
  loading = false,
  skeletonCount = 5,
  sortBy = null,
  sortDir = "asc",
  onSort,
  onRowClick,
  emptyTitle = "No records found",
  emptyDescription = "Adjust your filters or create a new entry to get started.",
  emptyAction = null,
}) {
  if (!loading && rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]">
          <Inbox className="h-5 w-5" />
        </div>
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">
          {emptyTitle}
        </h3>
        <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
          {emptyDescription}
        </p>
        {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]">
            {columns.map((col) => {
              const isSorted = sortBy === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    "px-3.5 py-2.5 text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]",
                    col.align === "right" && "text-right",
                    col.className
                  )}
                >
                  {col.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(col.key)}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <span>{col.header}</span>
                      {isSorted ? (
                        sortDir === "asc" ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : (
                          <ArrowDown className="h-3 w-3" />
                        )
                      ) : null}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {loading
            ? Array.from({ length: skeletonCount }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  {columns.map((col) => (
                    <td key={col.key} className="px-3.5 py-3">
                      <div className="h-4 w-3/4 animate-pulse rounded bg-[var(--bg-surface-elevated)]" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn(
                    "transition-colors hover:bg-[var(--bg-surface-elevated)]",
                    onRowClick && "cursor-pointer"
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        "px-3.5 py-2.5 text-sm text-[var(--text-primary)]",
                        col.align === "right" && "text-right",
                        col.cellClassName
                      )}
                    >
                      {col.render ? col.render(row) : row[col.key]}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
