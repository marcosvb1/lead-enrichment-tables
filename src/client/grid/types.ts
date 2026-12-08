import type { ColumnType, TableKind } from "@/lib/model";

export interface GridColumn {
  id: string;
  name: string;
  type: ColumnType;
  hidden: boolean;
  config: Record<string, unknown>;
  setupNeeded: string | null;
}

export interface GridRow {
  id: string;
  cells: Record<string, { value: string; status: string | null; source: string | null }>;
}

export interface GridTable {
  id: string;
  name: string;
  kind: TableKind;
  shared: boolean;
  isOwner: boolean;
  canManage: boolean;
}

export interface CellDetail {
  value: string;
  status: string | null;
  source: string | null;
  updatedAt: string;
  detail: string | null;
}

/** A column as the server sends it, with its config as JSON text. */
export type WireColumn = Omit<GridColumn, "config"> & { config: string };
export const fromWire = (column: WireColumn): GridColumn => ({
  ...column,
  config: JSON.parse(column.config) as Record<string, unknown>,
});

export const isPlain = (column: GridColumn) =>
  column.type === "text" || column.type === "number" || column.type === "url" || column.type === "email";
export const isRunnable = (column: GridColumn) => column.type === "enrichment" || column.type === "ai";
