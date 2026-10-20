import { firstReleaseHistory, quarterlyHistory } from "./history.js";
import { scorePrediction, summarizeScores } from "./backtest.js";
import { forecastReliability } from "./reliability.js";
import { MODEL_VERSION, simulate, validateInput } from "./model.js";
import {
  forecastPolicy,
  forecastPeriod,
  FORECAST_POLICY_VERSION,
} from "./policy.js";
export {
  forecastPolicy,
  forecastPeriod,
  FORECAST_POLICY_VERSION,
} from "./policy.js";
export function forecastSignatureData(snapshot) {
  return {
    policy: forecastPolicy(snapshot),
    modelVersion: MODEL_VERSION,
    outputVersion: FORECAST_OUTPUT_VERSION,
    baseline: snapshot.baseline,
    panel: snapshot.panel,
    events: snapshot.events,
    revenueFacts: snapshot.revenueFacts || [],
    revenueHistory: snapshot.revenueHistory || [],
    operatingEvidence: snapshot.metrics.filter((m) =>
      [
        "installedBase",
        "adjustedGrossProfit",
        "adjustedEbitda",
        "transitionCosts",
      ].includes(m.key),
    ),
  };
}
// Fiscal years fully covered by reported quarters plus forecast quarters. A reported
// quarter always wins over a simulated one, including SEC revenue published after the
// reviewed operating baseline; it enters as a fixed offset. The remaining quarters come
// from the same simulated paths, so the annual median and range are one distribution.
export function fiscalYearSpecs(snapshot, quarters) {
  const reported = quarterlyHistory(snapshot);
  const simulated = new Map(),
    years = new Set();
  for (let q = 1; q <= quarters; q++) {
    const period = forecastPeriod(snapshot.baseline.period, q);
    simulated.set(period, q);
    years.add(period.slice(3));
  }
  return [...years].flatMap((year) => {
    const parts = [1, 2, 3, 4].map((n) => {
      const period = `Q${n} ${year}`;
      const actual = reported.find((r) => r.period === period);
      if (actual) return { period, type: "actual", value: actual.revenue };
      if (simulated.has(period)) return { period, type: "forecast", q: simulated.get(period) };
      return { period, type: "missing" };
    });
    const forecastParts = parts.filter((p) => p.type === "forecast");
    if (parts.some((p) => p.type === "missing") || !forecastParts.length) return [];
    const actuals = parts.filter((p) => p.type === "actual");
    return [
      {
        period: year,
        quarters: forecastParts.map((p) => p.q),
        offset: actuals.reduce((s, p) => s + p.value, 0),
        reported: actuals.map((p) => ({ period: p.period, value: p.value })),
      },
    ];
  });
}
// Bump when the stored forecast's required fields or their construction change.
export const FORECAST_OUTPUT_VERSION = 2;
// Structural checks on a stored forecast against the snapshot it claims to describe.
// A cached record that fails is recomputed rather than served.
export function forecastOutputIssues(forecast, snapshot) {
  const issues = [];
  const keys = ["p05", "p25", "p50", "p75", "p95"];
  const object = (x) => x && typeof x === "object" && !Array.isArray(x);
  const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(a), Math.abs(b));
  const distribution = (d, grid = true) => {
    if (!object(d) || !keys.every((k, i) => Number.isFinite(d[k]) && d[k] > 0 && (!i || d[k] >= d[keys[i - 1]])) || !Number.isFinite(d.mean) || d.mean <= 0) return false;
    return !grid || (Array.isArray(d.grid) && d.grid.length === 99 &&
      d.grid.every((x, i) => Number.isFinite(x) && x > 0 && (!i || x >= d.grid[i - 1])) &&
      [4, 24, 49, 74, 94].every((index, i) => near(d.grid[index], d[keys[i]])));
  };
  const signedDistribution = (d) => object(d) && [...keys, "mean"].every((k) => Number.isFinite(d[k])) && keys.every((k, i) => !i || d[k] >= d[keys[i - 1]]);
  if (!object(forecast)) return ["forecast must be an object"];
  if (forecast.outputVersion !== FORECAST_OUTPUT_VERSION) issues.push(`output version ${forecast.outputVersion ?? "missing"} (expected ${FORECAST_OUTPUT_VERSION})`);
  if (forecast.modelVersion !== MODEL_VERSION) issues.push("model version differs from running code");
  if (forecast.policy?.version !== FORECAST_POLICY_VERSION) issues.push("policy version differs from running code");
  if (forecast.dataVersion !== snapshot.version) issues.push("data version differs from original snapshot");
  if (forecast.baseline?.period !== snapshot.baseline.period || forecast.baseline?.end !== snapshot.baseline.end) issues.push("baseline identity differs from original snapshot");
  let quarters = null;
  try {
    const input = validateInput(forecast.policy?.input);
    const sameInput = (a, b) => b && Object.keys(a).every((key) => a[key] === b[key]);
    if (!sameInput(input, forecast.input)) issues.push("simulation input differs from recorded policy");
    if (!sameInput(forecastPolicy(snapshot).input, input)) issues.push("policy inputs differ from original snapshot");
    quarters = input.quarters;
  } catch { issues.push("invalid forecast policy inputs"); }
  if (!Array.isArray(forecast.quarterly) || forecast.quarterly.length !== quarters) issues.push("quarterly rows do not match the policy horizon");
  else forecast.quarterly.forEach((row, i) => {
    if (!object(row) || row.quarter !== i + 1 || row.period !== forecastPeriod(snapshot.baseline.period, i + 1)) issues.push(`quarter ${i + 1} identity`);
    if (!distribution(row?.revenue)) issues.push(`quarter ${i + 1} revenue distribution`);
  });
  const last = Array.isArray(forecast.quarterly) ? forecast.quarterly.at(-1) : null;
  if (!distribution(forecast.revenue, false) || ![...keys, "mean"].every((key) => near(forecast.revenue?.[key], last?.revenue?.[key]))) issues.push("terminal headline differs from last quarter");
  if (!distribution(forecast.cumulativeRevenue, false)) issues.push("cumulative revenue distribution");
  const costsObserved = Number.isFinite(snapshot.baseline.adjustedGrossProfit) && Number.isFinite(snapshot.baseline.adjustedEbitda);
  if (costsObserved && (!signedDistribution(forecast.margin) ||
      ![...keys, "mean"].every((key) => near(forecast.margin?.[key], last?.margin?.[key])) ||
      !Array.isArray(forecast.quarterly) || forecast.quarterly.some((row) => !signedDistribution(row?.margin)))) issues.push("margin distributions missing or inconsistent");
  if (!Array.isArray(forecast.periodSums)) issues.push("fiscal-year distributions missing");
  else if (quarters) {
    const expected = fiscalYearSpecs(snapshot, quarters);
    const same = (a, b) => object(b) && a.period === b.period && JSON.stringify(a.quarters) === JSON.stringify(b.quarters) && near(a.offset, b.offset) && JSON.stringify(a.reported) === JSON.stringify(b.reported);
    if (expected.length !== forecast.periodSums.length || expected.some((spec, i) => !same(spec, forecast.periodSums[i]))) issues.push("fiscal-year specifications differ from the snapshot's reported quarters");
    for (const sum of forecast.periodSums) if (!distribution(sum?.revenue)) issues.push(`${sum?.period || "unknown year"} revenue distribution`);
  }
  const r = forecast.reliability;
  const count = (n) => Number.isInteger(n) && n >= 0;
  if (!r || !["summaries", "gates", "byHorizon", "stressScenarios"].every((key) => Array.isArray(r[key])) || !object(r.paired) || typeof r.note !== "string" ||
      r.summaries.some((m) => !object(m) || typeof m.id !== "string" || !count(m.cases)) ||
      r.gates.some((g) => !object(g) || typeof g.name !== "string" || typeof g.pass !== "boolean") ||
      r.byHorizon.length !== 8 || r.byHorizon.some((h, i) => !object(h) || h.horizon !== i + 1 || !count(h.cases) || !count(h.intervalCases)) ||
      r.stressScenarios.some((s) => !object(s) || typeof s.label !== "string" || !Array.isArray(s.quarterly) || s.quarterly.length !== quarters || s.quarterly.some((q) => !object(q) || !Number.isFinite(q.median)))) issues.push("reliability summary missing or invalid");
  const sensitivity = r?.intervalSensitivity;
  const ids = ["independent", "persistent", "reversing", "mixed"];
  if (sensitivity?.version !== "shock-stress-1" || typeof sensitivity.note !== "string" || !Array.isArray(sensitivity.scenarios) ||
      sensitivity.scenarios.length !== ids.length || sensitivity.scenarios.some((row, i) =>
        row?.id !== ids[i] || !Array.isArray(row.horizons) || row.horizons.length !== new Set([1, 4, quarters]).size ||
        row.horizons.some((h) => !distribution(h, false)))) issues.push("shock sensitivity report missing or invalid");
  return issues;
}

export function buildForecast(snapshot) {
  const policy = forecastPolicy(snapshot);
  const result = simulate(snapshot, policy.input, {
    periodSums: fiscalYearSpecs(snapshot, policy.input.quarters),
  });
  return {
    ...result,
    outputVersion: FORECAST_OUTPUT_VERSION,
    policy,
    reliability: forecastReliability(snapshot, policy.input),
    quarterly: result.quarterly.map((row) => ({
      ...row,
      period: forecastPeriod(snapshot.baseline.period, row.quarter),
    })),
  };
}
export function pendingFilings(snapshot) {
  const reviewed = new Set(snapshot.sources.map((s) => s.url));
  const reviewedDate =
    snapshot.sources
      .filter((s) => ["annual", "quarterly"].includes(s.id))
      .map((s) => s.date)
      .sort()
      .at(-1) || snapshot.baseline.availableAt;
  return (snapshot.filings || []).filter(
    (f) =>
      ["10-Q", "10-K", "10-Q/A", "10-K/A", "8-K"].includes(f.form) &&
      f.date >= reviewedDate &&
      !reviewed.has(f.url),
  );
}
export function scoreForecast(forecast, snapshot) {
  const actuals = firstReleaseHistory(snapshot);
  return forecast.quarterly.map((row) => {
    const actual = actuals.find((p) => p.period === row.period);
    // Require a genuinely later publication, not a retrospective fit to already known data.
    const observable =
      actual &&
      actual.availableAt > forecast.createdAt.slice(0, 10) &&
      actual.availableAt <= snapshot.retrievedAt.slice(0, 10);
    return {
      ...row,
      actual: observable ? actual.revenue : null,
      knownActual: actual?.revenue ?? null,
      scoreStatus: observable
        ? "scored"
        : actual
          ? "known-at-issuance"
          : "awaiting-release",
      actualAvailableAt: observable ? actual.availableAt : null,
      actualSource: observable ? actual.url : null,
      error: observable ? row.revenue.p50 - actual.revenue : null,
      covered90: observable
        ? actual.revenue >= row.revenue.p05 && actual.revenue <= row.revenue.p95
        : null,
    };
  });
}

export function issuedForecastPerformance(forecasts, snapshot) {
  const rows = forecasts
    .filter(
      (f) =>
        f.modelVersion === MODEL_VERSION &&
        f.policy?.version === FORECAST_POLICY_VERSION,
    )
    .flatMap((f) =>
      scoreForecast(f, snapshot)
        .filter((r) => r.actual !== null)
        .map((r) => ({
          cutoff: f.createdAt,
          period: r.period,
          horizon: r.quarter,
          prediction: r.revenue,
          actual: r.actual,
          ...scorePrediction(r.revenue, r.actual),
        })),
    );
  return {
    modelVersion: MODEL_VERSION,
    policyVersion: FORECAST_POLICY_VERSION,
    byHorizon: Array.from({ length: 8 }, (_, i) => {
      const scored = rows.filter((r) => r.horizon === i + 1);
      // Weight each actual quarter once: frequent revisions must not dominate the
      // error. All scored revisions predate the actual, so keep the latest issued.
      const latest = new Map();
      for (const r of scored)
        if (!latest.has(r.period) || r.cutoff > latest.get(r.period).cutoff)
          latest.set(r.period, r);
      return {
        horizon: i + 1,
        ...summarizeScores([...latest.values()]),
        cases: scored.length,
        targetPeriods: latest.size,
      };
    }),
  };
}
