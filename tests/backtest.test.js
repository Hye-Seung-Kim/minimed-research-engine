import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  quarterlyHistory,
  firstReleaseHistory,
  extractRevenueFacts,
  fiscalYearEnd,
  quarterWeeks,
} from "../shared/minimed/history.js";
import {
  backtest,
  scorePrediction,
  summarizeScores,
  comparePaired,
  benchmarkPrediction,
} from "../shared/minimed/backtest.js";
import { forecastPolicy } from "../shared/minimed/policy.js";
import {
  simulate,
  makeBaseline,
  path,
  DEFAULT_INPUT,
} from "../shared/minimed/model.js";
import { historicalSnapshot } from "../shared/minimed/backtest.js";
import { buildForecast } from "../shared/minimed/forecast.js";
const snapshot = JSON.parse(
  readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)),
);

test("SEC cumulative disclosures reconstruct seven quarters without inventing a quarter from nine-month sales", () => {
  const rows = quarterlyHistory(snapshot);
  assert.deepEqual(
    rows.map((r) => [r.period, r.revenue]),
    [
      ["Q3 FY25", 687],
      ["Q4 FY25", 724],
      ["Q1 FY26", 723],
      ["Q2 FY26", 752],
      ["Q3 FY26", 790],
      ["Q4 FY26", 837],
      ["Q1 FY27", 843],
    ],
  );
  const q2 = rows.find((r) => r.period === "Q2 FY26");
  assert.equal(q2.method, "SEC cumulative difference");
  assert.equal(q2.availableAt, "2026-09-08");
  assert.ok(q2.components.every((c) => c.availableAt <= q2.availableAt));
  assert.ok(
    !quarterlyHistory(snapshot, "2026-06-03").some(
      (r) => r.period === "Q2 FY26",
    ),
  );
  assert.equal(rows.filter((r) => r.revenue === 2265).length, 0);
});
test("first-release dates preserve earlier earnings releases rather than later SEC comparatives", () => {
  const rows = firstReleaseHistory(snapshot);
  assert.equal(
    rows.find((r) => r.period === "Q4 FY26").availableAt,
    "2026-06-03",
  );
  assert.equal(
    rows.find((r) => r.period === "Q1 FY27").availableAt,
    "2026-09-01",
  );
});
test("historical predictions exclude future NPS, cost disclosures, launches and restatements", () => {
  const original = backtest(snapshot);
  const changed = structuredClone(snapshot);
  changed.revenueFacts = changed.revenueFacts.map((r) =>
    r.availableAt > "2026-06-03" ? { ...r, revenue: r.revenue * 8 } : r,
  );
  changed.panel = changed.panel.map((r) =>
    r.availableAt > "2026-06-03"
      ? { ...r, nps: 9999999, revenue: r.revenue * 8 }
      : r,
  );
  changed.events = changed.events.map((e) => ({ ...e, date: "2027-01-01" }));
  const actual = backtest(changed);
  const ref = (r) => r.cases.find((c) => c.method === "reference");
  assert.deepEqual(ref(actual).prediction, ref(original).prediction);
  assert.notEqual(ref(actual).actual, ref(original).actual);
  for (const c of original.cases) {
    assert.ok(c.training.every((r) => r.availableAt <= c.cutoff));
    assert.ok(c.actualAvailableAt > c.cutoff);
    assert.ok(c.end > c.cutoff);
  }
});
test("historical structural test uses the production reference policy and no later adjusted costs", () => {
  const origin = firstReleaseHistory(snapshot).find(
    (r) => r.period === "Q4 FY26",
  );
  const past = historicalSnapshot(snapshot, origin);
  assert.equal(past.baseline.adjustedEbitda, null);
  // Unobserved costs withhold EBITDA rather than reporting a fabricated 0% margin.
  const pastRun = simulate(past, forecastPolicy(past).input, {
    internal: true,
  });
  assert.equal(pastRun.margin, null);
  assert.equal(pastRun.marginHistogram, null);
  assert.ok(pastRun.quarterly.every((q) => q.margin === null));
  assert.ok(past.events.every((e) => e.date <= origin.availableAt));
  assert.ok(!past.events.some((e) => e.type === "commercial availability"));
  assert.equal(forecastPolicy(past).input.arpu, 0);
  const expected = simulate(past, forecastPolicy(past).input, {
    internal: true,
  }).quarterly[0].revenue;
  assert.deepEqual(
    backtest(snapshot).cases.find((r) => r.method === "reference").prediction,
    expected,
  );
});
test("same-day backfilled quarters are not counted as historical forecast origins; unavailable methods are skipped", () => {
  const r = backtest(snapshot);
  const naive = r.cases.filter((c) => c.method === "naive" && c.horizon === 1);
  assert.equal(naive.length, 2);
  assert.equal(r.methods.find((m) => m.id === "seasonal-naive").cases, 0);
  assert.equal(r.methods.find((m) => m.id === "damped-yoy").mae, null);
  assert.ok(r.skipped.some((s) => s.reason.includes("Operating")));
  assert.ok(
    r.cases.every((c) => !["Q1 FY26", "Q2 FY26"].includes(c.trainThrough)),
  );
});
test("errors and interval scores distinguish accuracy, bias and unmeasured coverage", () => {
  const a = {
    cutoff: "2026-01-01",
    prediction: { p50: 90, p05: 80, p95: 100, p25: 85, p75: 95 },
    actual: 110,
  };
  Object.assign(a, scorePrediction(a.prediction, a.actual));
  assert.equal(a.error, -20);
  assert.equal(a.absoluteError, 20);
  assert.equal(a.intervalScore90, 220);
  assert.equal(a.covered90, false);
  const b = { cutoff: "2026-02-01", prediction: { p50: 130 }, actual: 110 };
  Object.assign(b, scorePrediction(b.prediction, b.actual));
  assert.equal(b.covered90, null);
  const s = summarizeScores([a, b]);
  assert.equal(s.mae, 20);
  assert.equal(s.rmse, 20);
  assert.equal(s.bias, 0);
  assert.equal(s.coverage90, 0);
  assert.equal(s.intervalCases, 1);
  assert.equal(summarizeScores([]).mae, null);
});
test("paired comparisons match origin, period and horizon instead of comparing unequal samples", () => {
  const row = (cutoff, error) => ({
    cutoff,
    period: "Q1 FY27",
    horizon: 1,
    prediction: { p50: 100 + error },
    actual: 100,
    ...scorePrediction({ p50: 100 + error }, 100),
  });
  const p = comparePaired([row("a", 10)], [row("a", 5), row("b", 1000)]);
  assert.equal(p.cases, 1);
  assert.equal(p.benchmarkMae, 5);
  assert.equal(p.improvement, -1);
});
test("one covered holdout never satisfies calibration gates or claims eight-quarter validation", () => {
  const r = backtest(snapshot);
  assert.equal(r.status, "insufficient-evidence");
  // The 53-week Q1 FY27 target now carries its extra week, so the lone case falls outside.
  assert.equal(r.methods.find((m) => m.id === "reference").coverage90, 0);
  assert.equal(
    r.gates.find((g) => g.name === "One-quarter interval cases").pass,
    false,
  );
  assert.equal(r.byHorizon[7].cases, 0);
  assert.equal(r.byHorizon[7].mae, null);
  assert.equal(r.paired.benchmarkMae, 6);
  assert.ok(r.paired.candidateMae > r.paired.benchmarkMae);
});
test("reported currency basis retains historical FX while legacy-basis diagnostics reproduce the former deduction", () => {
  const b = makeBaseline(snapshot, DEFAULT_INPUT),
    old = makeBaseline(snapshot, DEFAULT_INPUT, {
      baselineBasis: "legacy-organic",
    });
  assert.ok(Math.abs(b.normalizedRevenue - 807.2) < 1e-8);
  assert.ok(Math.abs(old.normalizedRevenue - 793.2) < 1e-8);
  // Both bases are scored on the same case; one holdout must not pick the basis.
  const r = backtest(snapshot);
  assert.equal(r.basisComparison.cases, 1);
  assert.ok(Number.isFinite(r.basisComparison.candidateMae));
  assert.ok(Number.isFinite(r.basisComparison.benchmarkMae));
});
test("fiscal calendar places the 53rd week in Q1 and matches reported year ends", () => {
  assert.equal(fiscalYearEnd(2024), "2024-04-26");
  assert.equal(fiscalYearEnd(2025), "2025-04-25");
  assert.equal(fiscalYearEnd(2026), "2026-04-24");
  for (const p of snapshot.panel.filter((p) => p.frequency === "annual"))
    assert.equal(fiscalYearEnd(2000 + Number(p.period.slice(2))), p.end);
  assert.equal(quarterWeeks("Q1 FY26"), 13);
  assert.equal(quarterWeeks("Q1 FY27"), 14);
  assert.equal(quarterWeeks("Q2 FY27"), 13);
  assert.equal(quarterWeeks("Q1 FY28"), 13);
  assert.equal(quarterWeeks("Q1 FY32"), 14);
  // Q1 FY27 ended 14 weeks after the FY26 year end.
  assert.equal(
    (Date.parse(snapshot.baseline.end) - Date.parse(fiscalYearEnd(2026))) /
      (7 * 86400000),
    14,
  );
});
test("a 53-week target quarter adds the extra week back; 13-week targets do not", () => {
  const q4 = snapshot.panel.find((p) => p.period === "Q4 FY26");
  const input = { ...DEFAULT_INPUT, deferred: 0, fx: 0, quarters: 8 };
  const past = makeBaseline(
    {
      baseline: {
        ...q4,
        installedBase: 659000,
        bridgeQuarters: 0,
        adjustedGrossProfit: 466,
        adjustedEbitda: 80,
      },
    },
    input,
  );
  assert.equal(past.extraWeek, 0);
  assert.deepEqual(past.extraWeekUplift, [0.05, 0, 0, 0, 0, 0, 0, 0]);
  const sample = { growth: 0, conversion: 0, attachment: 0.68, arpuFactor: 1 };
  const withCalendar = path(sample, input, past, 7),
    without = path(sample, input, past, 3);
  assert.ok(Math.abs(withCalendar[0].revenue / without[0].revenue - 1.05) < 1e-12);
  assert.ok(Math.abs(withCalendar[1].revenue - without[1].revenue) < 1e-9);
  // The extra week carries its operating cost too, so EBITDA rises by less than revenue × margin.
  assert.ok(
    withCalendar[0].ebitda - without[0].ebitda <
      (withCalendar[0].revenue - without[0].revenue) * past.grossMargin,
  );
  // The live Q1 FY27 baseline removes its extra week; no 53-week quarter falls in the next eight.
  const live = makeBaseline(snapshot, input);
  assert.ok(Math.abs(live.normalizedRevenue - 807.2) < 1e-8);
  assert.ok(live.extraWeekUplift.every((u) => u === 0));
});
test("benchmarks require exact seasonal periods and adjacent observations, not array positions", () => {
  const train = [
    { period: "Q1 FY25", revenue: 100 },
    { period: "Q1 FY26", revenue: 120 },
  ];
  assert.equal(benchmarkPrediction("drift", train, "Q2 FY26", 1), null);
  assert.equal(benchmarkPrediction("seasonal-naive", train, "Q1 FY27", 4), 120);
  assert.equal(benchmarkPrediction("damped-yoy", train, "Q1 FY27", 4), 132);
  assert.equal(
    benchmarkPrediction("seasonal-naive", train, "Q2 FY26", 1),
    null,
  );
});
test("forecast exposes structural sensitivity without mislabeling it as a probability interval", () => {
  const f = buildForecast(snapshot);
  assert.equal(f.reliability.intervalStatus, "uncalibrated");
  assert.equal(f.reliability.stressScenarios.length, 6);
  const end = f.reliability.stressEnvelope.at(-1);
  assert.ok(end.high > end.low);
  assert.equal(f.reliability.byHorizon[7].coverage90, null);
});
test("SEC fact extraction excludes future filings, negative and malformed periods", () => {
  const facts = {
    cik: 2062583,
    facts: {
      "us-gaap": {
        Revenues: {
          units: {
            USD: [
              {
                start: "2026-01-01",
                end: "2026-03-31",
                val: 100e6,
                filed: "2026-05-01",
                form: "10-Q",
                accn: "0001628280-26-000001",
              },
              {
                start: "2026-01-01",
                end: "2026-03-31",
                val: 200e6,
                filed: "2027-05-01",
                form: "10-Q",
                accn: "0001628280-27-000001",
              },
              {
                start: "invalid",
                end: "2026-03-31",
                val: 300e6,
                filed: "2026-05-01",
                form: "10-Q",
                accn: "0001628280-26-000001",
              },
            ],
          },
        },
      },
    },
  };
  assert.equal(extractRevenueFacts(facts, "2026-10-19").length, 1);
});

test("a newly available longer-horizon holdout cannot change an earlier historical prediction", () => {
  const before = backtest(snapshot).cases.find(
    (r) => r.method === "reference" && r.period === "Q1 FY27",
  );
  const later = structuredClone(snapshot);
  later.retrievedAt = "2026-12-02T00:00:00Z";
  later.panel.push({
    period: "Q2 FY27",
    end: "2026-10-30",
    frequency: "quarterly",
    availableAt: "2026-12-01",
    revenue: 900,
  });
  const after = backtest(later).cases.find(
    (r) => r.method === "reference" && r.period === "Q1 FY27",
  );
  assert.deepEqual(after.prediction, before.prediction);
});
