const { test } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { spawn } = require("node:child_process");

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const close = (server) => new Promise((resolve) => server.close(resolve));

test("AI input: auth, provider switch, provider requests, draft cleanup and errors", { timeout: 60000 }, async () => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  let settingsRow = null; // null = app_settings not migrated yet
  let replies = []; // queued provider answers: { status, content }
  const aiCalls = [];
  let transactionWrites = 0;

  // One fake server stands in for Supabase, DeepSeek and Gemini.
  const upstream = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body = !raw.length ? null : request.headers["content-type"]?.includes("json") ? JSON.parse(raw) : raw;
    response.setHeader("Content-Type", "application/json");
    if (request.url.startsWith("/rest/v1/app_settings")) {
      if (!settingsRow) { response.statusCode = 404; return response.end("{}"); }
      if (request.method === "PATCH") Object.assign(settingsRow, body);
      return response.end(JSON.stringify([settingsRow]));
    }
    if (request.url.startsWith("/rest/v1/")) {
      if (request.method !== "GET") transactionWrites += 1;
      return response.end("[]");
    }
    aiCalls.push({ url: request.url, headers: request.headers, body });
    const reply = replies.shift() || { status: 500 };
    response.statusCode = reply.status || 200;
    const answered = request.url.includes(":generateContent")
      ? { candidates: [{ content: { parts: [{ text: reply.content }] } }] }
      : request.url === "/v1/tools/asr"
        ? { text: reply.content }
        : { choices: [{ message: { content: reply.content } }] };
    response.end(JSON.stringify(answered));
  });
  const upstreamUrl = `http://127.0.0.1:${await listen(upstream)}`;
  const reserve = http.createServer();
  const port = await listen(reserve);
  await close(reserve);

  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: {
      ...process.env,
      TRANSACTION_STORE: "supabase", SUPABASE_URL: upstreamUrl, SUPABASE_SECRET_KEY: "sb_secret_test",
      JWT_SECRET: "test-only-secret", CREDENTIALS: JSON.stringify({ owner: "test-password" }),
      DEEPSEEK_API_KEY: "ds-test", DEEPSEEK_BASE_URL: upstreamUrl, DEEPSEEK_MODEL: "",
      GEMINI_API_KEY: "gm-test", GEMINI_BASE_URL: upstreamUrl, GEMINI_MODEL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (data) => { logs += data; });
  child.stderr.on("data", (data) => { logs += data; });
  const base = `http://127.0.0.1:${port}`;

  try {
    let ready = false;
    for (let i = 0; i < 100 && !ready && child.exitCode === null; i += 1) {
      try { ready = (await fetch(`${base}/login`)).ok; } catch {}
      if (!ready) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.ok(ready, logs);

    assert.equal((await fetch(`${base}/api/ai`)).status, 401);
    assert.equal((await fetch(`${base}/api/ai`, { method: "POST", body: "{}" })).status, 401);
    const login = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: "owner", password: "test-password" }) });
    const headers = { "Content-Type": "application/json", Cookie: login.headers.get("set-cookie").split(";")[0] };
    const parse = (text) => fetch(`${base}/api/ai`, { method: "POST", headers, body: JSON.stringify({ text }) });
    const answer = (...transactions) => ({ content: JSON.stringify({ transactions }) });

    assert.deepEqual(await (await fetch(`${base}/api/ai`, { headers })).json(), { providers: { deepseek: true, gemini: true } });
    for (const bad of ["", "   ", "x".repeat(1001), 5]) assert.equal((await parse(bad)).status, 400);
    assert.equal(aiCalls.length, 0);

    // DeepSeek is the default; model output is cleaned up field by field.
    replies = [answer(
      { tanggal: "2999-01-01", jenis: "x", nominal: "20000", kategori: "food & beverage", keterangan: "Kopi\nsusu", source: "gopay" },
      { tanggal: "2000-01-02", jenis: "Pemasukan", nominal: -5, kategori: "Ngawur", keterangan: "gaji", source: "OVO" },
    )];
    const first = await parse("kopi susu 20rb gopay, gaji");
    assert.equal(first.status, 200, logs);
    assert.deepEqual(await first.json(), {
      provider: "DeepSeek",
      transactions: [
        { jenis: "Pengeluaran", keterangan: "Kopi susu", nominal: 20000, tanggal: today, kategori: "Food & Beverage", source: "GoPay" },
        { jenis: "Pemasukan", keterangan: "gaji", nominal: null, tanggal: "2000-01-02", kategori: "Pemasukan", source: "BRI" },
      ],
    });
    const [deepseek] = aiCalls;
    assert.equal(deepseek.url, "/chat/completions");
    assert.equal(deepseek.headers.authorization, "Bearer ds-test");
    assert.equal(deepseek.body.model, "deepseek-flash");
    assert.deepEqual(deepseek.body.thinking, { type: "disabled" });
    assert.deepEqual(deepseek.body.response_format, { type: "json_object" });
    assert.match(deepseek.body.messages[0].content, /json/);
    assert.ok(deepseek.body.messages[0].content.includes(today));
    assert.equal(deepseek.body.messages[1].content, "kopi susu 20rb gopay, gaji");

    for (const [upstreamStatus, status, message] of [[402, 402, /Saldo DeepSeek habis/], [429, 429, /Batas pemakaian DeepSeek/], [401, 502, /API key DeepSeek ditolak/], [500, 502, /\(500\)/]]) {
      replies = [{ status: upstreamStatus }];
      const failed = await parse("kopi 20rb");
      assert.equal(failed.status, status);
      assert.match((await failed.json()).error, message);
    }

    // Blank content is retried once.
    aiCalls.length = 0;
    replies = [{ content: "   " }, answer()];
    assert.deepEqual((await (await parse("halo")).json()).transactions, []);
    assert.equal(aiCalls.length, 2);
    replies = [{ content: "" }, { content: "bukan json" }];
    assert.equal((await parse("kopi 20rb")).status, 502);

    // Voice: a WAV body is transcribed by the same provider.
    const wav = Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE"), Buffer.alloc(100)]);
    const upload = (audio) => fetch(`${base}/api/ai`, { method: "POST", headers: { ...headers, "Content-Type": "audio/wav" }, body: audio });
    aiCalls.length = 0;
    assert.equal((await upload(Buffer.from("not audio".repeat(20)))).status, 400);
    assert.equal((await upload(Buffer.concat([wav, Buffer.alloc(3 * 1024 * 1024)]))).status, 413);
    assert.equal(aiCalls.length, 0);
    replies = [{ content: " makan 20 ribu " }];
    assert.deepEqual(await (await upload(wav)).json(), { provider: "DeepSeek", text: "makan 20 ribu" });
    assert.equal(aiCalls[0].url, "/v1/tools/asr");
    assert.equal(aiCalls[0].headers.authorization, "Bearer ds-test");
    assert.match(aiCalls[0].headers["content-type"], /^multipart\/form-data; boundary=/);
    assert.ok(aiCalls[0].body.includes('name="file"; filename="speech.wav"'));
    assert.ok(aiCalls[0].body.includes(wav));
    replies = [{ status: 402 }];
    assert.equal((await upload(wav)).status, 402);

    // The saved setting switches to Gemini; keyword rules win and stay on the server.
    const settings = {
      aiProvider: "gemini", monthlyStartDay: 25, weekStartDay: "monday", sources: ["Cash", "Jago"], defaultSource: "Jago",
      categories: [{ name: "Hobi", keywords: ["lego"] }, { name: "Pemasukan", keywords: [] }, { name: "Other Category", keywords: [] }],
    };
    settingsRow = { data: settings, updated_at: "2026-01-01T00:00:00+00:00" };
    aiCalls.length = 0;
    replies = [answer({ jenis: "Pengeluaran", nominal: 50000, kategori: "Other Category", keterangan: "beli Lego, murah", source: "x" })];
    assert.deepEqual(await (await parse("beli lego 50rb")).json(), {
      provider: "Gemini",
      transactions: [{ jenis: "Pengeluaran", keterangan: "beli Lego, murah", nominal: 50000, tanggal: today, kategori: "Hobi", source: "Jago" }],
    });
    const [gemini] = aiCalls;
    assert.equal(gemini.url, "/v1beta/models/gemini-3.5-flash-lite:generateContent");
    assert.equal(gemini.headers["x-goog-api-key"], "gm-test");
    assert.equal(gemini.headers.authorization, undefined);
    assert.equal(gemini.body.generationConfig.responseMimeType, "application/json");
    assert.equal(gemini.body.contents[0].parts[0].text, "beli lego 50rb");
    assert.doesNotMatch(gemini.body.systemInstruction.parts[0].text, /lego/i);
    aiCalls.length = 0;
    replies = [{ content: "bensin 50 ribu\n" }];
    assert.deepEqual(await (await upload(wav)).json(), { provider: "Gemini", text: "bensin 50 ribu" });
    assert.deepEqual(aiCalls[0].body.contents[0].parts[0].inlineData, { mimeType: "audio/wav", data: wav.toString("base64") });

    const save = (aiProvider) => fetch(`${base}/api/settings`, { method: "PUT", headers, body: JSON.stringify({ settings: { ...settings, aiProvider }, updatedAt: settingsRow.updated_at }) });
    assert.equal((await save("openai")).status, 400);
    assert.equal(settingsRow.data.aiProvider, "gemini");
    const saved = await save("deepseek");
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).settings.aiProvider, "deepseek");
    assert.equal(settingsRow.data.aiProvider, "deepseek");

    // Parsing never writes transactions; the user confirms first.
    assert.equal(transactionWrites, 0);
    assert.doesNotMatch(logs, /ds-test|gm-test/);
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => (child.exitCode !== null ? resolve() : child.once("exit", resolve)));
    await close(upstream);
  }
});
