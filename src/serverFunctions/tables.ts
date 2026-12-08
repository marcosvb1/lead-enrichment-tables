import { createServerFn } from "@tanstack/react-start";
import { ensureUserMiddleware } from "@every-app/sdk/tanstack-start";
import { z } from "zod";
import * as tables from "@/server/tables";
import * as runs from "@/server/runs";
import { sourceStatus } from "@/server/status";

// Every server function runs behind ensureUserMiddleware: `context.user` is
// the member the Gateway signed in; every query checks their access.
const tableRef = z.object({ tableId: z.string().min(1).max(64) }).strict();

export const getTables = createServerFn()
  .middleware([ensureUserMiddleware])
  .handler(({ context }) => tables.listTables(context.user));

export const createTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.createTableInput.parse(data))
  .handler(({ data, context }) => tables.createTable(context.user, data));

export const updateTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.updateTableInput.parse(data))
  .handler(({ data, context }) => tables.updateTable(context.user, data));

export const deleteTable = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tableRef.parse(data))
  .handler(({ data, context }) => tables.deleteTable(context.user, data.tableId));

export const getTable = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tableRef.parse(data))
  .handler(async ({ data, context }) => {
    try {
      return { found: true as const, ...(await tables.getTable(context.user, data.tableId)) };
    } catch (error) {
      if (error instanceof Error && "status" in error && error.status === 404) return { found: false as const };
      throw error;
    }
  });

export const getSourceStatus = createServerFn()
  .middleware([ensureUserMiddleware])
  .handler(() => sourceStatus());

export const getCellDetail = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.cellRefInput.parse(data))
  .handler(({ data, context }) => tables.getCellDetail(context.user, data));

export const addColumn = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.addColumnInput.parse(data))
  .handler(({ data, context }) => tables.addColumn(context.user, data));

export const updateColumn = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.updateColumnInput.parse(data))
  .handler(({ data, context }) => tables.updateColumn(context.user, data));

export const moveColumn = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.moveColumnInput.parse(data))
  .handler(({ data, context }) => tables.moveColumn(context.user, data));

export const deleteColumn = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.columnRefInput.parse(data))
  .handler(({ data, context }) => tables.deleteColumn(context.user, data));

export const addRows = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.addRowsInput.parse(data))
  .handler(({ data, context }) => tables.addRows(context.user, data));

export const importCsv = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.importCsvInput.parse(data))
  .handler(({ data, context }) => tables.importCsv(context.user, data));

export const updateCell = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.updateCellInput.parse(data))
  .handler(({ data, context }) => tables.updateCell(context.user, data));

export const deleteRows = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tables.deleteRowsInput.parse(data))
  .handler(({ data, context }) => tables.deleteRows(context.user, data));

export const runColumn = createServerFn({ method: "POST" })
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => runs.runColumnInput.parse(data))
  .handler(({ data, context }) => runs.runColumn(context.user, data));

export const getRuns = createServerFn()
  .middleware([ensureUserMiddleware])
  .validator((data: unknown) => tableRef.parse(data))
  .handler(async ({ data, context }) => {
    try {
      return { found: true as const, ...(await runs.listRuns(context.user, data.tableId)) };
    } catch (error) {
      if (error instanceof Error && "status" in error && error.status === 404) return { found: false as const };
      throw error;
    }
  });
