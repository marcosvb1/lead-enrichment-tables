import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  History,
  MoreHorizontal,
  Plus,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/client/components/AppShell";
import { ConfirmDialog } from "@/client/components/ConfirmDialog";
import { CopyButton } from "@/client/components/CopyButton";
import { EmptyState } from "@/client/components/EmptyState";
import { BackLink } from "@/client/components/BackLink";
import { PageHeader } from "@/client/components/PageHeader";
import { SimpleSelect } from "@/client/components/SimpleSelect";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Checkbox } from "@/client/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/client/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Spinner } from "@/client/components/ui/spinner";
import { CellSheet } from "@/client/grid/CellSheet";
import { ColumnDialog } from "@/client/grid/ColumnDialog";
import { ImportDialog } from "@/client/grid/ImportDialog";
import { fromWire, isPlain, isRunnable, type GridColumn, type GridRow, type GridTable } from "@/client/grid/types";
import { errorMessage } from "@/client/lib/errors";
import { parseCsv } from "@/lib/csv";
import { STATUS_LABELS, TYPE_LABELS, type CellStatus } from "@/lib/model";
import { applyView } from "@/lib/view";
import {
  addRows,
  deleteColumn,
  deleteRows,
  deleteTable,
  getSourceStatus,
  getTable,
  moveColumn,
  runColumn,
  updateCell,
  updateColumn,
  updateTable,
} from "@/serverFunctions/tables";

export const Route = createFileRoute("/tables/$tableId/")({
  loader: async ({ params }) => {
    const [data, sources] = await Promise.all([getTable({ data: { tableId: params.tableId } }), getSourceStatus()]);
    return { data, sources };
  },
  head: ({ loaderData }) => ({
    meta: [{ title: loaderData?.data.found ? `${loaderData.data.table.name} · Lead Enrichment Tables` : "Lead Enrichment Tables" }],
  }),
  component: TablePage,
});

const PAGE_SIZE = 25;
const NONE = "__none";

function TablePage() {
  const { data, sources } = Route.useLoaderData();
  if (!data.found) {
    return (
      <AppShell>
        <PageHeader title="Table not found" backLink={<BackLink to="/">Tables</BackLink>} />
        <div data-testid="table-not-found">
          <EmptyState kind="error" title="This table doesn't exist or isn't shared with you." />
        </div>
      </AppShell>
    );
  }
  return <Grid table={data.table} columns={data.columns.map(fromWire)} rows={data.rows} sources={sources} />;
}

type Dialogs =
  | { kind: "add-column" }
  | { kind: "edit-column"; column: GridColumn }
  | { kind: "rename-column"; column: GridColumn }
  | { kind: "delete-column"; column: GridColumn }
  | { kind: "import"; csv: { name: string; rows: string[][] } }
  | { kind: "delete-rows" }
  | { kind: "rename-table" }
  | { kind: "delete-table" }
  | null;

function Grid({
  table,
  columns,
  rows,
  sources,
}: {
  table: GridTable;
  columns: GridColumn[];
  rows: GridRow[];
  sources: Awaited<ReturnType<typeof getSourceStatus>>;
}) {
  const router = useRouter();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);
  const [sort, setSort] = useState<{ columnId: string; dir: "asc" | "desc" } | null>(null);
  const [filterColumnId, setFilterColumnId] = useState<string>(NONE);
  const [filterValue, setFilterValue] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ rowId: string; columnId: string } | null>(null);
  const [opened, setOpened] = useState<{ rowId: string; columnId: string } | null>(null);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [pending, setPending] = useState(false);

  const visible = columns.filter((c) => !c.hidden);
  const view = {
    filterColumnId: filterColumnId === NONE ? null : filterColumnId,
    filterValue,
    sortColumnId: sort?.columnId ?? null,
    sortDir: sort?.dir ?? null,
  };
  const shown = useMemo(() => {
    const withValues = rows.map((row) => ({
      ...row,
      values: Object.fromEntries(Object.entries(row.cells).map(([k, v]) => [k, v.value])),
    }));
    return applyView(withValues, columns, view);
  }, [rows, columns, view.filterColumnId, view.filterValue, view.sortColumnId, view.sortDir]);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = shown.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selectedIds = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const busy = rows.some((row) => Object.values(row.cells).some((c) => c.status === "queued" || c.status === "running"));
  const needsAi = columns.filter((c) => c.type === "ai" && c.setupNeeded);

  // While cells are queued or running, read the table again every 1.5 seconds.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void router.invalidate(), 1500);
    return () => clearInterval(timer);
  }, [busy, router]);

  async function act(work: () => Promise<unknown>, done?: string) {
    setPending(true);
    try {
      await work();
      await router.invalidate();
      if (done) toast.success(done);
      return true;
    } catch (cause) {
      toast.error(errorMessage(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  function run(column: GridColumn, rowIds: string[] | "all") {
    void act(() => runColumn({ data: { tableId: table.id, columnId: column.id, rowIds } }));
  }

  function exportUrl(current: boolean) {
    const params = new URLSearchParams();
    if (current) {
      params.set("columns", visible.map((c) => c.id).join(","));
      if (view.filterColumnId && filterValue.trim()) {
        params.set("filterColumn", view.filterColumnId);
        params.set("filterValue", filterValue);
      }
      if (sort) {
        params.set("sortColumn", sort.columnId);
        params.set("sortDir", sort.dir);
      }
    }
    const query = params.toString();
    return `/api/tables/${table.id}/export${query ? `?${query}` : ""}`;
  }

  function download(current: boolean) {
    const link = document.createElement("a");
    link.href = exportUrl(current);
    link.download = "";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function readCsv(file: File) {
    const rowsRead = parseCsv(await file.text());
    if (rowsRead.length === 0) {
      toast.error("That file has no rows.");
      return;
    }
    setDialog({ kind: "import", csv: { name: file.name, rows: rowsRead } });
  }

  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));
  const openedColumn = opened && columns.find((c) => c.id === opened.columnId);
  const openedRow = opened && rows.find((r) => r.id === opened.rowId);

  return (
    <AppShell wide>
      <PageHeader
        backLink={<BackLink to="/">Tables</BackLink>}
        title={table.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            {table.kind === "company" ? "Companies" : "People"} · {rows.length === 1 ? "1 row" : `${rows.length} rows`}
            <Badge variant="secondary" data-testid="sharing-badge">
              {table.shared ? "Shared" : "Private"}
            </Badge>
          </span>
        }
        actions={
          <>
            <Button variant="outline" render={<Link to="/tables/$tableId/runs" params={{ tableId: table.id }} />} nativeButton={false} data-testid="runs-link">
              <History data-icon="inline-start" aria-hidden />
              Run history
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" data-testid="export-menu" />}>
                <Download data-icon="inline-start" aria-hidden />
                Export CSV
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => download(false)}>Whole table</DropdownMenuItem>
                <DropdownMenuItem onClick={() => download(true)}>Current view</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {table.canManage ? (
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="Table settings" data-testid="table-settings" />}>
                  <MoreHorizontal aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => setDialog({ kind: "rename-table" })}>Rename</DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() =>
                      void act(
                        () => updateTable({ data: { tableId: table.id, shared: !table.shared } }),
                        table.shared ? "Only you can open this table now." : "Everyone in your organization can open and edit this table.",
                      )
                    }
                  >
                    {table.shared ? "Make private" : "Share with organization"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => setDialog({ kind: "delete-table" })}>
                    Delete table
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      {needsAi.map((column) => (
        <Alert key={column.id} data-testid="ai-setup-alert">
          <AlertDescription>
            {column.name} can't run yet. {column.setupNeeded}
          </AlertDescription>
        </Alert>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <Button data-testid="add-row-button" onClick={() => void act(() => addRows({ data: { tableId: table.id, rows: [{}] } }))}>
          <Plus data-icon="inline-start" aria-hidden />
          Add row
        </Button>
        <Button variant="outline" data-testid="add-column-button" onClick={() => setDialog({ kind: "add-column" })}>
          <Plus data-icon="inline-start" aria-hidden />
          Add column
        </Button>
        <Button variant="outline" onClick={() => fileInput.current?.click()}>
          <Upload data-icon="inline-start" aria-hidden />
          Import CSV
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          data-testid="import-csv-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void readCsv(file);
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" data-testid="columns-menu" />}>
            <Columns3 data-icon="inline-start" aria-hidden />
            Columns
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {columns.map((column) => (
              <DropdownMenuCheckboxItem
                key={column.id}
                checked={!column.hidden}
                onCheckedChange={(on) =>
                  void act(() => updateColumn({ data: { tableId: table.id, columnId: column.id, hidden: !on } }))
                }
              >
                {column.name}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SimpleSelect
            testId="filter-column"
            label="Filter column"
            className="w-40"
            value={filterColumnId}
            onChange={(value) => {
              setFilterColumnId(value);
              setPage(0);
            }}
            options={[{ value: NONE, label: "Filter by column" }, ...columns.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Input
            data-testid="filter-value"
            aria-label="Filter value"
            placeholder="Contains…"
            className="w-40"
            disabled={filterColumnId === NONE}
            value={filterValue}
            onChange={(e) => {
              setFilterValue(e.target.value);
              setPage(0);
            }}
          />
          {filterColumnId !== NONE || filterValue ? (
            <Button
              variant="ghost"
              data-testid="filter-clear"
              onClick={() => {
                setFilterColumnId(NONE);
                setFilterValue("");
              }}
            >
              Clear
            </Button>
          ) : null}
        </div>
      </div>

      {selectedIds.length ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{selectedIds.length} selected</span>
          <Button size="sm" variant="destructive" data-testid="delete-selected" onClick={() => setDialog({ kind: "delete-rows" })}>
            Delete {selectedIds.length === 1 ? "row" : "rows"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th className="w-10 px-3 py-2">
                <Checkbox
                  data-testid="select-page"
                  aria-label="Select rows on this page"
                  checked={allOnPage}
                  onCheckedChange={() => {
                    const next = new Set(selected);
                    pageRows.forEach((r) => (allOnPage ? next.delete(r.id) : next.add(r.id)));
                    setSelected(next);
                  }}
                />
              </th>
              {visible.map((column, index) => (
                <th key={column.id} data-testid="column-header" data-column={column.name} className="min-w-40 px-1 py-1 text-left font-medium">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="ghost" size="sm" className="w-full justify-start" data-testid={`column-menu-${column.name}`} />}
                    >
                      <span className="truncate">{column.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">{TYPE_LABELS[column.type]}</span>
                      {sort?.columnId === column.id ? (
                        sort.dir === "asc" ? <ArrowUp aria-label="Sorted ascending" /> : <ArrowDown aria-label="Sorted descending" />
                      ) : null}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {isRunnable(column) ? (
                        <>
                          <DropdownMenuItem onClick={() => run(column, "all")}>Run all rows</DropdownMenuItem>
                          <DropdownMenuItem disabled={!selectedIds.length} onClick={() => run(column, selectedIds)}>
                            Run selected rows
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                        </>
                      ) : null}
                      {column.type === "text" || column.type === "number" || column.type === "url" || column.type === "email" ? null : (
                        <DropdownMenuItem onClick={() => setDialog({ kind: "edit-column", column })}>Edit settings</DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => setSort({ columnId: column.id, dir: "asc" })}>Sort ascending</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSort({ columnId: column.id, dir: "desc" })}>Sort descending</DropdownMenuItem>
                      {sort?.columnId === column.id ? <DropdownMenuItem onClick={() => setSort(null)}>Clear sort</DropdownMenuItem> : null}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => setDialog({ kind: "rename-column", column })}>Rename</DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={index === 0}
                        onClick={() => void act(() => moveColumn({ data: { tableId: table.id, columnId: column.id, direction: "left" } }))}
                      >
                        Move left
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={index === visible.length - 1}
                        onClick={() => void act(() => moveColumn({ data: { tableId: table.id, columnId: column.id, direction: "right" } }))}
                      >
                        Move right
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => void act(() => updateColumn({ data: { tableId: table.id, columnId: column.id, hidden: true } }))}>
                        Hide
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setDialog({ kind: "delete-column", column })}>
                        Delete column
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => (
              <tr key={row.id} data-testid="grid-row" className="border-b border-border last:border-0">
                <td className="px-3 py-2">
                  <Checkbox
                    data-testid="select-row"
                    aria-label="Select row"
                    checked={selected.has(row.id)}
                    onCheckedChange={(on) => {
                      const next = new Set(selected);
                      if (on) next.add(row.id);
                      else next.delete(row.id);
                      setSelected(next);
                    }}
                  />
                </td>
                {visible.map((column) => {
                  const cell = row.cells[column.id];
                  const isEditing = editing?.rowId === row.id && editing.columnId === column.id;
                  if (isEditing) {
                    return (
                      <td key={column.id} data-column={column.name} className="px-1 py-1">
                        <CellEditor
                          column={column}
                          initial={cell?.value ?? ""}
                          onSave={async (value) => {
                            try {
                              await updateCell({ data: { tableId: table.id, rowId: row.id, columnId: column.id, value } });
                              await router.invalidate();
                              setEditing(null);
                            } catch (cause) {
                              toast.error(errorMessage(cause));
                            }
                          }}
                          onCancel={() => setEditing(null)}
                        />
                      </td>
                    );
                  }
                  return (
                    <td
                      key={column.id}
                      data-column={column.name}
                      className={`max-w-72 cursor-pointer truncate px-3 py-2 ${column.type === "number" ? "tabular-nums" : ""} hover:bg-muted/50`}
                      onClick={() => {
                        if (isPlain(column)) setEditing({ rowId: row.id, columnId: column.id });
                        else if (isRunnable(column)) setOpened({ rowId: row.id, columnId: column.id });
                      }}
                    >
                      <CellValue column={column} value={cell?.value ?? ""} status={cell?.status as CellStatus | null} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <EmptyState variant="plain" title="No rows yet" description="Add a row or import a CSV." />
        ) : shown.length === 0 ? (
          <EmptyState variant="plain" kind="filtered" title="No rows match the filter" />
        ) : null}
      </div>

      {shown.length > 0 ? (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
          <span data-testid="page-info">
            {currentPage * PAGE_SIZE + 1}–{Math.min(shown.length, (currentPage + 1) * PAGE_SIZE)} of {shown.length}
          </span>
          <Button variant="outline" size="icon-sm" aria-label="Previous page" data-testid="page-prev" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="Next page" data-testid="page-next" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      ) : null}

      {opened && openedColumn && openedRow ? (
        <CellSheet
          tableId={table.id}
          rowId={opened.rowId}
          column={openedColumn}
          version={JSON.stringify(openedRow.cells[openedColumn.id] ?? null)}
          onClose={() => setOpened(null)}
        />
      ) : null}

      {dialog?.kind === "add-column" ? (
        <ColumnDialog tableId={table.id} columns={columns} sourceReady={sources} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "edit-column" ? (
        <ColumnDialog tableId={table.id} columns={columns} sourceReady={sources} editing={dialog.column} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "import" ? (
        <ImportDialog tableId={table.id} columns={columns} csv={dialog.csv} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "rename-column" ? (
        <NameDialog
          title={`Rename ${dialog.column.name}`}
          label="Column name"
          initial={dialog.column.name}
          testId="rename-save"
          onClose={() => setDialog(null)}
          onSave={(name) => act(() => updateColumn({ data: { tableId: table.id, columnId: dialog.column.id, name } }))}
        />
      ) : null}
      {dialog?.kind === "rename-table" ? (
        <NameDialog
          title="Rename table"
          label="Name"
          initial={table.name}
          testId="rename-table-save"
          onClose={() => setDialog(null)}
          onSave={(name) => act(() => updateTable({ data: { tableId: table.id, name } }))}
        />
      ) : null}
      {dialog?.kind === "delete-column" ? (
        <ConfirmDialog
          title={`Delete ${dialog.column.name}?`}
          confirmLabel="Delete"
          destructive
          pending={pending}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            if (await act(() => deleteColumn({ data: { tableId: table.id, columnId: dialog.column.id } }))) setDialog(null);
          }}
        >
          Its values in every row are deleted too.
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === "delete-rows" ? (
        <ConfirmDialog
          title={selectedIds.length === 1 ? "Delete 1 row?" : `Delete ${selectedIds.length} rows?`}
          confirmLabel="Delete"
          destructive
          pending={pending}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            if (await act(() => deleteRows({ data: { tableId: table.id, rowIds: selectedIds } }))) {
              setSelected(new Set());
              setDialog(null);
            }
          }}
        />
      ) : null}
      {dialog?.kind === "delete-table" ? (
        <ConfirmDialog
          title={`Delete ${table.name}?`}
          confirmLabel="Delete table"
          destructive
          pending={pending}
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            setPending(true);
            try {
              await deleteTable({ data: { tableId: table.id } });
              await navigate({ to: "/" });
            } catch (cause) {
              toast.error(errorMessage(cause));
              setPending(false);
            }
          }}
        >
          Its rows, columns and run history are deleted for everyone.
        </ConfirmDialog>
      ) : null}
    </AppShell>
  );
}

function CellValue({ column, value, status }: { column: GridColumn; value: string; status: CellStatus | null }) {
  if (!isRunnable(column) || !status || status === "found") return <>{value}</>;
  if (status === "queued" || status === "running") {
    return (
      <Badge variant="secondary">
        <Spinner />
        {STATUS_LABELS[status]}
      </Badge>
    );
  }
  return <Badge variant={status === "error" ? "destructive" : "outline"}>{STATUS_LABELS[status]}</Badge>;
}

function CellEditor({
  column,
  initial,
  onSave,
  onCancel,
}: {
  column: GridColumn;
  initial: string;
  onSave: (value: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const saving = useRef(false);
  const cancelled = useRef(false);
  async function save() {
    if (saving.current || cancelled.current) return;
    if (value === initial) return onCancel();
    saving.current = true;
    await onSave(value);
    saving.current = false;
  }
  return (
    <div className="flex items-center gap-1">
      <Input
        data-testid="cell-editor"
        aria-label={column.name}
        autoFocus
        inputMode={column.type === "number" ? "decimal" : undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void save();
          } else if (e.key === "Escape") {
            cancelled.current = true;
            onCancel();
          }
        }}
      />
      {initial ? <CopyButton value={initial} successMessage="Copied" size="icon-xs" variant="ghost" /> : null}
    </div>
  );
}

function NameDialog({
  title,
  label,
  initial,
  testId,
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  initial: string;
  testId: string;
  onSave: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [pending, setPending] = useState(false);
  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setPending(true);
            if (await onSave(name)) onClose();
            else setPending(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="rename-input">{label}</Label>
            <Input id="rename-input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoFocus />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending} data-testid={testId}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
