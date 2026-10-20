import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateComparison, compareBenchmark } from "../shared/minimed/comparisons.js";
import { createComparisonService } from "../server/minimed/comparison-service.js";
import { COMPANY_ADAPTERS, companyIdentityMatches, secCompanyFactsUrl, secSubmissionsUrl } from "../shared/minimed/companies.js";
const snapshot = JSON.parse(readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url), "utf8"));
const today = "2026-10-19";
const forecast = {
  id: "frozen-f1", modelVersion: "test-model", dataVersion: snapshot.version,
  createdAt: "2026-10-19T12:00:00Z",
  quarterly: [
    { period: "Q2 FY27", revenue: { p50: 800 } },
    { period: "Q3 FY27", revenue: { p50: 850 } },
    { period: "Q4 FY27", revenue: { p50: 850 } },
    { period: "Q1 FY28", revenue: { p50: 900 } },
  ],
};
const row = {
  id: "benchmark-1", companyId: "minimed", kind: "consensus", publisher: "Test consensus provider",
  publishedAt: "2026-09-01", targetPeriod: "FY27", metric: "revenue", basis: "reported-usd-m",
  low: 3400, high: 3500, url: "https://example.com/research", excerpt: "Test fixture: FY27 total reported revenue range.",
  status: "active",
};
const compare = (r = row, s = snapshot, f = forecast) => compareBenchmark(r, s, f, { today });
function memory() {
  const db = new Map();
  return { async list(bucket) { return [...db.values()].filter((v) => v.bucket === bucket).map((v) => structuredClone(v.row)); }, async put(bucket, id, value) { db.set(`${bucket}:${id}`, { bucket, row: structuredClone(value) }); } };
}

test("FY comparison reconciles four quarters with observed revenue and labels summed medians accurately", () => {
  const result = compare();
  assert.equal(result.status, "comparable");
  assert.equal(result.modelValue, 3343);
  assert.equal(result.delta, -107);
  assert.equal(result.position, "below");
  assert.deepEqual(result.components.map((p) => p.type), ["actual", "forecast", "forecast", "forecast"]);
  assert.match(result.aggregation, /sum of quarterly forecast medians/);
  assert.match(result.caveat, /not the median/);
  assert.equal(result.components[0].value, 843);
  assert.ok(result.components[0].url.startsWith("https://"));
  assert.equal(result.forecastId, "frozen-f1");
  assert.equal(result.actualDataVersion, snapshot.version);
});
test("quarterly comparison selects the requested period instead of the terminal horizon", () => {
  const result = compare({ ...row, targetPeriod: "Q2 FY27", low: 790, high: 810 });
  assert.equal(result.modelValue, 800);
  assert.equal(result.position, "within");
  assert.equal(result.components.length, 1);
  assert.equal(result.aggregation, "Quarterly forecast median");
});
test("organic guidance, other companies, and unobserved periods cannot produce numerical upside", () => {
  for (const [patch, reason] of [
    [{ basis: "organic-growth-percent", low: 10.5, high: 10.5 }, "basis-mismatch"],
    [{ companyId: "insulet" }, "company-mismatch"],
    [{ targetPeriod: "FY28" }, "incomplete-period"],
    [{ targetPeriod: "Q4 FY29" }, "incomplete-period"],
    [{ targetPeriod: "Q1 FY27" }, "period-completed"],
  ]) {
    const result = compare({ ...row, ...patch });
    assert.equal(result.status, "blocked");
    assert.equal(result.reasons[0].code, reason);
    assert.equal(result.modelValue, null);
    assert.equal(result.deltaPercent, null);
  }
});
test("annual comparison never substitutes another quarter for a missing one", () => {
  const result = compare(row, snapshot, { ...forecast, quarterly: forecast.quarterly.filter((p) => p.period !== "Q3 FY27") });
  assert.equal(result.reasons[0].code, "incomplete-period");
  assert.match(result.reasons[0].message, /Q3 FY27/);
  assert.equal(result.components.filter((p) => p.type === "missing").length, 1);
});
test("publication, snapshot, and forecast dates must be eligible without future knowledge", () => {
  assert.throws(() => validateComparison({ ...row, publishedAt: "2026-10-20" }, { today }), /Publication date/);
  assert.equal(compare({ ...row, publishedAt: "2026-10-20" }).reasons[0].code, "invalid-benchmark");
  assert.equal(compare(row, { ...snapshot, retrievedAt: "2026-08-31T00:00:00Z" }).reasons[0].code, "predates-benchmark");
  assert.equal(compare(row, snapshot, { ...forecast, createdAt: "2026-08-31T00:00:00Z" }).reasons[0].code, "predates-benchmark");
  assert.equal(compare(row, { ...snapshot, retrievedAt: "2026-10-20T00:00:00Z" }).reasons[0].code, "future-vintage");
  assert.equal(compare(row, snapshot, { ...forecast, createdAt: "2026-10-20T00:00:00Z" }).reasons[0].code, "future-vintage");
  assert.equal(compare(row, snapshot, { ...forecast, createdAt: undefined }).reasons[0].code, "missing-vintage");
});
test("invalid ranges, dates, missing provenance, unsupported metrics, and unsafe links are rejected", () => {
  for (const patch of [
    { low: 10, high: 9 }, { low: NaN }, { low: "3400" }, { low: 0 },
    { publishedAt: "2026-02-30" }, { publishedAt: "today" },
    { url: "javascript:alert(1)" }, { url: "file:///tmp/data" }, { url: "https://u:password@example.com" },
    { publisher: "" }, { excerpt: " " }, { targetPeriod: "Q5 FY27" }, { metric: "ebitda" },
    { basis: "constant-currency-usd" }, { companyId: "other" }, { kind: "made-up" },
  ]) assert.throws(() => validateComparison({ ...row, ...patch }, { today }));
  assert.equal(validateComparison({ ...row, targetPeriod: "fy27" }, { today }).targetPeriod, "FY27");
});
test("manual entries cannot claim primary-source verification or overwrite IDs", async () => {
  const service = createComparisonService({ store: memory(), getSnapshot: () => snapshot, getForecast: async () => forecast, clock: () => new Date(today), seeds: [] });
  const saved = await service.add({ ...row, id: "spoofed", verification: "reviewed-primary-source", status: "archived", verifiedAt: today });
  assert.notEqual(saved.id, "spoofed");
  assert.equal(saved.verification, "user-entered");
  assert.equal(saved.status, "active");
  assert.equal(saved.verifiedAt, undefined);
  const list = await service.list();
  assert.equal(list.rows.length, 1);
  assert.equal(list.comparisons[0].status, "comparable");
});
test("conflicting concurrent entries are refused; archive preserves provenance and permits a correction", async () => {
  const store = memory();
  const service = createComparisonService({ store, getSnapshot: () => snapshot, getForecast: async () => forecast, clock: () => new Date(today), seeds: [] });
  const attempts = await Promise.allSettled([service.add(row), service.add({ ...row, low: 3600, high: 3700 })]);
  assert.equal(attempts.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(attempts.find((r) => r.status === "rejected").reason.status, 409);
  const saved = attempts.find((r) => r.status === "fulfilled").value;
  await service.archive(saved.id);
  await service.add({ ...row, low: 3600, high: 3700 });
  const reloaded = createComparisonService({ store, getSnapshot: () => snapshot, getForecast: async () => forecast, clock: () => new Date(today), seeds: [] });
  const list = await reloaded.list();
  assert.equal(list.rows.length, 2);
  assert.equal(list.rows.find((r) => r.id === saved.id).excerpt, row.excerpt);
  assert.equal(list.comparisons.find((r) => r.benchmarkId === saved.id).reasons[0].code, "archived");
  await assert.rejects(service.archive("missing"), (e) => e.status === 404);
});
test("reviewed company sources remain guidance, and organic percentages never turn into nominal dollars", async () => {
  const service = createComparisonService({ store: memory(), getSnapshot: () => snapshot, getForecast: async () => forecast, clock: () => new Date(today) });
  const list = await service.list();
  assert.equal(list.rows.filter((r) => r.kind === "consensus").length, 0);
  const nominal = list.rows.find((r) => r.basis === "reported-usd-m");
  assert.equal(nominal.low, 3430);
  assert.equal(nominal.approximate, true);
  assert.match(nominal.publisher, /slide 15/);
  assert.equal(list.comparisons.find((r) => r.benchmarkId === nominal.id).status, "comparable");
  const organic = list.rows.find((r) => r.basis === "organic-growth-percent");
  assert.equal(organic.low, 10.5);
  assert.equal(list.comparisons.find((r) => r.benchmarkId === organic.id).reasons[0].code, "basis-mismatch");
  await service.archive(nominal.id);
  assert.equal((await service.list()).rows.find((r) => r.id === nominal.id).status, "archived");
});
test("company registry keeps source identities, calendars and available model capabilities separate", () => {
  assert.equal(new Set(COMPANY_ADAPTERS.map((c) => c.cik)).size, 3);
  assert.equal(companyIdentityMatches("minimed", { cik: 2062583, entityName: "MINIMED GROUP INC" }), true);
  assert.equal(companyIdentityMatches("minimed", { cik: 2062583, entityName: "Medtronic plc" }), false);
  assert.equal(companyIdentityMatches("insulet", { cik: 2062583, entityName: "Insulet" }), false);
  assert.equal(secCompanyFactsUrl("dexcom"), "https://data.sec.gov/api/xbrl/companyfacts/CIK0001093557.json");
  assert.equal(secSubmissionsUrl("minimed"), "https://data.sec.gov/submissions/CIK0002062583.json");
  assert.equal(COMPANY_ADAPTERS.find((c) => c.id === "minimed").fiscalCalendar.extraWeekQuarter, 1);
  assert.equal(COMPANY_ADAPTERS.filter((c) => c.supportsProductForecast).length, 1);
});
