import type { ColumnType } from "./model";

export interface ViewColumn {
  id: string;
  name: string;
  type: ColumnType;
}

export interface ViewOptions {
  filterColumnId?: string | null;
  filterValue?: string | null;
  sortColumnId?: string | null;
  sortDir?: "asc" | "desc" | null;
}

/**
 * The rows a grid shows: those whose filter column contains the filter
 * text (any case), in the sort column's order (numbers by value, empty
 * last), or as added.
 */
export function applyView<R extends { values: Record<string, string> }>(
  rows: R[],
  columns: ViewColumn[],
  view: ViewOptions,
): R[] {
  let shown = rows;
  const needle = view.filterValue?.trim().toLowerCase();
  if (view.filterColumnId && needle) {
    const id = view.filterColumnId;
    shown = shown.filter((row) => (row.values[id] ?? "").toLowerCase().includes(needle));
  }
  const sortColumn = columns.find((column) => column.id === view.sortColumnId);
  if (sortColumn && view.sortDir) {
    const direction = view.sortDir === "desc" ? -1 : 1;
    const numeric = sortColumn.type === "number";
    shown = [...shown].sort((a, b) => {
      const left = a.values[sortColumn.id] ?? "";
      const right = b.values[sortColumn.id] ?? "";
      if (!left || !right) return left === right ? 0 : left ? -1 : 1;
      if (numeric) return (Number(left) - Number(right)) * direction;
      return left.localeCompare(right, undefined, { sensitivity: "base" }) * direction;
    });
  }
  return shown;
}
