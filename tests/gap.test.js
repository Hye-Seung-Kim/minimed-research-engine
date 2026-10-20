import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simulate,
  makeBaseline,
  percentileGrid,
  percentileOf,
  DEFAULT_INPUT,
  MODEL_VERSION,
  random,
} from "../shared/minimed/model.js";
import {
  buildForecast,
  fiscalYearSpecs,
  forecastOutputIssues,
} from "../shared/minimed/forecast.js";
import { forecastPolicy } from "../shared/minimed/policy.js";
import { compareBenchmark } from "../shared/minimed/comparisons.js";
import { explainGap } from "../shared/minimed/gap.js";
import { backtest, historicalSnapshot } from "../shared/minimed/backtest.js";
import { firstReleaseHistory, quarterlyHistory } from "../shared/minimed/history.js";
import {
  estimateSeasonality,
  estimateRevenueVolatility,
} from "../shared/minimed/seasonality.js";

const snapshot = JSON.parse(
  readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)),
);
const guidance = JSON.parse(
  readFileSync(new URL("../data/minimed/guidance.json", import.meta.url)),
);
const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const forecast = {
  ...buildForecast(snapshot),
  id: "test",
  createdAt: snapshot.retrievedAt,
};
const today = { today: snapshot.retrievedAt.slice(0, 10) };

test("volatility multiplier is calibrated on the exact estimator and withheld without enough history", () => {
  const v = makeBaseline(snapshot, DEFAULT_INPUT).volatility;
  assert.equal(v.status, "estimated");
  assert.equal(v.changes, 6);
  // The seasonal fit leaves far less information than six independent changes; the
  // calibrated multiplier is much larger than the chi-square value √(5/χ²₀.₁₀(5)) ≈ 1.76.
  assert.ok(v.multiplier > 3);
  close(v.sigma, v.sampleSigma * v.multiplier, 1e-12);
  assert.ok(v.typicalSigma > v.sampleSigma && v.typicalSigma < v.sigma);
  assert.equal(v.ratioGrid.length, 1000);
  const origin = firstReleaseHistory(snapshot).find((r) => r.period === "Q4 FY26");
  const past = makeBaseline(historicalSnapshot(snapshot, origin), DEFAULT_INPUT);
  assert.equal(past.volatility.status, "unavailable");
  assert.equal(past.volatility.sigma, 0);
  // The lone retrospective case therefore keeps its parameter-only prediction.
  const reference = backtest(snapshot).cases.find((c) => c.method === "reference");
  close(reference.prediction.p50, 892.8, 0.1);
});

// Synthetic seven-quarter histories on the snapshot's calendar: log random walk with
// drift, Gaussian shocks of known s.d. and real seasonality (the estimator must not care).
function syntheticHistories(runs, trueSigma, seed) {
  const dates = quarterlyHistory(snapshot).map((r) => ({ period: r.period, end: r.end }));
  const rng = random(seed);
  const normal = () => Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) * Math.cos(2 * Math.PI * rng());
  const season = { 1: -0.03, 2: 0, 3: 0.01, 4: 0.02 };
  return { normal, rng, histories: Array.from({ length: runs }, () => {
    let log = 7;
    const panel = dates.map((d) => {
      log += 0.03 + trueSigma * normal();
      return { ...d, frequency: "quarterly", availableAt: "2026-10-19", revenue: Math.exp(log + season[d.period[1]]) };
    });
    return { retrievedAt: "2026-10-19T23:00:00Z", baseline: { period: "Q1 FY27" }, panel };
  }) };
}
test("the 90% volatility upper bound covers the true shock s.d. about 90% of the time", () => {
  const { histories } = syntheticHistories(2000, 0.03, 918273);
  const covered = histories.filter((h) => estimateRevenueVolatility(h, estimateSeasonality(h, 0, 0), 0, 0).sigma >= 0.03).length;
  // 2,000 runs: binomial s.e. ≈ 0.7 percentage points. The chi-square version gave ≈ 58%.
  assert.ok(Math.abs(covered / 2000 - 0.9) < 0.025, `coverage ${covered / 2000}`);
});
test("per-path volatility draws give nominal 90% coverage of the cumulative shock", () => {
  const { histories, normal, rng } = syntheticHistories(800, 0.03, 424242);
  for (const h of [1, 4]) {
    let hits = 0;
    for (const history of histories) {
      const v = estimateRevenueVolatility(history, estimateSeasonality(history, 0, 0), 0, 0);
      let realised = 0;
      for (let i = 0; i < h; i++) realised += 0.03 * normal();
      const draws = Array.from({ length: 1000 }, () => {
        const sigma = v.sampleSigma / v.ratioGrid[Math.floor(rng() * 1000)];
        let c = 0;
        for (let i = 0; i < h; i++) c += sigma * normal();
        return c;
      }).sort((x, y) => x - y);
      if (realised >= draws[50] && realised <= draws[949]) hits++;
    }
    // 800 runs: binomial s.e. ≈ 1.1 percentage points.
    assert.ok(Math.abs(hits / 800 - 0.9) < 0.04, `h${h} coverage ${hits / 800}`);
  }
});

test("revenue shocks widen the fan, barely move the median, and stay out of driver attribution", () => {
  const input = { ...forecastPolicy(snapshot).input, paths: 2000 };
  const quiet = simulate(snapshot, input, { internal: true, revenueNoise: false });
  const noisy = simulate(snapshot, input, { internal: true });
  for (const q of [0, 7]) {
    const a = quiet.quarterly[q].revenue, b = noisy.quarterly[q].revenue;
    // The shock has a zero median per path; the mixture median is not exactly invariant.
    assert.ok(Math.abs(b.p50 / a.p50 - 1) < 0.005);
    assert.ok(b.p95 - b.p05 > (a.p95 - a.p05) * 1.3);
  }
  const h1 = noisy.quarterly[0].revenue;
  assert.ok((h1.p95 - h1.p05) / 2 / h1.p50 > 0.03);
  close(noisy.attribution.find((a) => a.id === "residual").value, 0);
  assert.ok(Number.isFinite(noisy.attribution.find((a) => a.id === "shock").value));
  // The calibration grid drives the draws but is not stored in each result.
  assert.equal("ratioGrid" in noisy.baseline.volatility, false);
});

test("fiscal-year totals combine reported quarters with simulated quarters on the same paths", () => {
  const specs = fiscalYearSpecs(snapshot, 8);
  assert.deepEqual(specs.map((s) => s.period), ["FY27", "FY28"]);
  assert.deepEqual(specs[0].quarters, [1, 2, 3]);
  assert.equal(specs[0].offset, 843);
  assert.equal(specs[1].offset, 0);
  const fy27 = forecast.periodSums.find((p) => p.period === "FY27").revenue;
  assert.ok(fy27.p05 < fy27.p50 && fy27.p50 < fy27.p95);
  assert.equal(fy27.grid.length, 99);
  const grid = percentileGrid([1, 2, 3, 4, 5]);
  close(percentileOf(grid, 3), 50, 1e-9);
  assert.equal(percentileOf(grid, 0), 0.5);
  assert.equal(percentileOf(grid, 9), 99.5);
});

test("guidance is located in the simulated annual distribution", () => {
  const c = compareBenchmark(guidance[0], snapshot, forecast, today);
  assert.equal(c.status, "comparable");
  const fy27 = forecast.periodSums.find((p) => p.period === "FY27").revenue;
  assert.equal(c.modelValue, fy27.p50);
  assert.equal(c.judgment, "inside-range");
  assert.ok(c.benchmarkPercentile > 50 && c.benchmarkPercentile < 95);
  const far = compareBenchmark({ ...guidance[0], low: 4200, high: 4200 }, snapshot, forecast, today);
  assert.equal(far.judgment, "outside-range");
  assert.ok(far.benchmarkPercentile > 95);
  // Organic growth guidance still needs a currency bridge.
  assert.equal(compareBenchmark(guidance[1], snapshot, forecast, today).reasons[0].code, "basis-mismatch");
});

test("the gap bridge reconciles exactly and single-lever solutions are consistent", () => {
  const e = compareBenchmark(guidance[0], snapshot, forecast, today).explanation;
  assert.equal(e.status, "explained");
  // Starting point: reported Q1 plus three quarters at the 13-week run-rate.
  close(e.anchor, 843 + 3 * (843 - 716 * 0.05));
  close(e.anchor + e.contributions.reduce((s, c) => s + c.value, 0), e.central);
  close(e.central + e.monteCarlo, e.modelMedian);
  close(e.modelMedian - e.benchmark, e.gap);
  const lever = (id) => e.levers.find((l) => l.id === id);
  assert.ok(lever("attachment").required > lever("attachment").policyValue);
  assert.ok(lever("arpu").required > lever("arpu").policyValue);
  assert.ok(e.uniformUplift > 0);
  // A benchmark equal to the model median needs no change to any lever.
  const spec = { quarters: [1, 2, 3], offset: 843 };
  const same = explainGap(snapshot, forecast, spec, e.modelMedian, e.modelMedian);
  for (const l of same.levers) close(l.required, l.policyValue, 1e-6);
  close(same.uniformUplift, 0, 1e-12);
});

test("the gap is not decomposed with a different model or data snapshot", () => {
  const spec = { quarters: [1], offset: 0 };
  assert.equal(explainGap(snapshot, { ...forecast, modelVersion: "1.3.0" }, spec, 1, 1).status, "unavailable");
  assert.equal(explainGap({ ...snapshot, version: "other" }, forecast, spec, 1, 1).status, "unavailable");
  assert.equal(forecast.modelVersion, MODEL_VERSION);
});

// Regressions from the independent 1.4.0 audit (docs/forecast-1.4-independent-audit.md).
function nextRelease() {
  // Synthetic test data, not a disclosure: Q2 FY27 revenue of $1,000m published 1 Dec 2026.
  const next = structuredClone(snapshot);
  next.version = "synthetic-next-release";
  next.retrievedAt = "2026-12-01T00:00:00Z";
  next.revenueFacts.push({
    start: "2026-08-01", end: "2026-10-30", revenue: 1000, availableAt: "2026-12-01",
    accession: "0002062583-26-999999", tag: "RevenueFromContractWithCustomerExcludingAssessedTax",
    form: "10-Q", url: "https://example.com/synthetic-sec-fixture",
  });
  return next;
}
test("a newly reported quarter replaces its simulated value in the annual total", () => {
  const next = nextRelease();
  const spec = fiscalYearSpecs(next, 8).find((s) => s.period === "FY27");
  assert.equal(spec.offset, 1843);
  assert.deepEqual(spec.quarters, [2, 3]);
  assert.deepEqual(spec.reported.map((p) => p.period), ["Q1 FY27", "Q2 FY27"]);
  const fresh = { ...buildForecast(next), id: "next", createdAt: next.retrievedAt };
  const c = compareBenchmark(guidance[0], next, fresh, { today: "2026-12-01" });
  const shown = c.components.filter((p) => p.type === "actual").reduce((s, p) => s + p.value, 0);
  assert.equal(fresh.periodSums.find((s) => s.period === "FY27").offset, shown);
  assert.equal(c.distributionStatus, "joint");
  assert.match(c.distributionNote, /Q2 FY27 is fixed at reported revenue/);
  const e = c.explanation;
  close(e.anchor + e.contributions.reduce((s, x) => s + x.value, 0) + e.monteCarlo, c.modelValue);
});
test("a saved annual distribution that predates a new actual is not shown as the model view", () => {
  const next = nextRelease();
  // The forecast built before the release still simulates Q2; the current table shows it reported.
  const c = compareBenchmark(guidance[0], next, forecast, { today: "2026-12-01" });
  assert.equal(c.distributionStatus, "stale");
  assert.equal(c.interval, null);
  assert.equal(c.benchmarkPercentile, null);
  close(c.modelValue, c.components.reduce((s, p) => s + p.value, 0));
});
test("stored forecasts are checked against the snapshot before reuse", () => {
  assert.deepEqual(forecastOutputIssues(forecast, snapshot), []);
  const partial = structuredClone(forecast);
  delete partial.periodSums;
  assert.ok(forecastOutputIssues(partial, snapshot).some((i) => i.includes("fiscal-year")));
  const noGrid = structuredClone(forecast);
  delete noGrid.quarterly[0].revenue.grid;
  assert.ok(forecastOutputIssues(noGrid, snapshot).length);
  assert.ok(forecastOutputIssues({ ...forecast, outputVersion: undefined }, snapshot).length);
  // The same forecast is stale against a snapshot with a newer reported quarter.
  assert.ok(forecastOutputIssues(forecast, nextRelease()).length);
});
