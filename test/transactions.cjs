const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");

test("production API: login, shared access, keyset pagination, filters, fresh reads and authorization", { timeout: 60000 }, async () => {
  let rows = Array.from({ length: 2156 }, (_, i) => ({ id: crypto.randomUUID(), record_order: 2156 - i, transaction_date: "2026-01-01", jenis: "Pengeluaran", nominal: 1000, kategori: "Test", keterangan: "Test", source: "BRI", sumber_data: "Manual", created_by: i % 2 ? "other" : "owner", recorded_at: "2026-01-01T00:00:00Z", deleted_at: null }));
  const calls = [];
  const database = http.createServer((request, response) => {
    calls.push(request.url);
    assert.equal(request.headers.apikey, "sb_secret_test");
    const params = new URL(request.url, "http://localhost").searchParams;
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
    const invalidLogin = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "owner", password: "wrong" }) });
    assert.equal(invalidLogin.status, 401);
  } finally {
    child.kill("SIGTERM");
    await new Promise(resolve => child.exitCode !== null ? resolve() : child.once("exit", resolve));
    await new Promise(resolve => database.close(resolve));
  }
});
