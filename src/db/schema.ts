import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

const createdAt = () =>
  text("created_at")
    .notNull()
    .default(sql`(current_timestamp)`);

// Members as the Gateway identifies them, created on first sight.
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull(),
  createdAt: createdAt(),
});

export const dataTables = sqliteTable(
  "data_tables",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind", { enum: ["company", "person"] }).notNull(),
    shared: integer("shared", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("data_tables_org_idx").on(t.orgId, t.ownerId)],
);

export const columns = sqliteTable(
  "columns",
  {
    id: text("id").primaryKey(),
    tableId: text("table_id").notNull(),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    type: text("type", {
      enum: ["text", "number", "url", "email", "enrichment", "ai", "formula"],
    }).notNull(),
    config: text("config").notNull().default("{}"),
    hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
    // What the column needs set up on the Gateway before it can run.
    setupNeeded: text("setup_needed"),
    createdAt: createdAt(),
  },
  (t) => [index("columns_table_idx").on(t.tableId)],
);

export const rowsTable = sqliteTable(
  "rows",
  {
    id: text("id").primaryKey(),
    tableId: text("table_id").notNull(),
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("rows_table_idx").on(t.tableId, t.position)],
);

export const cells = sqliteTable(
  "cells",
  {
    rowId: text("row_id").notNull(),
    columnId: text("column_id").notNull(),
    tableId: text("table_id").notNull(),
    value: text("value").notNull().default(""),
    // null for plain values; queued, running, found, not_found, skipped, error for runs.
    status: text("status"),
    source: text("source"),
    detail: text("detail"),
    runId: text("run_id"),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (t) => [
    primaryKey({ columns: [t.rowId, t.columnId] }),
    index("cells_table_idx").on(t.tableId),
    index("cells_column_idx").on(t.columnId),
  ],
);

export const runs = sqliteTable(
  "runs",
  {
    id: text("id").primaryKey(),
    tableId: text("table_id").notNull(),
    columnId: text("column_id").notNull(),
    columnName: text("column_name").notNull(),
    userId: text("user_id").notNull(),
    userEmail: text("user_email").notNull(),
    trigger: text("trigger", { enum: ["manual", "auto"] }).notNull(),
    cellCount: integer("cell_count").notNull(),
    startedAt: text("started_at")
      .notNull()
      .default(sql`(current_timestamp)`),
  },
  (t) => [index("runs_table_idx").on(t.tableId, t.startedAt)],
);

// Outcomes of one run, per source. Source "" counts cells that never
// reached a source (a failed condition or missing inputs).
export const runCounts = sqliteTable(
  "run_counts",
  {
    runId: text("run_id").notNull(),
    tableId: text("table_id").notNull(),
    source: text("source").notNull(),
    found: integer("found").notNull().default(0),
    notFound: integer("not_found").notNull().default(0),
    skipped: integer("skipped").notNull().default(0),
    errors: integer("errors").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.source] }),
    index("run_counts_table_idx").on(t.tableId),
  ],
);
