import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { db } from "@/db";
import { cells, columns, dataTables, rowsTable, runCounts, runs } from "@/db/schema";
import {
  DATA_POINT_INFO,
  INPUT_ROLES,
  promptReferences,
  type AiConfig,
  type EnrichmentConfig,
  type InputRole,
  type RunIf,
} from "@/lib/model";
import { tableFor, type Member, type TableRow } from "./access";
import { runBatch } from "./batch";
import { AppError } from "./errors";
import { runAi } from "./ai";
import { runWaterfall } from "./sources";

type ColumnRow = typeof columns.$inferSelect;

/** One cell's job on the queue. */
export interface CellJob {
  runId: string;
  tableId: string;
  columnId: string;
  rowId: string;
  orgId: string;
}

const RUNNABLE = ["enrichment", "ai"];

function rowValues(cellList: { rowId: string; columnId: string; value: string }[]) {
  const byRow = new Map<string, Record<string, string>>();
  for (const cell of cellList) {
    const values = byRow.get(cell.rowId) ?? {};
    values[cell.columnId] = cell.value;
    byRow.set(cell.rowId, values);
  }
  return byRow;
}

function conditionHolds(runIf: RunIf | null | undefined, values: Record<string, string>) {
  if (!runIf) return true;
  const value = (values[runIf.columnId] ?? "").trim();
  if (runIf.op === "not_empty") return value !== "";
  return value.toLowerCase() === (runIf.value ?? "").trim().toLowerCase();
}

/** The columns a runnable column reads, by id. */
export function columnInputs(column: ColumnRow, all: ColumnRow[]): string[] {
  const config = JSON.parse(column.config) as Partial<EnrichmentConfig & AiConfig>;
  const used = new Set<string>();
  if (column.type === "enrichment") Object.values(config.inputs ?? {}).forEach((v) => v && used.add(v));
  if (column.type === "ai") {
    const byName = new Map(all.map((c) => [c.name.toLowerCase(), c.id]));
    for (const ref of promptReferences(config.prompt ?? "")) {
      const found = byName.get(ref.toLowerCase());
      if (found) used.add(found);
    }
  }
  if (config.runIf?.columnId) used.add(config.runIf.columnId);
  return [...used];
}

/** Why a row can't run, or null when it can. */
function skipReason(column: ColumnRow, all: ColumnRow[], values: Record<string, string>): string | null {
  const config = JSON.parse(column.config) as Partial<EnrichmentConfig & AiConfig>;
  if (!conditionHolds(config.runIf, values)) return "The run condition isn't met.";
  if (column.type === "enrichment") {
    const present = (role: InputRole) => {
      const columnId = config.inputs?.[role];
      return Boolean(columnId && (values[columnId] ?? "").trim());
    };
    const info = DATA_POINT_INFO[config.dataPoint!];
    if (!info.needs.some((group) => group.every(present))) {
      const options = info.needs.map((group) => group.map((role) => INPUT_LABELS_LOWER[role]).join(" and "));
      return `Needs ${options.join(" or ")}.`;
    }
  }
  if (column.type === "ai") {
    const byName = new Map(all.map((c) => [c.name.toLowerCase(), c]));
    const empty = promptReferences(config.prompt ?? "").filter((ref) => {
      const found = byName.get(ref.toLowerCase());
      return !found || !(values[found.id] ?? "").trim();
    });
    if (empty.length) return `${empty.join(", ")} ${empty.length > 1 ? "are" : "is"} empty.`;
  }
  return null;
}

const INPUT_LABELS_LOWER: Record<InputRole, string> = {
  domain: "a domain",
  fullName: "a full name",
  company: "a company",
  profileUrl: "a profile URL",
};
void INPUT_ROLES;

function countUpsert(runId: string, tableId: string, source: string, field: "found" | "notFound" | "skipped" | "errors", by = 1) {
  return db
    .insert(runCounts)
    .values({ runId, tableId, source, [field]: by })
    .onConflictDoUpdate({
      target: [runCounts.runId, runCounts.source],
      set: { [field]: sql`${runCounts[field]} + ${by}` },
    });
}

/**
 * Starts a run of one column over some rows: rows that fail the condition
 * or lack inputs are marked skipped; the rest are queued, one job per cell.
 */
export async function startRun(
  user: Member,
  table: TableRow,
  column: ColumnRow,
  rowIds: string[] | "all",
  trigger: "manual" | "auto",
) {
  const all = await db.select().from(columns).where(eq(columns.tableId, table.id));
  const rowList = await db
    .select({ id: rowsTable.id })
    .from(rowsTable)
    .where(eq(rowsTable.tableId, table.id))
    .orderBy(asc(rowsTable.position));
  const wanted = rowIds === "all" ? rowList.map((r) => r.id) : rowList.map((r) => r.id).filter((id) => rowIds.includes(id));
  if (!wanted.length) return { runId: null, queued: 0, skipped: 0 };
  const cellList = await db
    .select({ rowId: cells.rowId, columnId: cells.columnId, value: cells.value })
    .from(cells)
    .where(eq(cells.tableId, table.id));
  const values = rowValues(cellList);
  const runId = crypto.randomUUID();
  const statements = [];
  const jobs: CellJob[] = [];
  let skipped = 0;
  statements.push(
    db.insert(runs).values({
      id: runId,
      tableId: table.id,
      columnId: column.id,
      columnName: column.name,
      userId: user.id,
      userEmail: user.email,
      trigger,
      cellCount: wanted.length,
    }),
  );
  for (const rowId of wanted) {
    const reason = skipReason(column, all, values.get(rowId) ?? {});
    const status = reason ? "skipped" : "queued";
    if (reason) skipped++;
    else jobs.push({ runId, tableId: table.id, columnId: column.id, rowId, orgId: table.orgId });
    const detail = reason ? JSON.stringify({ reason }) : null;
    statements.push(
      db
        .insert(cells)
        .values({ tableId: table.id, rowId, columnId: column.id, value: "", status, detail, runId, source: null })
        .onConflictDoUpdate({
          target: [cells.rowId, cells.columnId],
          set: { value: "", status, detail, runId, source: null, updatedAt: sql`(current_timestamp)` },
        }),
    );
  }
  if (skipped) statements.push(countUpsert(runId, table.id, "", "skipped", skipped));
  await runBatch(statements);
  for (let i = 0; i < jobs.length; i += 100) {
    await env.CELL_RUNS.sendBatch(jobs.slice(i, i + 100).map((body) => ({ body })));
  }
  return { runId, queued: jobs.length, skipped };
}

export const runColumnInput = z
  .object({
    tableId: z.string().min(1),
    columnId: z.string().min(1),
    rowIds: z.union([z.literal("all"), z.array(z.string().min(1)).min(1).max(5000)]),
  })
  .strict();

export async function runColumn(user: Member, input: z.infer<typeof runColumnInput>) {
  const table = await tableFor(user, input.tableId);
  const [column] = await db
    .select()
    .from(columns)
    .where(and(eq(columns.id, input.columnId), eq(columns.tableId, table.id)))
    .limit(1);
  if (!column) throw new AppError(404, "That column no longer exists.");
  if (!RUNNABLE.includes(column.type)) throw new AppError(400, "Only enrichment and AI columns run.");
  return startRun(user, table, column, input.rowIds, "manual");
}

/**
 * After rows are added or values change: each auto-run column runs on the
 * rows whose inputs changed (or on every new row).
 */
export async function autoRun(
  user: Member,
  table: TableRow,
  change: { rowIds: string[]; added?: boolean; changedColumnIds?: string[] },
) {
  if (!change.rowIds.length) return;
  const all = await db.select().from(columns).where(eq(columns.tableId, table.id));
  for (const column of all) {
    if (!RUNNABLE.includes(column.type)) continue;
    const config = JSON.parse(column.config) as { autoRun?: boolean };
    if (!config.autoRun) continue;
    if (!change.added) {
      const inputs = columnInputs(column, all);
      if (!change.changedColumnIds?.some((id) => inputs.includes(id))) continue;
    }
    await startRun(user, table, column, change.rowIds, "auto");
  }
}

// ---------- the queue consumer ----------

async function finish(job: CellJob, set: Partial<typeof cells.$inferInsert>, counts: { source: string; field: "found" | "notFound" | "skipped" | "errors" }[]) {
  await runBatch([
    db
      .update(cells)
      .set({ ...set, updatedAt: sql`(current_timestamp)` })
      .where(and(eq(cells.rowId, job.rowId), eq(cells.columnId, job.columnId), eq(cells.runId, job.runId))),
    ...counts.map(({ source, field }) => countUpsert(job.runId, job.tableId, source, field)),
  ]);
}

/** Runs one cell. Gives up quietly when its table, column, row or run has gone. */
export async function processJob(job: CellJob) {
  const [table] = await db.select().from(dataTables).where(and(eq(dataTables.id, job.tableId), eq(dataTables.orgId, job.orgId))).limit(1);
  if (!table) return;
  const all = await db.select().from(columns).where(eq(columns.tableId, table.id));
  const column = all.find((c) => c.id === job.columnId);
  if (!column || !RUNNABLE.includes(column.type)) return;
  const [cell] = await db
    .select({ runId: cells.runId })
    .from(cells)
    .where(and(eq(cells.rowId, job.rowId), eq(cells.columnId, column.id), eq(cells.tableId, table.id)))
    .limit(1);
  if (!cell || cell.runId !== job.runId) return; // a newer run took over
  const cellList = await db
    .select({ rowId: cells.rowId, columnId: cells.columnId, value: cells.value })
    .from(cells)
    .where(and(eq(cells.tableId, table.id), eq(cells.rowId, job.rowId)));
  const values = rowValues(cellList).get(job.rowId) ?? {};
  await db
    .update(cells)
    .set({ status: "running" })
    .where(and(eq(cells.rowId, job.rowId), eq(cells.columnId, column.id), eq(cells.runId, job.runId)));
  const scope = { orgId: table.orgId };

  if (column.type === "enrichment") {
    const config = JSON.parse(column.config) as EnrichmentConfig;
    const inputs = Object.fromEntries(
      Object.entries(config.inputs).map(([role, columnId]) => [role, (values[columnId!] ?? "").trim()]),
    ) as Partial<Record<InputRole, string>>;
    const result = await runWaterfall(config, inputs, table.kind, scope);
    await finish(
      job,
      { status: result.status, value: result.value ?? "", source: result.source ?? null, detail: JSON.stringify({ attempts: result.attempts }) },
      result.attempts.map((a) => ({
        source: a.source,
        field: a.outcome === "found" ? "found" : a.outcome === "not_found" ? "notFound" : a.outcome === "unavailable" ? "skipped" : "errors",
      })),
    );
    return;
  }

  const config = JSON.parse(column.config) as AiConfig;
  const byName = Object.fromEntries(all.map((c) => [c.name.toLowerCase(), values[c.id] ?? ""]));
  const result = await runAi(config, byName, scope);
  if (result.setupNeeded) {
    await db.update(columns).set({ setupNeeded: result.setupNeeded }).where(eq(columns.id, column.id));
  } else if (column.setupNeeded) {
    await db.update(columns).set({ setupNeeded: null }).where(eq(columns.id, column.id));
  }
  await finish(
    job,
    {
      status: result.status,
      value: result.value ?? "",
      source: "ai",
      detail: JSON.stringify({ reasoning: result.reasoning, sources: result.sources, message: result.message }),
    },
    [
      { source: "ai", field: result.status === "found" ? "found" : result.status === "not_found" ? "notFound" : "errors" },
      ...result.webSources.map((w) => ({
        source: w.source,
        field: (w.outcome === "found" ? "found" : w.outcome === "not_found" ? "notFound" : w.outcome === "unavailable" ? "skipped" : "errors") as "found" | "notFound" | "skipped" | "errors",
      })),
    ],
  );
}

/** Marks a cell whose job kept failing. */
export async function failJob(job: CellJob, message: string) {
  await finish(job, { status: "error", detail: JSON.stringify({ message }) }, [{ source: "", field: "errors" }]);
}

// ---------- history ----------

export async function listRuns(user: Member, tableId: string) {
  const table = await tableFor(user, tableId);
  const runList = await db
    .select()
    .from(runs)
    .where(eq(runs.tableId, table.id))
    .orderBy(desc(runs.startedAt), desc(sql`rowid`))
    .limit(90);
  const counts = runList.length
    ? await db
        .select()
        .from(runCounts)
        .where(and(eq(runCounts.tableId, table.id), inArray(runCounts.runId, runList.map((r) => r.id))))
    : [];
  const totals = await db
    .select({
      source: runCounts.source,
      found: sql<number>`sum(${runCounts.found})`,
      notFound: sql<number>`sum(${runCounts.notFound})`,
      skipped: sql<number>`sum(${runCounts.skipped})`,
      errors: sql<number>`sum(${runCounts.errors})`,
    })
    .from(runCounts)
    .where(eq(runCounts.tableId, table.id))
    .groupBy(runCounts.source);
  return {
    table: { id: table.id, name: table.name },
    runs: runList.map((run) => ({
      id: run.id,
      columnName: run.columnName,
      userEmail: run.userEmail,
      trigger: run.trigger,
      cellCount: run.cellCount,
      startedAt: run.startedAt,
      counts: counts
        .filter((c) => c.runId === run.id)
        .map(({ source, found, notFound, skipped, errors }) => ({ source, found, notFound, skipped, errors })),
    })),
    usage: totals.map((t) => ({
      source: t.source,
      found: Number(t.found),
      notFound: Number(t.notFound),
      skipped: Number(t.skipped),
      errors: Number(t.errors),
    })),
  };
}
