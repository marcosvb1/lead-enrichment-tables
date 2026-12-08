import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { cells, columns, dataTables, rowsTable, runCounts, runs, users } from "@/db/schema";
import { computeFormula } from "@/lib/formula";
import {
  DATA_POINTS,
  FORMULA_FNS,
  INPUT_ROLES,
  PLAIN_TYPES,
  SOURCE_IDS,
  promptReferences,
  type ColumnType,
  type FormulaConfig,
  type TableKind,
} from "@/lib/model";
import { checkPlainValue } from "@/lib/validate";
import { applyView, type ViewOptions } from "@/lib/view";
import { toCsv } from "@/lib/csv";
import { canManage, ensureUser, tableFor, type Member, type TableRow } from "./access";
import { runBatch } from "./batch";
import { AppError } from "./errors";
import { autoRun } from "./runs";

export type ColumnRow = typeof columns.$inferSelect;

const DEFAULT_COLUMNS: Record<TableKind, { name: string; type: ColumnType }[]> = {
  company: [
    { name: "Company name", type: "text" },
    { name: "Domain", type: "text" },
  ],
  person: [
    { name: "Full name", type: "text" },
    { name: "Company", type: "text" },
    { name: "Company domain", type: "text" },
    { name: "Profile URL", type: "url" },
  ],
};

export const MAX_ROWS_PER_IMPORT = 5000;
const name = z.string().trim().min(1, "Give it a name").max(120);
const id = z.string().min(1).max(64);

// ---------- tables ----------

export const createTableInput = z
  .object({ name, kind: z.enum(["company", "person"]), shared: z.boolean().optional() })
  .strict();

export async function listTables(user: Member) {
  await ensureUser(user);
  const found = await db
    .select({
      id: dataTables.id,
      name: dataTables.name,
      kind: dataTables.kind,
      shared: dataTables.shared,
      ownerId: dataTables.ownerId,
      ownerEmail: users.email,
      createdAt: dataTables.createdAt,
      rowCount: sql<number>`(select count(*) from ${rowsTable} where ${rowsTable.tableId} = ${dataTables.id})`,
    })
    .from(dataTables)
    .leftJoin(users, eq(users.id, dataTables.ownerId))
    .where(
      and(
        eq(dataTables.orgId, user.orgId),
        or(eq(dataTables.ownerId, user.id), eq(dataTables.shared, true)),
      ),
    )
    .orderBy(asc(dataTables.createdAt), asc(dataTables.id));
  return found.map(({ ownerId, ...table }) => ({
    ...table,
    rowCount: Number(table.rowCount),
    isOwner: ownerId === user.id,
  }));
}

export async function createTable(user: Member, input: z.infer<typeof createTableInput>) {
  await ensureUser(user);
  const tableId = crypto.randomUUID();
  await runBatch([
    db.insert(dataTables).values({
      id: tableId,
      orgId: user.orgId,
      ownerId: user.id,
      name: input.name,
      kind: input.kind,
      shared: input.shared ?? false,
    }),
    ...DEFAULT_COLUMNS[input.kind].map((column, position) =>
      db.insert(columns).values({ id: crypto.randomUUID(), tableId, position, ...column }),
    ),
  ]);
  return { id: tableId, name: input.name, kind: input.kind, shared: input.shared ?? false };
}

export const updateTableInput = z
  .object({ tableId: id, name: name.optional(), shared: z.boolean().optional() })
  .strict();

export async function updateTable(user: Member, input: z.infer<typeof updateTableInput>) {
  const table = await tableFor(user, input.tableId, "manage");
  const change: Partial<TableRow> = {};
  if (input.name !== undefined) change.name = input.name;
  if (input.shared !== undefined) change.shared = input.shared;
  if (Object.keys(change).length) {
    await db.update(dataTables).set(change).where(eq(dataTables.id, table.id));
  }
  return { ...table, ...change };
}

export async function deleteTable(user: Member, tableId: string) {
  const table = await tableFor(user, tableId, "manage");
  await runBatch([
    db.delete(cells).where(eq(cells.tableId, table.id)),
    db.delete(rowsTable).where(eq(rowsTable.tableId, table.id)),
    db.delete(columns).where(eq(columns.tableId, table.id)),
    db.delete(runCounts).where(eq(runCounts.tableId, table.id)),
    db.delete(runs).where(eq(runs.tableId, table.id)),
    db.delete(dataTables).where(eq(dataTables.id, table.id)),
  ]);
  return { id: table.id };
}

// ---------- reading ----------

export function tableColumns(tableId: string) {
  return db
    .select()
    .from(columns)
    .where(eq(columns.tableId, tableId))
    .orderBy(asc(columns.position), asc(columns.createdAt));
}

export interface GridCell {
  value: string;
  status: string | null;
  source: string | null;
}

/** Every row of a table with its cells keyed by column id, in the order added. */
export async function tableRows(tableId: string) {
  const [rowList, cellList] = await Promise.all([
    db
      .select({ id: rowsTable.id })
      .from(rowsTable)
      .where(eq(rowsTable.tableId, tableId))
      .orderBy(asc(rowsTable.position), asc(rowsTable.id)),
    db
      .select({
        rowId: cells.rowId,
        columnId: cells.columnId,
        value: cells.value,
        status: cells.status,
        source: cells.source,
      })
      .from(cells)
      .where(eq(cells.tableId, tableId)),
  ]);
  const byRow = new Map<string, Record<string, GridCell>>();
  for (const row of rowList) byRow.set(row.id, {});
  for (const cell of cellList) {
    const target = byRow.get(cell.rowId);
    if (target) target[cell.columnId] = { value: cell.value, status: cell.status, source: cell.source };
  }
  return rowList.map((row) => ({ id: row.id, cells: byRow.get(row.id)! }));
}

function publicColumn(column: ColumnRow) {
  return {
    id: column.id,
    name: column.name,
    type: column.type,
    hidden: column.hidden,
    // JSON text: the page parses it.
    config: column.config,
    setupNeeded: column.setupNeeded,
  };
}

export async function getTable(user: Member, tableId: string) {
  await ensureUser(user);
  const table = await tableFor(user, tableId);
  const [columnList, rowList] = await Promise.all([tableColumns(table.id), tableRows(table.id)]);
  return {
    table: {
      id: table.id,
      name: table.name,
      kind: table.kind,
      shared: table.shared,
      isOwner: table.ownerId === user.id,
      canManage: canManage(user, table),
    },
    columns: columnList.map(publicColumn),
    rows: rowList,
  };
}

export const cellRefInput = z.object({ tableId: id, rowId: id, columnId: id }).strict();

export async function getCellDetail(user: Member, input: z.infer<typeof cellRefInput>) {
  const table = await tableFor(user, input.tableId);
  const [cell] = await db
    .select()
    .from(cells)
    .where(
      and(eq(cells.tableId, table.id), eq(cells.rowId, input.rowId), eq(cells.columnId, input.columnId)),
    )
    .limit(1);
  if (!cell) return null;
  return {
    value: cell.value,
    status: cell.status,
    source: cell.source,
    updatedAt: cell.updatedAt,
    detail: cell.detail,
  };
}

// ---------- columns ----------

const runIf = z
  .object({
    columnId: id,
    op: z.enum(["not_empty", "equals"]),
    value: z.string().max(500).optional(),
  })
  .nullable()
  .optional();

const enrichmentConfig = z
  .object({
    dataPoint: z.enum(DATA_POINTS),
    inputs: z.partialRecord(z.enum(INPUT_ROLES), id),
    sources: z.array(z.enum(SOURCE_IDS)).min(1, "Pick at least one source").max(SOURCE_IDS.length),
    autoRun: z.boolean().optional(),
    runIf,
  })
  .strict();

const aiConfig = z
  .object({
    prompt: z.string().trim().min(1, "Write a prompt").max(4000),
    output: z.enum(["text", "number", "boolean", "list"]),
    webResearch: z.boolean(),
    autoRun: z.boolean().optional(),
    runIf,
  })
  .strict();

const formulaConfig = z
  .object({
    fn: z.enum(FORMULA_FNS),
    inputs: z.array(id).min(1, "Pick a column for the formula").max(20),
    separator: z.string().max(10).optional(),
  })
  .strict();

const columnInput = z.discriminatedUnion("type", [
  z.object({ type: z.enum(PLAIN_TYPES), config: z.object({}).strict().optional() }),
  z.object({ type: z.literal("enrichment"), config: enrichmentConfig }),
  z.object({ type: z.literal("ai"), config: aiConfig }),
  z.object({ type: z.literal("formula"), config: formulaConfig }),
]);

export const addColumnInput = z
  .object({ tableId: id, name, column: columnInput })
  .strict();

export const updateColumnInput = z
  .object({
    tableId: id,
    columnId: id,
    name: name.optional(),
    hidden: z.boolean().optional(),
    column: columnInput.optional(),
  })
  .strict();

/** Checks that a config names only columns of this table, and not itself. */
function checkConfig(
  column: z.infer<typeof columnInput>,
  others: ColumnRow[],
  selfId: string,
) {
  const ids = new Set(others.filter((c) => c.id !== selfId).map((c) => c.id));
  const known = (columnId: string) => {
    if (!ids.has(columnId)) throw new AppError(400, "A column it uses no longer exists.");
  };
  if (column.type === "enrichment") {
    Object.values(column.config.inputs).forEach((v) => v && known(v));
    if (column.config.runIf) known(column.config.runIf.columnId);
  }
  if (column.type === "ai") {
    const names = new Set(others.filter((c) => c.id !== selfId).map((c) => c.name.toLowerCase()));
    for (const ref of promptReferences(column.config.prompt)) {
      if (!names.has(ref.toLowerCase())) throw new AppError(400, `The prompt mentions {{${ref}}}, but there is no column with that name.`);
    }
    if (column.config.runIf) known(column.config.runIf.columnId);
  }
  if (column.type === "formula") column.config.inputs.forEach(known);
}

function uniqueName(others: ColumnRow[], wanted: string, selfId?: string) {
  if (others.some((c) => c.id !== selfId && c.name.toLowerCase() === wanted.toLowerCase())) {
    throw new AppError(409, `There's already a column named ${wanted}.`);
  }
}

export async function addColumn(user: Member, input: z.infer<typeof addColumnInput>) {
  const table = await tableFor(user, input.tableId);
  const existing = await tableColumns(table.id);
  uniqueName(existing, input.name);
  const columnId = crypto.randomUUID();
  checkConfig(input.column, existing, columnId);
  const position = existing.reduce((max, c) => Math.max(max, c.position), -1) + 1;
  await db.insert(columns).values({
    id: columnId,
    tableId: table.id,
    position,
    name: input.name,
    type: input.column.type,
    config: JSON.stringify(input.column.config ?? {}),
  });
  if (input.column.type === "formula") await recomputeFormulas(table.id);
  return { id: columnId };
}

export async function updateColumn(user: Member, input: z.infer<typeof updateColumnInput>) {
  const table = await tableFor(user, input.tableId);
  const existing = await tableColumns(table.id);
  const column = existing.find((c) => c.id === input.columnId);
  if (!column) throw new AppError(404, "That column no longer exists.");
  const change: Partial<ColumnRow> = {};
  if (input.name !== undefined && input.name !== column.name) {
    uniqueName(existing, input.name, column.id);
    change.name = input.name;
  }
  if (input.hidden !== undefined) change.hidden = input.hidden;
  if (input.column) {
    if (input.column.type !== column.type) throw new AppError(400, "A column keeps its type.");
    checkConfig(input.column, existing, column.id);
    change.config = JSON.stringify(input.column.config ?? {});
  }
  if (Object.keys(change).length === 0) return { id: column.id };
  await db.update(columns).set(change).where(eq(columns.id, column.id));
  // Prompts name columns: follow a rename.
  if (change.name) {
    const from = new RegExp(`\\{\\{\\s*${column.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\}\\}`, "gi");
    await runBatch(
      existing
        .filter((c) => c.type === "ai" && from.test(c.config))
        .map((c) => {
          const config = JSON.parse(c.config) as { prompt: string };
          config.prompt = config.prompt.replace(from, `{{${change.name}}}`);
          return db.update(columns).set({ config: JSON.stringify(config) }).where(eq(columns.id, c.id));
        }),
    );
  }
  if (column.type === "formula" && change.config) await recomputeFormulas(table.id);
  return { id: column.id };
}

export const moveColumnInput = z
  .object({ tableId: id, columnId: id, direction: z.enum(["left", "right"]) })
  .strict();

export async function moveColumn(user: Member, input: z.infer<typeof moveColumnInput>) {
  const table = await tableFor(user, input.tableId);
  const ordered = await tableColumns(table.id);
  const index = ordered.findIndex((c) => c.id === input.columnId);
  if (index < 0) throw new AppError(404, "That column no longer exists.");
  const target = input.direction === "left" ? index - 1 : index + 1;
  if (target < 0 || target >= ordered.length) return { id: input.columnId };
  const next = [...ordered];
  [next[index], next[target]] = [next[target]!, next[index]!];
  await runBatch(
    next.map((c, position) => db.update(columns).set({ position }).where(eq(columns.id, c.id))),
  );
  return { id: input.columnId };
}

export const columnRefInput = z.object({ tableId: id, columnId: id }).strict();

export async function deleteColumn(user: Member, input: z.infer<typeof columnRefInput>) {
  const table = await tableFor(user, input.tableId);
  const existing = await tableColumns(table.id);
  const column = existing.find((c) => c.id === input.columnId);
  if (!column) throw new AppError(404, "That column no longer exists.");
  // Other columns stop using it.
  const updates = existing
    .filter((c) => c.id !== column.id && c.config.includes(column.id))
    .map((c) => {
      const config = JSON.parse(c.config) as Record<string, unknown>;
      if (Array.isArray(config.inputs)) config.inputs = config.inputs.filter((v) => v !== column.id);
      else if (config.inputs && typeof config.inputs === "object") {
        config.inputs = Object.fromEntries(
          Object.entries(config.inputs).filter(([, v]) => v !== column.id),
        );
      }
      if ((config.runIf as { columnId?: string } | null)?.columnId === column.id) config.runIf = null;
      return db.update(columns).set({ config: JSON.stringify(config) }).where(eq(columns.id, c.id));
    });
  await runBatch([
    db.delete(cells).where(and(eq(cells.tableId, table.id), eq(cells.columnId, column.id))),
    db.delete(columns).where(eq(columns.id, column.id)),
    ...updates,
  ]);
  await recomputeFormulas(table.id);
  return { id: column.id };
}

// ---------- rows and cells ----------

function upsertCell(tableId: string, rowId: string, columnId: string, value: string) {
  return db
    .insert(cells)
    .values({ tableId, rowId, columnId, value })
    .onConflictDoUpdate({
      target: [cells.rowId, cells.columnId],
      set: { value, updatedAt: sql`(current_timestamp)` },
    });
}

/**
 * Recomputes every formula column for these rows (all rows when left
 * out), in column order so a formula may use one to its left.
 */
export async function recomputeFormulas(tableId: string, rowIds?: string[]) {
  const columnList = await tableColumns(tableId);
  const formulas = columnList.filter((c) => c.type === "formula");
  if (!formulas.length) return [] as string[];
  const all = await tableRows(tableId);
  const target = rowIds ? all.filter((row) => rowIds.includes(row.id)) : all;
  const statements = [];
  const changed = new Set<string>();
  for (const row of target) {
    const values = Object.fromEntries(Object.entries(row.cells).map(([k, v]) => [k, v.value]));
    for (const column of formulas) {
      const config = JSON.parse(column.config) as FormulaConfig;
      const value = computeFormula(config, config.inputs.map((input) => values[input] ?? ""));
      if ((values[column.id] ?? "") !== value) {
        statements.push(upsertCell(tableId, row.id, column.id, value));
        changed.add(column.id);
      }
      values[column.id] = value;
    }
  }
  await runBatch(statements);
  return [...changed];
}

/** Values for plain columns, checked against each column's type. */
function cleanValues(columnList: ColumnRow[], values: Record<string, string>) {
  const plain = new Map(
    columnList.filter((c) => (PLAIN_TYPES as readonly string[]).includes(c.type)).map((c) => [c.id, c]),
  );
  const clean: Record<string, string> = {};
  let blanked = 0;
  for (const [columnId, raw] of Object.entries(values)) {
    const column = plain.get(columnId);
    if (!column || typeof raw !== "string") continue;
    const checked = checkPlainValue(column.type, raw.slice(0, 10_000));
    if (checked.ok) clean[columnId] = checked.value;
    else blanked++;
  }
  return { clean, blanked };
}

async function insertRows(
  user: Member,
  table: TableRow,
  columnList: ColumnRow[],
  values: Record<string, string>[],
) {
  if (values.length > MAX_ROWS_PER_IMPORT) {
    throw new AppError(400, `Add at most ${MAX_ROWS_PER_IMPORT} rows at a time.`);
  }
  const [{ max }] = (await db
    .select({ max: sql<number | null>`max(${rowsTable.position})` })
    .from(rowsTable)
    .where(eq(rowsTable.tableId, table.id))) as [{ max: number | null }];
  let position = (max ?? -1) + 1;
  const statements = [];
  const rowIds: string[] = [];
  let blanked = 0;
  for (const row of values) {
    const rowId = crypto.randomUUID();
    rowIds.push(rowId);
    statements.push(db.insert(rowsTable).values({ id: rowId, tableId: table.id, position: position++ }));
    const cleaned = cleanValues(columnList, row);
    blanked += cleaned.blanked;
    for (const [columnId, value] of Object.entries(cleaned.clean)) {
      if (value !== "") statements.push(db.insert(cells).values({ tableId: table.id, rowId, columnId, value }));
    }
  }
  await runBatch(statements);
  await recomputeFormulas(table.id, rowIds);
  await autoRun(user, table, { rowIds, added: true });
  return { added: rowIds.length, rowIds, blanked };
}

export const addRowsInput = z
  .object({ tableId: id, rows: z.array(z.record(z.string(), z.string())).max(MAX_ROWS_PER_IMPORT) })
  .strict();

/** Rows keyed by column id (from the grid). */
export async function addRows(user: Member, input: z.infer<typeof addRowsInput>) {
  const table = await tableFor(user, input.tableId);
  return insertRows(user, table, await tableColumns(table.id), input.rows);
}

/** Rows keyed by column name (from the API). Unknown names are refused. */
export async function addRowsByName(user: Member, input: z.infer<typeof addRowsInput>) {
  const table = await tableFor(user, input.tableId);
  const columnList = await tableColumns(table.id);
  const byName = new Map(columnList.map((c) => [c.name.toLowerCase(), c.id]));
  const rowsById = input.rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => {
        const columnId = byName.get(key.toLowerCase());
        if (!columnId) throw new AppError(400, `There is no column named ${key}.`);
        return [columnId, value];
      }),
    ),
  );
  return insertRows(user, table, columnList, rowsById);
}

export const importCsvInput = z
  .object({
    tableId: id,
    // For each CSV header, the column it fills, or null for a new text column.
    mapping: z.array(z.object({ header: z.string().trim().min(1).max(120), columnId: id.nullable() })).min(1).max(200),
    rows: z.array(z.array(z.string())).max(MAX_ROWS_PER_IMPORT),
  })
  .strict();

export async function importCsv(user: Member, input: z.infer<typeof importCsvInput>) {
  const table = await tableFor(user, input.tableId);
  let columnList = await tableColumns(table.id);
  const plainIds = new Set(
    columnList.filter((c) => (PLAIN_TYPES as readonly string[]).includes(c.type)).map((c) => c.id),
  );
  let position = columnList.reduce((max, c) => Math.max(max, c.position), -1) + 1;
  const created = [];
  const targets: (string | null)[] = [];
  for (const { header, columnId } of input.mapping) {
    if (columnId) {
      if (!plainIds.has(columnId)) throw new AppError(400, "A CSV column is mapped to a column that can't take values.");
      targets.push(columnId);
      continue;
    }
    const taken = new Set(columnList.map((c) => c.name.toLowerCase()).concat(created.map((c) => c.name.toLowerCase())));
    let columnName = header;
    for (let n = 2; taken.has(columnName.toLowerCase()); n++) columnName = `${header} ${n}`;
    const newId = crypto.randomUUID();
    created.push({ id: newId, tableId: table.id, position: position++, name: columnName, type: "text" as const });
    targets.push(newId);
  }
  if (created.length) {
    await runBatch(created.map((column) => db.insert(columns).values(column)));
    columnList = await tableColumns(table.id);
  }
  const values = input.rows.map((row) => {
    const record: Record<string, string> = {};
    targets.forEach((columnId, i) => {
      if (columnId && row[i] !== undefined) record[columnId] = row[i]!;
    });
    return record;
  });
  const result = await insertRows(user, table, columnList, values);
  return { added: result.added, blanked: result.blanked, newColumns: created.length };
}

export const updateCellInput = z
  .object({ tableId: id, rowId: id, columnId: id, value: z.string().max(10_000) })
  .strict();

export async function updateCell(user: Member, input: z.infer<typeof updateCellInput>) {
  const table = await tableFor(user, input.tableId);
  const columnList = await tableColumns(table.id);
  const column = columnList.find((c) => c.id === input.columnId);
  if (!column) throw new AppError(404, "That column no longer exists.");
  if (!(PLAIN_TYPES as readonly string[]).includes(column.type)) {
    throw new AppError(400, "This column fills itself; run it instead.");
  }
  const [row] = await db
    .select({ id: rowsTable.id })
    .from(rowsTable)
    .where(and(eq(rowsTable.id, input.rowId), eq(rowsTable.tableId, table.id)))
    .limit(1);
  if (!row) throw new AppError(404, "That row no longer exists.");
  const checked = checkPlainValue(column.type, input.value);
  if (!checked.ok) {
    const kinds: Record<string, string> = { number: "a number", email: "an email address", url: "a URL" };
    const kind = kinds[column.type] ?? "text";
    throw new AppError(400, `${column.name} takes ${kind}.`);
  }
  await upsertCell(table.id, row.id, column.id, checked.value);
  const formulas = await recomputeFormulas(table.id, [row.id]);
  await autoRun(user, table, { rowIds: [row.id], changedColumnIds: [column.id, ...formulas] });
  return { value: checked.value };
}

export const deleteRowsInput = z.object({ tableId: id, rowIds: z.array(id).min(1).max(MAX_ROWS_PER_IMPORT) }).strict();

export async function deleteRows(user: Member, input: z.infer<typeof deleteRowsInput>) {
  const table = await tableFor(user, input.tableId);
  const statements = [];
  for (let i = 0; i < input.rowIds.length; i += 90) {
    const chunk = input.rowIds.slice(i, i + 90);
    statements.push(db.delete(cells).where(and(eq(cells.tableId, table.id), inArray(cells.rowId, chunk))));
    statements.push(db.delete(rowsTable).where(and(eq(rowsTable.tableId, table.id), inArray(rowsTable.id, chunk))));
  }
  await runBatch(statements);
  return { deleted: input.rowIds.length };
}

// ---------- export ----------

export const exportInput = z.object({
  tableId: id,
  columnIds: z.array(id).optional(),
  filterColumnId: id.nullish(),
  filterValue: z.string().max(500).nullish(),
  sortColumnId: id.nullish(),
  sortDir: z.enum(["asc", "desc"]).nullish(),
});

export async function exportCsv(user: Member, input: z.infer<typeof exportInput>) {
  const table = await tableFor(user, input.tableId);
  const [columnList, rowList] = await Promise.all([tableColumns(table.id), tableRows(table.id)]);
  const chosen = input.columnIds
    ? columnList.filter((c) => input.columnIds!.includes(c.id))
    : columnList;
  const withValues = rowList.map((row) => ({
    values: Object.fromEntries(Object.entries(row.cells).map(([k, v]) => [k, v.value])),
  }));
  const view: ViewOptions = input;
  const shown = applyView(withValues, columnList, view);
  const csv = toCsv([
    chosen.map((c) => c.name),
    ...shown.map((row) => chosen.map((c) => row.values[c.id] ?? "")),
  ]);
  const filename = `${table.name.replace(/[^\w -]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "table"}.csv`;
  return { csv, filename };
}

/** The API's view of a table: values keyed by column name. */
export async function getTableByName(user: Member, tableId: string) {
  const { table, columns: columnList, rows } = await getTable(user, tableId);
  return {
    table,
    columns: columnList.map(({ id: columnId, name: columnName, type }) => ({ id: columnId, name: columnName, type })),
    rows: rows.map((row) => ({
      id: row.id,
      values: Object.fromEntries(columnList.map((c) => [c.name, row.cells[c.id]?.value ?? ""])),
    })),
  };
}
