const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

test("production API: login, shared access, keyset pagination, filters, fresh reads and authorization", { timeout: 60000 }, async () => {
  let rows = Array.from({ length: 2156 }, (_, i) => ({ id: crypto.randomUUID(), record_order: 2156 - i, transaction_date: "2026-01-01", jenis: "Pengeluaran", nominal: 1000, kategori: "Test", keterangan: "Test", source: "BRI", sumber_data: "Manual", created_by: i % 2 ? "other" : "owner", recorded_at: "2026-01-01T00:00:00Z", deleted_at: null }));
  const calls = [];
  const writes = [];
  let settingsRow = null; // null = app_settings table not migrated yet
  const database = http.createServer(async (request, response) => {
    calls.push(request.url);
    assert.equal(request.headers.apikey, "sb_secret_test");
    const params = new URL(request.url, "http://localhost").searchParams;
    if (request.url.startsWith("/rest/v1/app_settings")) {
      response.setHeader("Content-Type", "application/json");
      if (!settingsRow) { response.statusCode = 404; return response.end("{}"); }
      if (request.method === "PATCH") {
        let raw = "";
        for await (const chunk of request) raw += chunk;
        const matches = params.get("updated_at") === `eq.${settingsRow.updated_at}`;
        if (matches) Object.assign(settingsRow, JSON.parse(raw));
        return response.end(JSON.stringify(matches ? [settingsRow] : []));
      }
      return response.end(JSON.stringify([settingsRow]));
    }
    if (request.method === "POST" || request.method === "PATCH") {
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const body = JSON.parse(raw);
      writes.push({ method: request.method, body });
      let row;
      if (request.method === "POST") {
        row = { id: crypto.randomUUID(), record_order: 3000, recorded_at: "2026-01-01T00:00:00Z", deleted_at: null, ...body };
        rows.unshift(row);
      } else {
        assert.equal(params.get("deleted_at"), "is.null");
        row = rows.find(r => `eq.${r.id}` === params.get("id") && !r.deleted_at);
        if (row) Object.assign(row, body);
      }
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(row ? [row] : []));
      return;
    }
    let filtered = rows.filter(row => !row.deleted_at);
    if (params.get("created_by")) filtered = filtered.filter(row => `eq.${row.created_by}` === params.get("created_by"));
    for (const filter of params.getAll("transaction_date")) {
      const [op, date] = filter.split(".");
      filtered = filtered.filter(row => op === "gte" ? row.transaction_date >= date : row.transaction_date <= date);
    }
    const cursor = params.get("or")?.match(/record_order\.lt\.(\d+)/);
    if (cursor) filtered = filtered.filter(row => row.record_order < Number(cursor[1]));
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(filtered.slice(0, Number(params.get("limit")))));
  });
  await new Promise(resolve => database.listen(0, "127.0.0.1", resolve));
  const reserve = http.createServer();
  await new Promise(resolve => reserve.listen(0, "127.0.0.1", resolve));
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: { ...process.env, TRANSACTION_STORE: "supabase", SUPABASE_URL: `http://127.0.0.1:${database.address().port}`, SUPABASE_SECRET_KEY: "sb_secret_test", JWT_SECRET: "test-only-secret", CREDENTIALS: JSON.stringify({ owner: "test-password", other: "test-password" }) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", data => { logs += data; });
  child.stderr.on("data", data => { logs += data; });
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${base}/login`)).ok) { ready = true; break; } } catch {}
      if (child.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    assert.ok(ready, logs);
    assert.equal((await fetch(`${base}/api/transactions`)).status, 401);
    const login = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "owner", password: "test-password" }) });
    assert.equal(login.status, 200);
    const cookie = login.headers.get("set-cookie").split(";")[0];
    const get = query => fetch(`${base}/api/transactions?${query}`, { headers: { Cookie: cookie } });
    const response = await get("createdBy=");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const all = (await response.json()).transactions;
    assert.equal(all.length, 2156);
    assert.equal(new Set(all.map(row => row.id)).size, 2156);
    assert.equal(all.reduce((sum, row) => sum + row.nominal, 0), 2156000);
    assert.ok(calls.length >= 6);
    assert.equal((await (await get("createdBy=other")).json()).transactions.length, 1078);
    assert.equal((await (await get("createdBy=&start=2026-01-02")).json()).transactions.length, 0);
    assert.equal((await get("start=2026-02-31")).status, 400);
    assert.equal((await get("start=2026-02-01&end=2026-01-01")).status, 400);
    rows[0].deleted_at = new Date().toISOString();
    assert.equal((await (await get("createdBy=")).json()).transactions.length, 2155);
    rows.unshift({ ...rows[1], id: crypto.randomUUID(), record_order: 2157 });
    assert.equal((await (await get("createdBy=")).json()).transactions.length, 2156);
    const send = (method, path, body, headers = { Cookie: cookie }) => fetch(`${base}/api/transactions${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) });
    const input = { tanggal: "2026-01-03", jenis: "Pengeluaran", nominal: 5000, kategori: "Test", keterangan: " Kopi ", source: "BRI" };
    for (const [method, path] of [["POST", ""], ["PATCH", `/${rows[1].id}`], ["DELETE", `/${rows[1].id}`]]) {
      assert.equal((await send(method, path, input, {})).status, 401);
    }
    for (const bad of [{ nominal: 0 }, { nominal: 1.5 }, { nominal: "5000" }, { jenis: "Lain" }, { tanggal: "2026-02-31" }, { kategori: " " }, { source: "" }, { keterangan: "x".repeat(501) }]) {
      assert.equal((await send("POST", "", { ...input, ...bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal(writes.length, 0);
    const created = await send("POST", "", { ...input, created_by: "other", createdBy: "other", deleted_at: "now" });
    assert.equal(created.status, 201);
    const { transaction } = await created.json();
    assert.equal(transaction.createdBy, "owner");
    assert.equal(transaction.keterangan, "Kopi");
    assert.deepEqual(writes[0].body, { transaction_date: "2026-01-03", jenis: "Pengeluaran", nominal: 5000, kategori: "Test", keterangan: "Kopi", source: "BRI", created_by: "owner", sumber_data: "Dashboard" });
    const updated = await send("PATCH", `/${transaction.id}`, { ...input, nominal: 7000, createdBy: "other" });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).transaction.nominal, 7000);
    assert.equal(writes[1].body.created_by, undefined);
    assert.equal(writes[1].body.sumber_data, undefined);
    assert.equal((await send("PATCH", `/${transaction.id}`, { ...input, nominal: -1 })).status, 400);
    assert.equal((await send("DELETE", `/${transaction.id}`)).status, 200);
    assert.ok(rows[0].deleted_at);
    assert.equal((await send("DELETE", `/${transaction.id}`)).status, 404);
    assert.equal((await send("PATCH", `/${transaction.id}`, input)).status, 404);
    assert.equal((await send("DELETE", "/not-a-uuid")).status, 404);

    const settingsUrl = `${base}/api/settings`;
    const readSettings = async () => (await fetch(settingsUrl, { headers: { Cookie: cookie } })).json();
    const saveSettings = (body, headers = { Cookie: cookie }) => fetch(settingsUrl, { method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    assert.equal((await fetch(settingsUrl)).status, 401);
    assert.equal((await saveSettings({}, {})).status, 401);
    assert.equal((await readSettings()).configured, false);

    const valid = { monthlyStartDay: 25, weekStartDay: "sunday", sources: ["BRI", "Jago"], defaultSource: "Jago", categories: [{ name: "Hobi", keywords: [" Lego ", "", "lego"] }, { name: "Pemasukan", keywords: [] }, { name: "Other Category", keywords: [] }] };
    settingsRow = { data: valid, updated_at: "2026-01-01T00:00:00+00:00" };
    const current = await readSettings();
    assert.equal(current.configured, true);
    for (const bad of [{ monthlyStartDay: 29 }, { monthlyStartDay: "25" }, { weekStartDay: "x" }, { sources: [] }, { sources: ["Bank A"], defaultSource: "Bank A" }, { sources: ["BRI", "bri"], defaultSource: "BRI" }, { defaultSource: "OVO" }, { categories: [{ name: "Hobi", keywords: [] }] }, { categories: [...valid.categories, { name: "hobi", keywords: [] }] }, { categories: [...valid.categories, { name: " ", keywords: [] }] }]) {
      assert.equal((await saveSettings({ settings: { ...valid, ...bad }, updatedAt: current.updatedAt })).status, 400, JSON.stringify(bad));
    }
    assert.equal(settingsRow.updated_at, current.updatedAt);
    const savedResponse = await saveSettings({ settings: { ...valid, monthlyStartDay: 1, extra: true }, updatedAt: current.updatedAt });
    assert.equal(savedResponse.status, 200);
    assert.equal((await savedResponse.json()).settings.monthlyStartDay, 1);
    assert.deepEqual(settingsRow.data.categories[0], { name: "Hobi", keywords: ["lego"] });
    assert.equal(settingsRow.data.extra, undefined);
    assert.equal(settingsRow.updated_by, "owner");
    assert.equal((await saveSettings({ settings: valid, updatedAt: current.updatedAt })).status, 409);

    const invalidLogin = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "owner", password: "wrong" }) });
    assert.equal(invalidLogin.status, 401);
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => child.exitCode !== null ? resolve() : child.once("exit", resolve));
    await new Promise(resolve => database.close(resolve));
  }
});
