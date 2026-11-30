const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// lib/dates.js has no imports, so it can be loaded without a build step.
const load = () => import(`data:text/javascript,${encodeURIComponent(fs.readFileSync(path.join(__dirname, "../lib/dates.js"), "utf8"))}`);

test("current cycle always contains today", async () => {
  const { currentCycle, getMonthlyCycleRange, toISODate } = await load();
  for (const startDay of [1, 2, 15, 25, 28]) {
    for (let day = new Date(2026, 0, 1); day.getFullYear() === 2026; day.setDate(day.getDate() + 1)) {
      const { month, year } = currentCycle(day, startDay);
      const { start, end } = getMonthlyCycleRange(year, month, startDay);
      const today = toISODate(day);
      assert.ok(start <= today && today <= end, `${today} start ${startDay}: ${start}..${end}`);
    }
  }
});

test("week range honours every start day, including Sunday", async () => {
  const { getWeekRange } = await load();
  assert.equal(getWeekRange("2026-12-02", "sunday").start, "2026-11-29");
  assert.equal(getWeekRange("2026-12-02", "monday").start, "2026-11-30");
  assert.equal(getWeekRange("2026-12-02", "thursday").start, "2026-11-26");
});
