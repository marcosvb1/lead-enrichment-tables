// Persistence: tables, cells and run results survive a restart.
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import { addRows, cell, columnAction, createTable, editCell, openAddColumn, pick } from "./helpers.mjs";

const runtime = await startRuntime();
try {
  const tableId = await createTable(runtime, "owner", { name: "Conference leads", kind: "person" });
  expect((await addRows(runtime, "owner", tableId, [
    { "Full name": "Ana Ruiz", Company: "Ledgerly", "Company domain": "ledgerly.io" },
    { "Full name": "Marek Novak", Company: "Paysway", "Company domain": "paysway.com" },
  ])).status).toBe(201);

  let page = await (await runtime.context("owner")).newPage();
  await page.goto(`/tables/${tableId}`);
  await editCell(page, 1, "Company", "Paysway Ltd");
  const dialog = await openAddColumn(page, "Work email", "Enrichment");
  await pick(page, dialog.getByTestId("enrich-data-point"), "Work email");
  await dialog.getByTestId("column-save").click();
  await columnAction(page, "Work email", "Run all rows");
  // No source has a key here, so every cell ends as not found.
  await expect(cell(page, 0, "Work email")).toHaveText("Not found", { timeout: 20_000 });
  await expect(cell(page, 1, "Work email")).toHaveText("Not found", { timeout: 20_000 });

  await runtime.restart();

  const read = await runtime.fetch(`/api/tables/${tableId}`, { role: "owner" });
  expect(read.status).toBe(200);
  const body = await read.json();
  expect(body.table.name).toBe("Conference leads");
  expect(body.rows.map((row) => row.values.Company)).toEqual(["Ledgerly", "Paysway Ltd"]);
  page = await (await runtime.context("owner")).newPage();
  await page.goto(`/tables/${tableId}`);
  await expect(cell(page, 0, "Full name")).toHaveText("Ana Ruiz");
  await expect(cell(page, 1, "Company")).toHaveText("Paysway Ltd");
  await expect(cell(page, 0, "Work email")).toHaveText("Not found");
  await page.goto(`/tables/${tableId}/runs`);
  await expect(page.getByTestId("run-item")).toHaveCount(1);
} finally {
  await runtime.close();
}
