// Authorization: who may read and change which tables.
import { startRuntime, expect } from "/home/user/oss-new/control/runtime/index.mjs";
import { addRows, createTable, json } from "./helpers.mjs";

const runtime = await startRuntime();
try {
  await runtime.assertPrivateAccess(["/", "/api/tables", "/health"]);

  // A private table: only its creator reads or changes it.
  const secret = await createTable(runtime, "owner", { name: "Board prospects", kind: "company" });
  expect((await addRows(runtime, "owner", secret, [{ "Company name": "Quietcorp" }])).status).toBe(201);
  const memberList = await (await runtime.fetch("/api/tables", { role: "member" })).json();
  expect(memberList.tables.map((table) => table.name)).not.toContain("Board prospects");
  for (const path of [`/api/tables/${secret}`, `/api/tables/${secret}/export`]) {
    const response = await runtime.fetch(path, { role: "member" });
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Quietcorp");
  }
  expect((await addRows(runtime, "member", secret, [{ "Company name": "Intruder" }])).status).toBe(404);
  expect((await runtime.fetch(`/api/tables/${secret}`, { role: "member", method: "PATCH", ...json({ shared: true }) })).status).toBe(404);
  expect((await runtime.fetch(`/api/tables/${secret}`, { role: "member", method: "DELETE" })).status).toBe(404);
  const owned = await (await runtime.fetch(`/api/tables/${secret}`, { role: "owner" })).json();
  expect(owned.rows.map((row) => row.values["Company name"])).toEqual(["Quietcorp"]);

  // Anonymous callers and other organizations are refused.
  for (const role of [undefined, "outsider"]) {
    for (const path of [`/api/tables/${secret}`, `/api/tables/${secret}/export`, `/tables/${secret}`]) {
      const response = await runtime.fetch(path, { role });
      expect([401, 403]).toContain(response.status);
    }
    const write = await runtime.fetch("/api/tables", { role, method: "POST", ...json({ name: "x", kind: "company" }) });
    expect([401, 403]).toContain(write.status);
  }

  // The member's browser gets no sign of the private table.
  const memberPage = await (await runtime.context("member")).newPage();
  await memberPage.goto(`/tables/${secret}`);
  await expect(memberPage.getByTestId("table-not-found")).toBeVisible();
  await expect(memberPage.getByText("Quietcorp")).toHaveCount(0);
  await memberPage.goto("/");
  await expect(memberPage.getByText("Board prospects")).toHaveCount(0);

  // A shared table: every member reads and edits it, only creator or admin manages it.
  const shared = await createTable(runtime, "member", { name: "Partner list", kind: "person", shared: true });
  expect((await addRows(runtime, "member", shared, [{ "Full name": "Ines Duarte" }])).status).toBe(201);
  expect((await addRows(runtime, "owner", shared, [{ "Full name": "Tom Okafor" }])).status).toBe(201);
  const ownerView = await (await runtime.fetch(`/api/tables/${shared}`, { role: "owner" })).json();
  expect(ownerView.rows.map((row) => row.values["Full name"]).sort()).toEqual(["Ines Duarte", "Tom Okafor"]);
  expect((await runtime.fetch(`/api/tables/${shared}`, { role: "outsider" })).status).not.toBe(200);
  // The admin (owner role) may rename it; another plain member could not.
  expect((await runtime.fetch(`/api/tables/${shared}`, { role: "owner", method: "PATCH", ...json({ name: "Partners" }) })).status).toBe(200);

  const ownerShared = await createTable(runtime, "owner", { name: "Org pipeline", kind: "company", shared: true });
  for (const change of [{ name: "Mine now" }, { shared: false }]) {
    const response = await runtime.fetch(`/api/tables/${ownerShared}`, { role: "member", method: "PATCH", ...json(change) });
    expect(response.status).toBe(403);
  }
  expect((await runtime.fetch(`/api/tables/${ownerShared}`, { role: "member", method: "DELETE" })).status).toBe(403);
  expect((await addRows(runtime, "member", ownerShared, [{ "Company name": "Brightloop" }])).status).toBe(201);
  expect((await runtime.fetch(`/api/tables/${ownerShared}/export`, { role: "member" })).status).toBe(200);

  // In the browser the member edits the shared table but has no settings menu.
  await memberPage.goto(`/tables/${ownerShared}`);
  await expect(memberPage.getByRole("heading", { name: "Org pipeline" })).toBeVisible();
  await expect(memberPage.getByText("Brightloop")).toBeVisible();
  await expect(memberPage.getByTestId("table-settings")).toHaveCount(0);
  await expect(memberPage.getByTestId("add-row-button")).toBeVisible();

  // The admin may delete a member's shared table; a member's private one stays out of reach.
  const memberPrivate = await createTable(runtime, "member", { name: "My drafts", kind: "company" });
  expect((await runtime.fetch(`/api/tables/${memberPrivate}`, { role: "owner" })).status).toBe(404);
  expect((await runtime.fetch(`/api/tables/${shared}`, { role: "owner", method: "DELETE" })).status).toBe(200);
  expect((await runtime.fetch(`/api/tables/${shared}`, { role: "member" })).status).toBe(404);

  // No sign-in of the app's own.
  for (const path of ["/login", "/signin", "/sign-in", "/signup", "/logout", "/auth/login", "/register"]) {
    expect((await runtime.fetch(path, { role: "member" })).status).toBe(404);
  }
  await memberPage.goto("/");
  await expect(memberPage.locator('input[type="password"]')).toHaveCount(0);
} finally {
  await runtime.close();
}
