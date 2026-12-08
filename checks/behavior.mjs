// Behavior: every frozen feature's main path, through the packaged release.
import { readFile } from "node:fs/promises";
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import {
  cell, columnAction, editCell, fakeGateway, fakeGatewayOptions, openAddColumn, pick,
} from "./helpers.mjs";

const CSV = [
  "Company name,Domain,Country",
  "Ledgerly,https://www.ledgerly.io,US",
  "Paysway,paysway.com,UK",
  '"Fundmill, Inc.",https://fundmill.co/about,US',
].join("\n");

const PROSPECTS = ["North", "Bright", "Clear", "Ever", "Silver", "Harbor"].flatMap((start) =>
  ["ledger", "pay", "fund", "vault", "bank"].map((end) => start + end)).map((name, i) => ({
  "Company name": name, Domain: `${name.toLowerCase()}.com`, "HQ country": ["US", "UK", "DE"][i % 3],
}));

const runtime = await startRuntime(fakeGatewayOptions());
try {
  const context = await runtime.context("owner", { acceptDownloads: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();

  // F001: list page, empty state, create a company table.
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tables", exact: true })).toBeVisible();
  await runtime.assertBackLink(page);
  await expect(page.getByTestId("tables-empty")).toBeVisible();
  await page.getByTestId("new-table-button").click();
  const create = page.getByRole("dialog");
  await create.getByLabel("Name").fill("Fintech accounts");
  await create.getByRole("radio", { name: "Companies" }).click();
  await Promise.all([page.waitForURL(/\/tables\/[^/]+$/), create.getByTestId("create-table-submit").click()]);
  const tableId = new URL(page.url()).pathname.split("/").pop();
  await expect(page.getByRole("heading", { name: "Fintech accounts" })).toBeVisible();
  await expect(page.getByTestId("column-menu-Company name")).toBeVisible();
  await expect(page.getByTestId("column-menu-Domain")).toBeVisible();

  // F001: CSV import maps headers to columns and makes new ones.
  await page.getByTestId("import-csv-input").setInputFiles({ name: "accounts.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  const importDialog = page.getByRole("dialog");
  await expect(importDialog.getByTestId("mapping-Country")).toContainText("New column");
  await expect(importDialog.getByTestId("mapping-Domain")).toContainText("Domain");
  await importDialog.getByTestId("import-confirm").click();
  await expect(page.getByTestId("grid-row")).toHaveCount(3);
  await expect(page.getByTestId("column-menu-Country")).toBeVisible();
  await expect(cell(page, 2, "Company name")).toHaveText("Fundmill, Inc.");

  // F001: a typed column and an inline edit.
  let dialog = await openAddColumn(page, "Employees", "Number");
  await dialog.getByTestId("column-save").click();
  await expect(page.getByTestId("column-menu-Employees")).toBeVisible();
  await editCell(page, 0, "Employees", "120");
  await expect(cell(page, 0, "Employees")).toHaveText("120");
  await cell(page, 1, "Employees").click();
  await page.getByTestId("cell-editor").fill("lots");
  await page.getByTestId("cell-editor").press("Enter");
  await expect(page.getByText("Employees takes a number")).toBeVisible();
  await page.getByTestId("cell-editor").press("Escape");
  await expect(cell(page, 1, "Employees")).toHaveText("");

  // F001: sort, rename and reorder a column.
  await columnAction(page, "Company name", "Sort descending");
  await expect(cell(page, 0, "Company name")).toHaveText("Paysway");
  await columnAction(page, "Company name", "Sort ascending");
  await expect(cell(page, 0, "Company name")).toHaveText("Fundmill, Inc.");
  await columnAction(page, "Company name", "Clear sort");
  await expect(cell(page, 0, "Company name")).toHaveText("Ledgerly");
  await columnAction(page, "Country", "Rename");
  await page.getByRole("dialog").getByLabel("Column name").fill("HQ country");
  await page.getByRole("dialog").getByTestId("rename-save").click();
  await expect(page.getByTestId("column-menu-HQ country")).toBeVisible();
  await columnAction(page, "HQ country", "Move left");
  const headers = page.getByTestId("column-header");
  await expect(headers.nth(1)).toHaveAttribute("data-column", "HQ country");
  await columnAction(page, "HQ country", "Move right");
  await expect(headers.nth(2)).toHaveAttribute("data-column", "HQ country");

  // F003: a formula column, recomputed when its input changes.
  dialog = await openAddColumn(page, "Website domain", "Formula");
  await pick(page, dialog.getByTestId("formula-fn"), "Extract domain");
  await dialog.getByTestId("formula-input-Domain").click();
  await dialog.getByTestId("column-save").click();
  await expect(cell(page, 0, "Website domain")).toHaveText("ledgerly.io");
  await expect(cell(page, 2, "Website domain")).toHaveText("fundmill.co");
  await editCell(page, 1, "Domain", "https://www.payswayhq.com/pricing");
  await expect(cell(page, 1, "Website domain")).toHaveText("payswayhq.com");

  // F002 + F004: an enrichment column with a waterfall and a run condition.
  dialog = await openAddColumn(page, "LinkedIn page", "Enrichment");
  await pick(page, dialog.getByTestId("enrich-data-point"), "Profile URL");
  await expect(dialog.getByTestId("input-company")).toContainText("Company name");
  await expect(dialog.getByTestId("input-domain")).toContainText("Domain");
  const sources = dialog.getByTestId("source-item");
  await expect(sources.nth(0)).toContainText("Context.dev");
  await expect(sources.nth(0)).toContainText("Not set up");
  await expect(sources.nth(1)).toContainText("Exa");
  await expect(sources.nth(2)).toContainText("Serper");
  await dialog.getByTestId("auto-run").click();
  await pick(page, dialog.getByTestId("run-if-column"), "Domain");
  await pick(page, dialog.getByTestId("run-if-op"), "is not empty");
  await dialog.getByTestId("column-save").click();
  await columnAction(page, "LinkedIn page", "Run all rows");
  await expect(cell(page, 0, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/ledgerly", { timeout: 20_000 });
  await expect(cell(page, 1, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/paysway", { timeout: 20_000 });
  await expect(cell(page, 2, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/fundmill", { timeout: 20_000 });
  const calls = await (await fakeGateway(runtime, "/__calls")).json();
  expect(calls.filter((call) => call.path.startsWith("/api/integrations/exa/")).length).toBe(3);
  expect(calls.filter((call) => call.path.startsWith("/api/integrations/serper/")).length).toBe(0);
  await cell(page, 0, "LinkedIn page").click();
  const sheet = page.getByTestId("cell-sheet");
  await expect(sheet).toContainText("Found");
  await expect(sheet).toContainText("Exa");
  // F005: copy one cell's value.
  await sheet.getByRole("button", { name: "Copy" }).click();
  await expect(sheet.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("https://www.linkedin.com/company/ledgerly");
  // F002: re-run a single cell.
  await sheet.getByTestId("run-cell").click();
  await expect(sheet).toContainText("Found", { timeout: 20_000 });
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // F003 + F004: an AI column with web research that runs on its own.
  dialog = await openAddColumn(page, "Sells to businesses", "AI");
  await dialog.getByTestId("ai-prompt").fill("Does {{Company name}} at {{Domain}} sell to other businesses?");
  await pick(page, dialog.getByTestId("ai-output"), "Yes/No");
  await dialog.getByTestId("ai-web").click();
  await dialog.getByTestId("auto-run").click();
  await dialog.getByTestId("column-save").click();
  await columnAction(page, "Sells to businesses", "Run all rows");
  for (const row of [0, 1, 2]) await expect(cell(page, row, "Sells to businesses")).toHaveText("Yes", { timeout: 20_000 });
  await cell(page, 0, "Sells to businesses").click();
  await expect(page.getByTestId("cell-sheet")).toContainText("invoicing software");
  await expect(page.getByTestId("cell-sheet").getByRole("link", { name: /linkedin\.com/ })).toBeVisible();
  await page.keyboard.press("Escape");

  // F004: a new row runs automatically; missing inputs and the condition skip it.
  await page.getByTestId("add-row-button").click();
  await expect(page.getByTestId("grid-row")).toHaveCount(4);
  await editCell(page, 3, "Company name", "Novabank");
  await expect(cell(page, 3, "LinkedIn page")).toHaveText("Skipped", { timeout: 20_000 });
  await expect(cell(page, 3, "Sells to businesses")).toHaveText("Skipped", { timeout: 20_000 });
  await editCell(page, 3, "Domain", "novabank.com");
  await expect(cell(page, 3, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/novabank", { timeout: 20_000 });
  await expect(cell(page, 3, "Sells to businesses")).toHaveText("Yes", { timeout: 20_000 });
  await expect(cell(page, 3, "Website domain")).toHaveText("novabank.com");

  // F003: edit the prompt and re-run.
  await columnAction(page, "Sells to businesses", "Edit settings");
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Column name").fill("Industry");
  await dialog.getByTestId("ai-prompt").fill("What industry is {{Company name}} in?");
  await pick(page, dialog.getByTestId("ai-output"), "Text");
  await dialog.getByTestId("column-save").click();
  await columnAction(page, "Industry", "Run all rows");
  await expect(cell(page, 0, "Industry")).toHaveText("Financial software", { timeout: 20_000 });

  // F003: without an AI model, the column says what to set up.
  await fakeGateway(runtime, "/__ai?on=0");
  await columnAction(page, "Industry", "Run all rows");
  await expect(page.getByTestId("ai-setup-alert")).toContainText("Set a default AI model on the Gateway.", { timeout: 20_000 });
  await fakeGateway(runtime, "/__ai?on=1");
  await columnAction(page, "Industry", "Run all rows");
  await expect(page.getByTestId("ai-setup-alert")).toHaveCount(0, { timeout: 20_000 });
  await expect(cell(page, 0, "Industry")).toHaveText("Financial software", { timeout: 20_000 });

  // F004: run history with per-source counts.
  await Promise.all([page.waitForURL(/\/runs$/), page.getByTestId("runs-link").click()]);
  await expect(page.getByRole("heading", { name: "Run history" })).toBeVisible();
  await runtime.assertBackLink(page);
  expect(await page.getByTestId("run-item").count()).toBeGreaterThanOrEqual(6);
  await expect(page.getByTestId("run-item").first()).toContainText("owner@example.test");
  await expect(page.getByTestId("run-item").first()).toContainText("Industry");
  await expect(page.getByTestId("usage-exa")).toContainText("Exa");
  await expect(page.getByTestId("usage-context")).toContainText("Context.dev");
  await expect(page.getByTestId("usage-context").getByTestId("count-skipped")).not.toHaveText("0");
  await expect(page.getByTestId("usage-exa").getByTestId("count-found")).not.toHaveText("0");
  await page.goBack();
  await expect(page.getByTestId("grid-row")).toHaveCount(4);

  // F005: export the whole table, then the filtered rows and visible columns.
  const exportAs = async (item) => {
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      (async () => {
        await page.getByTestId("export-menu").click();
        await page.getByRole("menuitem", { name: item }).click();
      })(),
    ]);
    return readFile(await download.path(), "utf8");
  };
  const whole = (await exportAs("Whole table")).trim().split(/\r?\n/);
  expect(whole[0]).toBe("Company name,Domain,HQ country,Employees,Website domain,LinkedIn page,Industry");
  expect(whole).toHaveLength(5);
  expect(whole[1]).toContain("Ledgerly,https://www.ledgerly.io,US,120,ledgerly.io");
  expect(whole.join("\n")).toContain('"Fundmill, Inc."');
  await columnAction(page, "Employees", "Hide");
  await expect(page.getByTestId("column-menu-Employees")).toHaveCount(0);
  await pick(page, page.getByTestId("filter-column"), "HQ country");
  await page.getByTestId("filter-value").fill("US");
  await expect(page.getByTestId("grid-row")).toHaveCount(2);
  const view = (await exportAs("Current view")).trim().split(/\r?\n/);
  expect(view[0]).toBe("Company name,Domain,HQ country,Website domain,LinkedIn page,Industry");
  expect(view).toHaveLength(3);
  const response = await runtime.fetch(`/api/tables/${tableId}/export`, { role: "owner" });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/csv");
  expect((await response.text()).split(/\r?\n/)[0]).toContain("Company name,Domain");
  await page.getByTestId("filter-clear").click();
  await expect(page.getByTestId("grid-row")).toHaveCount(4);
  await page.getByTestId("columns-menu").click();
  await page.getByRole("menuitemcheckbox", { name: "Employees" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("column-menu-Employees")).toBeVisible();

  // F001: select and delete rows; delete a column; pagination.
  await page.getByTestId("grid-row").nth(3).getByTestId("select-row").click();
  await page.getByTestId("delete-selected").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("grid-row")).toHaveCount(3);
  await columnAction(page, "Employees", "Delete column");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("column-menu-Employees")).toHaveCount(0);
  const many = await runtime.fetch(`/api/tables/${tableId}/rows`, {
    role: "owner", method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ rows: PROSPECTS }),
  });
  expect(many.status).toBe(201);
  await page.reload();
  await expect(page.getByTestId("page-info")).toHaveText("1–25 of 33");
  await page.getByTestId("page-next").click();
  await expect(page.getByTestId("page-info")).toHaveText("26–33 of 33");
  await expect(page.getByTestId("grid-row")).toHaveCount(8);
  await page.getByTestId("grid-row").first().getByTestId("select-row").click();
  await page.getByTestId("select-page").click();
  await page.getByTestId("delete-selected").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByTestId("page-info")).toHaveText("1–25 of 25");

  // F001: share with the organization; the list shows it with its row count.
  await page.getByTestId("table-settings").click();
  await page.getByRole("menuitem", { name: "Share with organization" }).click();
  await expect(page.getByTestId("sharing-badge")).toHaveText("Shared");
  await page.goto("/");
  const card = page.getByTestId("table-card").filter({ hasText: "Fintech accounts" });
  await expect(card).toContainText("25 rows");
  await expect(card).toContainText("Shared");

  // A phone-sized smoke.
  const phone = await runtime.context("member", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const small = await phone.newPage();
  await small.goto("/");
  await expect(small.getByRole("heading", { name: "Tables", exact: true })).toBeVisible();
  await small.getByTestId("table-card").filter({ hasText: "Fintech accounts" }).click();
  await expect(small.getByRole("heading", { name: "Fintech accounts" })).toBeVisible();
  await expect(small.getByTestId("grid-row").first()).toBeVisible();

  // The public picture: the enriched table.
  await page.goto(`/tables/${tableId}`);
  await expect(cell(page, 0, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/ledgerly");
  await expect(page.getByText(/^(Queued|Running)$/)).toHaveCount(0, { timeout: 30_000 });
  await expect(cell(page, 5, "LinkedIn page")).toHaveText("https://www.linkedin.com/company/northfund");
  await runtime.screenshot(page);
} finally {
  await runtime.close();
}
