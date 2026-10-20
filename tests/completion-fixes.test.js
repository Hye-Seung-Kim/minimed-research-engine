import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildForecast } from "../shared/minimed/forecast.js";
import { backtest, scorePrediction, summarizeScores } from "../shared/minimed/backtest.js";
import { compareBenchmark } from "../shared/minimed/comparisons.js";
import { INTERVAL_EVALUATION } from "../shared/minimed/interval-policy.js";
import { createComparisonService } from "../server/minimed/comparison-service.js";
import { createForecastService } from "../server/minimed/forecast-service.js";

const snapshot = JSON.parse(readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)));
const guidance = JSON.parse(readFileSync(new URL("../data/minimed/guidance.json", import.meta.url)))
  .find((r) => r.basis === "reported-usd-m");
const calculated = buildForecast(snapshot);
const forecast = { ...calculated, id: "frozen", createdAt: "2026-10-20T01:00:00Z" };
const today = "2026-10-20";
function memory() {
  const docs = new Map();
  return {
    async get(b, id) { return structuredClone(docs.get(`${b}:${id}`) ?? null); },
    async put(b, id, value) { docs.set(`${b}:${id}`, structuredClone(value)); },
    async list(b) { return [...docs].filter(([k]) => k.startsWith(`${b}:`)).map(([, v]) => structuredClone(v)); },
  };
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("nonfinancial refresh preserves issuance and restores the exact guidance bridge from the original snapshot", async () => {
  let current = snapshot, calculations = 0;
  const store = memory();
  const forecasts = createForecastService({
    store, getSnapshot: () => current,
    run: async () => { calculations++; return structuredClone(calculated); },
    refreshData: async () => {},
    clock: () => new Date("2026-10-20T01:00:00Z"),
  });
  await forecasts.start();
  try {
    const original = await forecasts.ensureForecast();
    const before = JSON.stringify(await store.list("forecasts"));
    current = { ...snapshot, version: "reviews-only", retrievedAt: "2026-10-20T10:00:00Z", reviews: [] };
    const service = createComparisonService({
      store, getSnapshot: () => current, getForecast: () => forecasts.ensureForecast(),
      seeds: [guidance], clock: () => new Date(today),
    });
    const result = await service.list();
    const c = result.comparisons[0];
    assert.equal(c.explanation.status, "explained");
    assert.equal(c.explanation.dataVersion, original.dataVersion);
    assert.equal(c.actualDataVersion, current.version);
    assert.equal(result.forecastId, original.id);
    assert.equal(c.forecastCreatedAt, original.createdAt);
    assert.equal(calculations, 1);
    assert.equal(JSON.stringify(await store.list("forecasts")), before);
    close(c.explanation.anchor + c.explanation.contributions.reduce((s, x) => s + x.value, 0) + c.explanation.monteCarlo, c.modelValue);
    assert.deepEqual(c.explanation, compareBenchmark(guidance, snapshot, original, { today }).explanation);
    assert.deepEqual((await forecasts.forecasts()).intervalEvaluation, INTERVAL_EVALUATION);
  } finally { forecasts.stop(); }
});

test("missing original snapshots and changed financial inputs cannot produce a frozen gap explanation", async () => {
  const store = memory();
  let current = { ...snapshot, version: "refresh", retrievedAt: "2026-10-20T10:00:00Z" };
  const service = createComparisonService({
    store, getSnapshot: () => current, getForecast: async () => forecast,
    seeds: [guidance], clock: () => new Date(today),
  });
  let c = (await service.list()).comparisons[0];
  assert.equal(c.explanation.status, "unavailable");
  assert.match(c.explanation.reason, /original data snapshot/);
  await store.put("snapshots", snapshot.version, snapshot);
  current = { ...current, baseline: { ...snapshot.baseline, attachment: 0.7 } };
  c = (await service.list()).comparisons[0];
  assert.equal(c.explanation.status, "unavailable");
  assert.match(c.explanation.reason, /Financial inputs changed/);
});

test("new actuals block mixed-vintage decomposition and exact reported values are checked even when offsets agree", () => {
  const next = structuredClone(snapshot);
  next.version = "new-actual"; next.retrievedAt = "2026-12-01T12:00:00Z";
  next.panel.push({ period: "Q2 FY27", end: "2026-10-30", frequency: "quarterly", revenue: 1000, availableAt: "2026-12-01" });
  const c = compareBenchmark(guidance, next, forecast, { today: "2026-12-01", forecastSnapshot: snapshot });
  assert.equal(c.distributionStatus, "stale");
  assert.equal(c.interval, null);
  assert.equal(c.explanation.status, "unavailable");
  assert.equal(c.components.find((p) => p.period === "Q2 FY27").value, 1000);
  const malformed = structuredClone(forecast);
  const sum = malformed.periodSums.find((r) => r.period === "FY27");
  sum.reported[0].value += 1; // Keep aggregate offset unchanged to catch the former aggregate-only check.
  assert.equal(compareBenchmark(guidance, snapshot, malformed, { today }).distributionStatus, "stale");
});

test("historical range inclusion counts both hits and misses for parameter-only and shock-enabled ranges", () => {
  const prediction = { p05: 90, p50: 100, p95: 110 };
  const rows = ["parameter-only", "shock-enabled"].flatMap((kind) =>
    [100, 120].map((actual, i) => ({
      cutoff: `${kind}-${i}`, intervalKind: kind, prediction, actual,
      ...scorePrediction(prediction, actual),
    })));
  const result = summarizeScores(rows);
  assert.equal(result.intervalCases, 4);
  assert.equal(result.coverage90, 0.5);
  assert.equal(result.mae, 10);
  assert.equal(summarizeScores([{ prediction: { p50: 100 }, actual: 100 }]).intervalCases, 0);
  const report = backtest(snapshot);
  assert.deepEqual(report.intervalEvaluation, INTERVAL_EVALUATION);
  const reference = report.methods.find((m) => m.id === "reference");
  assert.equal(reference.intervalCases, 1);
  assert.equal(reference.coverage90, 0);
  assert.equal(report.gates.find((g) => g.name === "One-quarter interval cases").actual, 1);
});
