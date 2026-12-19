"use client";

import { useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Inbox,
  Search,
} from "lucide-react";
import { EmptyStateIcon } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export function DataTable({
  columns = [],
  rows = [],
  rowKey = (row, index) => row?.id ?? String(index),
  loading = false,
  skeletonCount = 5,
  sortBy = null,
  sortDir = "asc",
  onSort,
  onRowClick,
  searchable = false,
  searchPlaceholder = "Filter table...",
  columnToggle = false,
  paginated = false,
  pageSize = 15,
  selectable = false,
  bulkActions = null,
  toolbarLeft = null,
  toolbarRight = null,
  emptyTitle = "No records found",
  emptyDescription = "Adjust your filters or create a new entry to get started.",
  emptyAction = null,
  className,
}) {
  const [globalFilter, setGlobalFilter] = useState("");
  const [sorting, setSorting] = useState([]);
  const [columnVisibility, setColumnVisibility] = useState({});
  const [rowSelection, setRowSelection] = useState({});

  const tanstackColumns = useMemo(() => {
    const mapped = columns.map((col) => ({
      id: col.key,
      accessorFn: (row) => (col.sortValue ? col.sortValue(row) : row?.[col.key]),
      header: col.header,
      enableSorting: Boolean(col.sortable),
      enableHiding: col.hideable !== false,
      meta: col,
      cell: ({ row }) =>
        col.render ? col.render(row.original) : row.original?.[col.key],
    }));

    if (!selectable) return mapped;

    return [
      {
        id: "__select__",
        enableSorting: false,
        enableHiding: false,
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all rows"
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && "indeterminate")
            }
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(Boolean(value))}
          />
        ),
        cell: ({ row }) => (
          <div onClick={(e) => e.stopPropagation()} className="flex items-center">
            <Checkbox
              aria-label="Select row"
              checked={row.getIsSelected()}
              onCheckedChange={(value) => row.toggleSelected(Boolean(value))}
            />
          </div>
        ),
        meta: { className: "w-10 pr-0", cellClassName: "w-10 pr-0" },
      },
      ...mapped,
    ];
  }, [columns, selectable]);

  const table = useReactTable({
    data: rows,
    columns: tanstackColumns,
    getRowId: (row, idx) => String(rowKey(row, idx)),
    state: {
      globalFilter,
      sorting: onSort ? [] : sorting,
      columnVisibility,
      rowSelection,
    },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: onSort ? undefined : getSortedRowModel(),
    getPaginationRowModel: paginated ? getPaginationRowModel() : undefined,
    initialState: {
      pagination: {
        pageSize,
      },
    },
  });

  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const visibleRows = table.getRowModel().rows;
  const showToolbar =
    searchable ||
    columnToggle ||
    Boolean(toolbarLeft) ||
    Boolean(toolbarRight) ||
    (selectable && selectedRows.length > 0);

  if (!loading && rows.length === 0 && !showToolbar) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[8px] border border-border bg-card px-6 py-12 text-center">
        <EmptyStateIcon icon={Inbox} />
        <h3 className="text-[13.5px] font-medium text-foreground">{emptyTitle}</h3>
        <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {emptyDescription}
        </p>
        {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)}>
      {showToolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {searchable ? (
              <div className="relative w-full max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={globalFilter}
                  onChange={(e) => setGlobalFilter(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            ) : null}
            {toolbarLeft}
            {selectable && selectedRows.length > 0 ? (
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/70 px-2.5 py-1 text-xs">
                <span className="font-medium text-foreground tabular-nums">
                  {selectedRows.length} selected
                </span>
                {bulkActions ? bulkActions(selectedRows, () => setRowSelection({})) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            {toolbarRight}
            {columnToggle ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Columns3 className="size-3.5" />
                    Columns
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {table
                    .getAllLeafColumns()
                    .filter((column) => column.getCanHide())
                    .map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.id}
                        checked={column.getIsVisible()}
                        onCheckedChange={(value) => column.toggleVisibility(Boolean(value))}
                      >
                        {typeof column.columnDef.header === "string"
                          ? column.columnDef.header
                          : column.id}
                      </DropdownMenuCheckboxItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      ) : null}

      {!loading && visibleRows.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[8px] border border-border bg-card px-6 py-12 text-center">
          <EmptyStateIcon icon={Inbox} />
          <h3 className="text-[13.5px] font-medium text-foreground">{emptyTitle}</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {emptyDescription}
          </p>
          {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[8px] border border-border bg-card shadow-[var(--shadow-xs)]">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow
                  key={headerGroup.id}
                  className="bg-secondary/65 hover:bg-secondary/65"
                >
                  {headerGroup.headers.map((header) => {
                    const colMeta = header.column.columnDef.meta || {};
                    const isControlledSorted = sortBy === header.column.id;
                    const clientSortState = header.column.getIsSorted();
                    const activeSortDir = onSort
                      ? isControlledSorted
                        ? sortDir
                        : null
                      : clientSortState || null;

                    return (
                      <TableHead
                        key={header.id}
                        className={cn(
                          "h-10 px-4 text-[11px] font-semibold uppercase tracking-[0.045em] text-muted-foreground whitespace-nowrap",
                          colMeta.align === "right" && "text-right",
                          colMeta.className
                        )}
                      >
                        {header.isPlaceholder ? null : header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (onSort) {
                                onSort(header.column.id);
                              } else {
                                header.column.toggleSorting(
                                  header.column.getIsSorted() === "asc"
                                );
                              }
                            }}
                            className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
                          >
                            <span>
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext()
                              )}
                            </span>
                            {activeSortDir === "asc" ? (
                              <ArrowUp className="size-3 text-foreground" />
                            ) : activeSortDir === "desc" ? (
                              <ArrowDown className="size-3 text-foreground" />
                            ) : (
                              <ArrowUpDown className="size-3 opacity-40" />
                            )}
                          </button>
                        ) : (
                          flexRender(
                            header.column.columnDef.header,
                            header.getContext()
                          )
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {loading
                ? Array.from({ length: skeletonCount }).map((_, idx) => (
                    <TableRow key={`skeleton-${idx}`} className="hover:bg-transparent">
                      {table.getVisibleLeafColumns().map((col) => (
                        <TableCell key={col.id} className="px-4 py-3">
                          <Skeleton className="h-4 w-3/4" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : visibleRows.map((row) => (
                    <TableRow
                      key={row.id}
                      data-state={row.getIsSelected() ? "selected" : undefined}
                      onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                      className={cn(
                        "transition-colors hover:bg-background/90 data-[state=selected]:bg-brand-accent-muted/70",
                        onRowClick && "cursor-pointer"
                      )}
                    >
                      {row.getVisibleCells().map((cell) => {
                        const colMeta = cell.column.columnDef.meta || {};
                        return (
                          <TableCell
                            key={cell.id}
                            className={cn(
                              "px-4 py-2.5 text-[13px] text-foreground",
                              colMeta.align === "right" && "text-right",
                              colMeta.cellClassName
                            )}
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext()
                            )}
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        </div>
      )}

      {paginated && table.getPageCount() > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <div>
            Showing{" "}
            <span className="font-mono-meta font-medium text-foreground">
              {table.getState().pagination.pageIndex * table.getState().pagination.pageSize + 1}
            </span>
            –
            <span className="font-mono-meta font-medium text-foreground">
              {Math.min(
                (table.getState().pagination.pageIndex + 1) *
                  table.getState().pagination.pageSize,
                table.getFilteredRowModel().rows.length
              )}
            </span>{" "}
            of{" "}
            <span className="font-mono-meta font-medium text-foreground">
              {table.getFilteredRowModel().rows.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanPreviousPage()}
              onClick={() => table.previousPage()}
            >
              <ChevronLeft className="size-3.5" />
              Prev
            </Button>
            <span className="px-2 font-mono-meta text-xs text-foreground">
              {table.getState().pagination.pageIndex + 1} / {table.getPageCount()}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!table.getCanNextPage()}
              onClick={() => table.nextPage()}
            >
              Next
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
