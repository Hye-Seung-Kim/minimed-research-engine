import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildForecast,
  forecastPolicy,
  forecastPeriod,
  FORECAST_POLICY_VERSION,
  pendingFilings,
  scoreForecast,
  issuedForecastPerformance,
} from "../shared/minimed/forecast.js";
import { MODEL_VERSION } from "../shared/minimed/model.js";
import { createForecastService } from "../server/minimed/forecast-service.js";
import { revenueHistory, collectMarket } from "../server/minimed/market.js";
const fixture = JSON.parse(
  readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)),
);
function memory() {
  const db = new Map();
  return {
    async get(b, id) {
      return db.get(`${b}:${id}`) || null;
    },
    async put(b, id, v) {
      db.set(`${b}:${id}`, structuredClone(v));
    },
    async list(b) {
      return [...db].filter(([k]) => k.startsWith(b + ":")).map(([, v]) => v);
    },
  };
}
test("reference forecast derives its center, damps disclosed product trends, leaves unidentified uplift at zero, and labels fiscal years correctly", () => {
  const p = forecastPolicy(fixture);
  // Attachment: current 69% plus half the mean annual logit change, over two years.
  const logit = (x) => Math.log(x / (1 - x));
  const annual = fixture.panel.filter((r) => r.frequency === "annual");
  const dLogit =
    (logit(annual[2].attachment) - logit(annual[0].attachment)) / 2;
  const target = 1 / (1 + Math.exp(-(logit(0.69) + 0.5 * dLogit * 2)));
  assert.ok(Math.abs(p.input.attachment - target * 100) < 1e-9);
  assert.ok(p.input.attachment > 74 && p.input.attachment < 76);
  // Per-user CGM revenue: CGM / consumables follows half its annual log trend.
  const ratio = (r) => r.cgmRevenue / r.consumablesRevenue;
  const ratioGrowth = Math.exp(
    (0.5 * Math.log(ratio(annual[2]) / ratio(annual[0]))) / 2,
  );
  const arpu = (ratioGrowth / Math.sqrt(target / 0.69) - 1) * 100;
  assert.ok(Math.abs(p.input.arpu - arpu) < 1e-9);
  assert.ok(p.input.arpu < 0);
  assert.equal(p.input.conversion, 0);
  assert.equal(p.input.replacementCost, 100);
  assert.ok(
    Math.abs(
      p.input.growth -
        ((145000 / 143000 - 1 + (145000 / 145000 - 1)) / 2) * 100,
    ) < 1e-9,
  );
  const f = buildForecast(fixture);
  assert.equal(f.quarterly[0].period, "Q2 FY27");
  assert.equal(f.quarterly[7].period, "Q1 FY29");
  assert.equal(forecastPeriod("Q4 FY26", 1), "Q1 FY27");
  assert.equal(f.input.paths, 5000);
  assert.equal(f.meanCostSavings, 0);
});
test("product trends fall back to flat attachment and zero per-user growth before annual disclosures are public", () => {
  const early = { ...fixture, retrievedAt: "2026-06-10T00:00:00Z" };
  const p = forecastPolicy(early);
  assert.equal(p.input.attachment, fixture.baseline.attachment * 100);
  assert.equal(p.input.arpu, 0);
  assert.equal(
    p.assumptions.find((a) => a.label === "CGM attachment").classification,
    "Assumed",
  );
});
test("forecast scoring never uses an actual already published at issuance", () => {
  const f = {
    createdAt: "2026-10-09T12:00:00Z",
    quarterly: [
      { period: "Q1 FY27", revenue: { p50: 840, p05: 800, p95: 900 } },
      { period: "Q2 FY27", revenue: { p50: 850, p05: 800, p95: 900 } },
    ],
  };
  const s = {
    ...fixture,
    retrievedAt: "2026-12-02T12:00:00Z",
    panel: [
      ...fixture.panel,
      {
        period: "Q2 FY27",
        end: "2026-10-30",
        frequency: "quarterly",
        revenue: 910,
        availableAt: "2026-12-01",
      },
    ],
  };
  const scores = scoreForecast(f, s);
  assert.equal(scores[0].actual, null);
  assert.equal(scores[0].scoreStatus, "known-at-issuance");
  assert.equal(scores[0].knownActual, 843);
  assert.equal(scores[1].actual, 910);
  assert.equal(scores[1].covered90, false);
  assert.equal(scores[1].error, -60);
});
test("new quarterly filings stay pending and do not silently change the baseline", () => {
  const s = {
    ...fixture,
    filings: [
      {
        form: "10-Q",
        date: "2026-12-01",
        url: "https://www.sec.gov/new",
        accession: "new",
      },
      ...fixture.filings,
    ],
  };
  assert.ok(pendingFilings(s).some((f) => f.accession === "new"));
  assert.equal(s.baseline.period, "Q1 FY27");
});
test("an incomplete cached forecast is quarantined and recomputed; incomplete new output is refused", async () => {
  const store = memory();
  const complete = buildForecast(fixture);
  let calls = 0,
    output = complete;
  const service = createForecastService({
    store,
    getSnapshot: () => fixture,
    run: async () => {
      calls++;
      return output;
    },
    refreshData: async () => {},
    clock: () => new Date("2026-10-20T12:00:00Z"),
  });
  await service.start();
  assert.equal(calls, 1);
  const first = await service.ensureForecast();
  // Simulate a record saved by half-updated code: same signature, missing annual sums.
  const partial = structuredClone(first);
  delete partial.periodSums;
  await store.put("forecasts", first.id, partial);
  const repaired = await service.ensureForecast();
  assert.equal(calls, 2);
  assert.equal(repaired.id, first.id);
  assert.equal(repaired.reason, "repair");
  assert.ok(repaired.repaired.issues.some((i) => i.includes("fiscal-year")));
  assert.ok(repaired.periodSums.length);
  const quarantined = await store.list("forecast-quarantine");
  assert.equal(quarantined.length, 1);
  assert.equal(quarantined[0].periodSums, undefined);
  // A calculation that itself returns incomplete output is not stored.
  await store.put("forecasts", first.id, partial);
  output = { ...complete, outputVersion: undefined };
  await assert.rejects(service.ensureForecast(), /incomplete output/);
  assert.equal((await store.get("forecasts", first.id)).periodSums, undefined);
  service.stop();
});
test("forecast history labels superseded versions and separates methodology from data revisions", async () => {
  const store = memory();
  const latest = buildForecast(fixture);
  // A frozen forecast from an earlier model and policy, saved before causes were stored.
  await store.put("forecasts", "old", {
    ...latest,
    id: "old",
    createdAt: "2026-10-10T00:00:00Z",
    modelVersion: "1.0.0",
    policy: { ...latest.policy, version: "reference-1.0" },
    previousId: null,
  });
  let snapshot = structuredClone(fixture),
    stamp = 0;
  const service = createForecastService({
    store,
    getSnapshot: () => snapshot,
    run: async (s) => buildForecast(s),
    refreshData: async () => {},
    clock: () => new Date(Date.UTC(2026, 9, 19, 12, 0, stamp++)),
  });
  await service.start();
  let { history } = await service.forecasts();
  assert.equal(history.length, 2);
  const [current, old] = history;
  assert.equal(current.modelVersion, MODEL_VERSION);
  assert.equal(current.policyVersion, FORECAST_POLICY_VERSION);
  assert.equal(current.current, true);
  assert.equal(current.revisionCause, "methodology");
  assert.equal(old.current, false);
  assert.equal(old.revisionCause, "initial");
  snapshot = {
    ...snapshot,
    version: "financial-change",
    baseline: { ...snapshot.baseline, attachment: 0.7 },
  };
  await service.refresh();
  history = (await service.forecasts()).history;
  assert.equal(history[0].revisionCause, "data");
  assert.equal(history.filter((h) => h.current).length, 2);
});
test("refresh saves only material forecast revisions, preserves old results, and reports failures", async () => {
  let snapshot = structuredClone(fixture),
    calls = 0,
    fail = false,
    stamp = 0;
  const store = memory();
  const service = createForecastService({
    store,
    getSnapshot: () => snapshot,
    run: async (s) => {
      calls++;
      return buildForecast(s);
    },
    refreshData: async () => {
      if (fail) throw new Error("source timeout");
    },
    clock: () => new Date(Date.UTC(2026, 9, 9, 12, 0, stamp++)),
  });
  await service.start();
  const first = await service.forecasts();
  snapshot = { ...snapshot, version: "html-only-change", reviews: [] };
  await service.refresh();
  assert.equal(calls, 1);
  assert.equal((await service.forecasts()).history.length, 1);
  snapshot = {
    ...snapshot,
    version: "financial-change",
    baseline: { ...snapshot.baseline, attachment: 0.7 },
  };
  await service.refresh();
  const second = await service.forecasts();
  assert.equal(calls, 2);
  assert.equal(second.history.length, 2);
  assert.notEqual(first.latest.id, second.latest.id);
  assert.deepEqual(
    (await store.get("forecasts", first.latest.id)).quarterly,
    first.latest.quarterly,
  );
  fail = true;
  await assert.rejects(service.refresh(), /source timeout/);
  assert.equal(service.status().lastError, "source timeout");
  assert.equal((await service.forecasts()).history.length, 2);
  service.stop();
});
test("scheduled refresh runs without an open browser and stops cleanly", async (t) => {
  let resolveTick;
  const tick = new Promise((resolve) => {
    resolveTick = resolve;
  });
  const service = createForecastService({
    store: memory(),
    getSnapshot: () => fixture,
    run: async (s) => buildForecast(s),
    intervalMs: 1,
    refreshData: async () => resolveTick(),
  });
  t.after(() => service.stop());
  await service.start();
  assert.equal(service.status().enabled, true);
  await Promise.race([
    tick,
    new Promise((_, reject) => {
      const timer = setTimeout(
        () => reject(new Error("scheduler did not run")),
        2500,
      );
      t.after(() => clearTimeout(timer));
    }),
  ]);
  assert.ok(service.status().lastAttemptAt);
  service.stop();
});
test("SEC revenue history excludes cumulative, future and invalid facts, deduplicates restatements, and computes comparable YoY", () => {
  const fact = (start, end, val, filed = "2026-08-01") => ({
    start,
    end,
    val,
    filed,
    form: "10-Q",
    accn: "0000000001-26-000001",
  });
  const s = {
    cik: 1,
    facts: {
      "us-gaap": {
        RevenueFromContractWithCustomerExcludingAssessedTax: {
          units: {
            USD: [
              fact("2025-04-01", "2025-06-30", 100e6),
              fact("2026-04-01", "2026-06-30", 120e6),
              fact("2026-01-01", "2026-06-30", 240e6),
              fact("2026-04-01", "2026-06-30", 125e6, "2026-09-01"),
              fact("2026-04-01", "2026-06-30", 130e6, "2026-12-01"),
              fact("invalid", "2026-06-30", 0),
            ],
          },
        },
      },
    },
  };
  const rows = revenueHistory(s, "2026-10-09");
  assert.equal(rows.length, 2);
  assert.equal(rows[1].revenue, 125);
  assert.equal(rows[1].yoy, 25);
});
test("competitor source failure retains cached quarters with explicit stale status", async () => {
  const old = {
    id: "insulet",
    cik: "0001145197",
    entityName: "INSULET CORP",
    hash: "old",
    quarters: [{ end: "2026-06-30", revenue: 800 }],
  };
  const values = await collectMarket({
    previous: [old],
    fetcher: async () => {
      throw new Error("offline");
    },
  });
  assert.equal(values[0].status, "stale");
  assert.deepEqual(values[0].quarters, old.quarters);
  assert.equal(values[1].status, "unavailable");
});

test("peer collectors reject a mismatched company identity", async () => {
  const values = await collectMarket({
    fetcher: async () => ({
      ok: true,
      text: async () =>
        JSON.stringify({ cik: 1145197, entityName: "Unrelated company" }),
    }),
  });
  assert.equal(values[0].status, "unavailable");
  assert.match(values[0].error, /identity mismatch/);
});

test("new SEC revenue facts score issued forecasts before product-level baseline promotion", () => {
  const s = structuredClone(fixture);
  s.retrievedAt = "2026-12-02T00:00:00Z";
  s.revenueFacts.push({
    start: "2026-08-01",
    end: "2026-10-30",
    revenue: 910,
    availableAt: "2026-12-01",
    tag: "RevenueFromContractWithCustomerExcludingAssessedTax",
    url: "https://www.sec.gov/future-actual",
  });
  const f = {
    createdAt: "2026-10-19T12:00:00Z",
    quarterly: [
      {
        quarter: 1,
        period: "Q2 FY27",
        revenue: { p50: 850, p05: 800, p95: 900 },
      },
    ],
  };
  const scored = scoreForecast(f, s)[0];
  assert.equal(scored.actual, 910);
  assert.equal(scored.actualAvailableAt, "2026-12-01");
  assert.equal(scored.covered90, false);
  assert.equal(s.baseline.period, "Q1 FY27");
});
test("issued performance keeps model and policy versions separate and counts shared actual targets", () => {
  const s = structuredClone(fixture);
  s.retrievedAt = "2026-12-02T00:00:00Z";
  s.panel.push({
    period: "Q2 FY27",
    end: "2026-10-30",
    frequency: "quarterly",
    availableAt: "2026-12-01",
    revenue: 900,
  });
  const f = {
    modelVersion: MODEL_VERSION,
    policy: { version: FORECAST_POLICY_VERSION },
    createdAt: "2026-10-19T12:00:00Z",
    quarterly: [
      {
        quarter: 1,
        period: "Q2 FY27",
        revenue: { p50: 850, p05: 800, p95: 920 },
      },
    ],
  };
  const r = issuedForecastPerformance(
    [
      f,
      { ...f, createdAt: "2026-10-20T12:00:00Z" },
      { ...f, modelVersion: "1.0.0" },
      { ...f, policy: { version: "other" } },
    ],
    s,
  ).byHorizon[0];
  assert.equal(r.cases, 2);
  assert.equal(r.targetPeriods, 1);
  assert.equal(r.mae, 50);
  // Repeated revisions of one quarter count once, using the latest issued revision.
  const revised = (createdAt, p50) => ({
    ...f,
    createdAt,
    quarterly: [{ ...f.quarterly[0], revenue: { p50, p05: 800, p95: 920 } }],
  });
  const weighted = issuedForecastPerformance(
    [
      revised("2026-10-19T12:00:00Z", 850),
      revised("2026-10-20T12:00:00Z", 850),
      revised("2026-10-21T12:00:00Z", 850),
      revised("2026-10-22T12:00:00Z", 890),
    ],
    s,
  ).byHorizon[0];
  assert.equal(weighted.cases, 4);
  assert.equal(weighted.targetPeriods, 1);
  assert.equal(weighted.mae, 10);
  assert.equal(weighted.intervalCases, 1);
});
