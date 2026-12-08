// Shared pieces of the acceptance suites.
import { expect } from "/home/user/oss-new/control/runtime/index.mjs";

export const json = (body) => ({
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export async function createTable(runtime, role, body) {
  const response = await runtime.fetch("/api/tables", { role, method: "POST", ...json(body) });
  expect(response.status).toBe(201);
  return (await response.json()).table.id;
}

export async function addRows(runtime, role, tableId, rows) {
  return runtime.fetch(`/api/tables/${tableId}/rows`, { role, method: "POST", ...json({ rows }) });
}

/** Opens a Base UI select and picks the option with this exact name. */
export async function pick(page, trigger, name) {
  await trigger.click();
  await page.getByRole("option", { name, exact: true }).click();
}

export function cell(page, row, column) {
  return page.getByTestId("grid-row").nth(row).locator(`[data-column="${column}"]`);
}

export async function columnAction(page, column, action) {
  await page.getByTestId(`column-menu-${column}`).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

export async function openAddColumn(page, name, type) {
  await page.getByTestId("add-column-button").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Column name").fill(name);
  await pick(page, dialog.getByTestId("column-type"), type);
  return dialog;
}

export async function editCell(page, row, column, value) {
  await cell(page, row, column).click();
  const editor = page.getByTestId("cell-editor");
  await editor.fill(value);
  await editor.press("Enter");
  await expect(editor).toHaveCount(0);
}

// A Gateway that has Exa and Serper keys and a default AI model, and no
// Context.dev key. It records every call so the suite can see which
// sources a run reached. GET /__ai?on=0 takes the AI model away.
export const FAKE_GATEWAY_NAME = "fake-gateway";
export const FAKE_GATEWAY = `
const calls = [];
let aiOn = true;
const ready = new Set(["exa", "serper"]);
const refuse = (code, extra = {}) => Response.json(
  { error: "Service Unavailable", code, message: "Not set up on this Gateway.", ...extra },
  { status: 503, headers: { "x-everyapp-error": code } });
const slug = (text) => (text.toLowerCase().match(/[a-z0-9]+/g) || ["x"])[0];
export default { async fetch(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/__calls") return Response.json(calls);
  if (path === "/__ai") { aiOn = url.searchParams.get("on") === "1"; return new Response("ok"); }
  const body = request.method === "GET" ? null : await request.text();
  calls.push({ method: request.method, path, body });
  const integration = path.match(/^\\/api\\/integrations\\/([^/]+)(\\/.*)?$/);
  if (integration) {
    const [, id, rest] = integration;
    if (!ready.has(id)) return refuse("integration_not_configured");
    if (!rest) return Response.json({ requested: true, configured: true, ready: true });
    if (id === "exa") {
      const query = JSON.parse(body || "{}").query || "";
      const name = slug(query);
      return Response.json({ results: [{
        title: name + " on LinkedIn",
        url: "https://www.linkedin.com/company/" + name,
        text: name + " builds finance software for companies.",
      }] });
    }
    return Response.json({ organic: [] });
  }
  if (path.startsWith("/api/ai/")) {
    if (!aiOn) return refuse("ai_default_not_configured", {
      setup: "Set a default AI model on the Gateway.", settings: ["OPENROUTER_API_KEY"],
      command: "everyapp provider add openrouter" });
    const asked = JSON.stringify(JSON.parse(body || "{}").messages || []);
    const answer = asked.includes("industry") ? "Financial software" : "Yes";
    return Response.json({ id: "c1", object: "chat.completion", model: "test",
      choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant",
        content: JSON.stringify({ answer, reasoning: "Its website sells invoicing software to finance teams at other companies." }) } }] });
  }
  return refuse("integration_not_configured");
} };`;

export function fakeGatewayOptions() {
  return {
    bindings: { EVERY_APP_GATEWAY: { type: "worker", worker: FAKE_GATEWAY_NAME } },
    workers: [{ config: { name: FAKE_GATEWAY_NAME, compatibilityDate: "2025-09-02",
      manifest: { mainModule: "fake.mjs", modules: { "fake.mjs": { type: "esm", contents: FAKE_GATEWAY } } } } }],
  };
}

export async function fakeGateway(runtime, path) {
  const worker = await runtime.mf.getWorker(FAKE_GATEWAY_NAME);
  return worker.fetch(`http://fake${path}`);
}
