import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildForecast, forecastOutputIssues } from "../shared/minimed/forecast.js";
import { createForecastService } from "../server/minimed/forecast-service.js";
const snapshot = JSON.parse(readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)));
const complete = buildForecast(snapshot);

test("forecast output validation rejects malformed shapes without throwing", () => {
  assert.deepEqual(forecastOutputIssues(complete, snapshot), []);
  for (const value of [null, [], {}, { ...complete, quarterly: {} }, { ...complete, quarterly: [null] }, { ...complete, periodSums: [null] }])
    assert.ok(forecastOutputIssues(value, snapshot).length);
});
test("finite but inverted, inconsistent and negative quantiles cannot pass cache checks", () => {
  for (const mutate of [
    f => { f.quarterly[0].revenue.p05 = f.quarterly[0].revenue.p95 + 1; },
    f => { f.quarterly[0].revenue.p50 += 1; },
    f => { f.quarterly[0].revenue.grid[0] = -1; },
    f => { f.revenue.p50 += 1; },
    f => { f.quarterly[0].quarter = 2; },
    f => { f.periodSums[0].reported[0].value += 1; },
  ]) { const broken = structuredClone(complete); mutate(broken); assert.ok(forecastOutputIssues(broken, snapshot).length); }
});
test("cache checks bind the output to its model, policy, original data and simulation inputs", () => {
  for (const mutate of [
    f => { f.modelVersion = "old-model"; },
    f => { f.policy.version = "old-policy"; },
    f => { f.dataVersion = "another-dataset"; },
    f => { f.baseline.period = "Q4 FY26"; },
    f => { f.input.attachment += 1; },
    f => { f.policy.input.attachment += 1; f.input.attachment += 1; },
    f => { delete f.policy.input; },
    f => { delete f.reliability.intervalSensitivity; },
    f => { f.reliability.intervalSensitivity.scenarios[0].horizons[0].p50 += 100000; },
    f => { f.margin = null; },
    f => { f.reliability.gates = [null]; },
    f => { f.reliability.byHorizon[0] = null; },
    f => { f.reliability.stressScenarios[0].quarterly = []; },
  ]) { const broken = structuredClone(complete); mutate(broken); assert.ok(forecastOutputIssues(broken, snapshot).length); }
});
test("nonfinancial refreshes preserve the frozen forecast and its issuance date", async () => {
  const documents = new Map();
  const store = {
    async get(b, id) { return documents.get(`${b}:${id}`) || null; },
    async put(b, id, v) { documents.set(`${b}:${id}`, structuredClone(v)); },
    async list(b) { return [...documents].filter(([id]) => id.startsWith(`${b}:`)).map(([, v]) => v); },
  };
  let current = snapshot, calls = 0;
  await store.put("snapshots", snapshot.version, snapshot);
  const service = createForecastService({ store, getSnapshot: () => current,
    run: async (s) => { calls++; return buildForecast(s); }, refreshData: async () => {},
    clock: () => new Date("2026-10-20T06:00:00Z") });
  await service.start(); const first = await service.ensureForecast();
  current = { ...snapshot, version: "reviews-only-refresh", retrievedAt: "2026-10-20T07:00:00Z", reviews: [] };
  const next = await service.ensureForecast(); service.stop();
  assert.equal(calls, 1); assert.equal(next.id, first.id); assert.equal(next.createdAt, first.createdAt);
  assert.equal(next.dataVersion, snapshot.version);
  assert.equal((await store.list("forecast-quarantine")).length, 0);
});
