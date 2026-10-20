import { simulate } from "./model.js";
import { forecastPolicy } from "./policy.js";
import { INTERVAL_EVALUATION } from "./interval-policy.js";
import {
  quarterlyHistory,
  firstReleaseHistory,
  quarterDistance,
} from "./history.js";
export const VALIDATION_VERSION = "walk-forward-1.0";
export const VALIDATION_RULES = {
  minimumHistory: 8,
  minimumOrigins: 8,
  minimumCoverageCases: 20,
};
const average = (xs) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
export function scorePrediction(prediction, actual) {
  const error = prediction.p50 - actual;
  const covered = (lo, hi) =>
    Number.isFinite(lo) && Number.isFinite(hi)
      ? actual >= lo && actual <= hi
      : null;
  return {
    error,
    absoluteError: Math.abs(error),
    squaredError: error ** 2,
    percentageError: actual > 0 ? (100 * Math.abs(error)) / actual : null,
    covered50: covered(prediction.p25, prediction.p75),
    covered90: covered(prediction.p05, prediction.p95),
    intervalScore90:
      Number.isFinite(prediction.p05) && Number.isFinite(prediction.p95)
        ? prediction.p95 -
          prediction.p05 +
          20 * Math.max(prediction.p05 - actual, 0) +
          20 * Math.max(actual - prediction.p95, 0)
        : null,
  };
}
export function summarizeScores(rows) {
  const scored = rows.filter(
    (r) => Number.isFinite(r.prediction?.p50) && Number.isFinite(r.actual),
  );
  const values = (key) =>
    scored.map((r) => r[key]).filter((x) => x !== null && Number.isFinite(x));
  const intervals = scored.filter((r) => typeof r.covered90 === "boolean" &&
    Number.isFinite(r.prediction?.p05) && Number.isFinite(r.prediction?.p95));
  return {
    cases: scored.length,
    origins: new Set(scored.map((r) => r.cutoff)).size,
    mae: average(values("absoluteError")),
    rmse: scored.length ? Math.sqrt(average(values("squaredError"))) : null,
    mape: average(values("percentageError")),
    bias: average(values("error")),
    intervalCases: intervals.length,
    coverage90: intervals.length
      ? average(intervals.map((r) => Number(r.covered90)))
      : null,
    intervalScore90: average(values("intervalScore90")),
  };
}
const key = (r) => `${r.cutoff}:${r.period}:${r.horizon}`;
export function comparePaired(candidate, benchmark) {
  const other = new Map(benchmark.map((r) => [key(r), r]));
  const a = candidate.filter((r) => other.has(key(r))),
    b = a.map((r) => other.get(key(r)));
  const ca = summarizeScores(a),
    cb = summarizeScores(b);
  return {
    cases: a.length,
    origins: ca.origins,
    candidateMae: ca.mae,
    benchmarkMae: cb.mae,
    improvement: cb.mae > 0 ? 1 - ca.mae / cb.mae : null,
  };
}
export function historicalSnapshot(snapshot, origin) {
  const cutoff = origin.availableAt;
  const panel = snapshot.panel.filter(
    (p) => p.availableAt <= cutoff && p.end <= origin.end,
  );
  const baseline = panel.find(
    (p) => p.frequency === "quarterly" && p.end === origin.end,
  );
  if (!baseline || !Number.isFinite(baseline.nps) || !(baseline.attachment > 0))
    return null;
  const installed = snapshot.metrics
    .filter(
      (m) =>
        m.key === "installedBase" &&
        m.documentDate <= cutoff &&
        [0, 1].includes(quarterDistance(m.period, baseline.period)),
    )
    .sort((a, b) => b.documentDate.localeCompare(a.documentDate))[0];
  if (!installed) return null;
  // Cost disclosures have their own publication dates; release-day revenue does not make later costs observable.
  // Unobserved costs stay null so EBITDA is withheld instead of reported as a 0% margin.
  const cost = (name) => {
    const m = snapshot.metrics.find(
      (m) =>
        m.period === baseline.period &&
        m.key === name &&
        m.documentDate <= cutoff,
    );
    return Number.isFinite(m?.value) ? m.value : null;
  };
  return {
    version: `as-of-${cutoff}`,
    retrievedAt: cutoff,
    panel,
    // Revenue vintages public at the cutoff, so seasonality sees only what was known then.
    revenueFacts: (snapshot.revenueFacts || []).filter(
      (f) => f.availableAt <= cutoff,
    ),
    revenueHistory: (snapshot.revenueHistory || []).filter(
      (r) => r.filed <= cutoff,
    ),
    sources: (snapshot.sources || []).filter(
      (s) => !s.date || s.date <= cutoff,
    ),
    events: (snapshot.events || []).filter(
      (e) =>
        e.date <= cutoff &&
        (snapshot.sources.find((s) => s.id === e.sourceId)?.date || e.date) <=
          cutoff,
    ),
    baseline: {
      ...baseline,
      installedBase: installed.value,
      bridgeQuarters: quarterDistance(installed.period, baseline.period),
      adjustedGrossProfit: cost("adjustedGrossProfit"),
      adjustedEbitda: cost("adjustedEbitda"),
      transitionCosts: cost("transitionCosts"),
    },
  };
}
// Fixed candidate: median of available year-over-year rates, damped by 50%.
// Its specification is not selected using the holdout errors.
export function benchmarkPrediction(method, train, targetPeriod, horizon) {
  const last = train.at(-1);
  if (!last) return null;
  const sameSeason = train.find(
    (r) => quarterDistance(r.period, targetPeriod) === 4,
  );
  if (method === "naive") return last.revenue;
  if (method === "seasonal-naive") return sameSeason?.revenue ?? null;
  if (method === "drift") {
    const previous = train.at(-2);
    return previous && quarterDistance(previous.period, last.period) === 1
      ? Math.max(0, last.revenue + (last.revenue - previous.revenue) * horizon)
      : null;
  }
  if (method === "damped-yoy") {
    if (!sameSeason) return null;
    const rates = train
      .flatMap((r) => {
        const prior = train.find(
          (p) => quarterDistance(p.period, r.period) === 4,
        );
        return prior?.revenue > 0 ? [r.revenue / prior.revenue - 1] : [];
      })
      .sort((a, b) => a - b);
    if (!rates.length) return null;
    const mid =
      (rates[Math.floor((rates.length - 1) / 2)] +
        rates[Math.ceil((rates.length - 1) / 2)]) /
      2;
    return sameSeason.revenue * (1 + 0.5 * Math.max(-0.3, Math.min(0.4, mid)));
  }
  return null;
}
export function backtest(snapshot) {
  const history = quarterlyHistory(snapshot),
    first = firstReleaseHistory(snapshot);
  const methods = [
    ["reference", "Reference · reported currency basis"],
    ["legacy-basis", "Reference · previous FX deduction"],
    ["naive", "Last reported quarter"],
    ["seasonal-naive", "Same quarter last year"],
    ["drift", "Last quarterly change continued"],
    ["damped-yoy", "Damped year-over-year candidate"],
  ];
  const cases = [],
    skipped = [];
  for (const origin of first) {
    const train = quarterlyHistory(snapshot, origin.availableAt);
    if (train.at(-1)?.end !== origin.end) continue; // A late comparative is not a historical forecasting origin.
    const targets = first.filter((r) => {
      const h = quarterDistance(origin.period, r.period);
      return (
        h >= 1 &&
        h <= 8 &&
        r.availableAt > origin.availableAt &&
        r.end > origin.availableAt
      );
    });
    if (!targets.length) continue;
    const historical = historicalSnapshot(snapshot, origin);
    const structural = {};
    if (historical) {
      // Keep the production eight-quarter policy horizon fixed. Attachment ramps
      // must not change when more future holdouts become available for scoring.
      const input = forecastPolicy(historical).input;
      for (const [method, basis] of [
        ["reference", undefined],
        ["legacy-basis", "legacy-organic"],
      ])
        structural[method] = simulate(historical, input, {
          internal: true,
          baselineBasis: basis,
        }).quarterly;
    }
    for (const actual of targets) {
      const horizon = quarterDistance(origin.period, actual.period);
      for (const [method] of methods) {
        let prediction;
        if (["reference", "legacy-basis"].includes(method))
          prediction = structural[method]?.[horizon - 1]?.revenue;
        else {
          const point = benchmarkPrediction(
            method,
            train,
            actual.period,
            horizon,
          );
          if (point !== null && Number.isFinite(point))
            prediction = { p50: point };
        }
        if (!prediction) {
          skipped.push({
            method,
            cutoff: origin.availableAt,
            period: actual.period,
            horizon,
            reason:
              method.includes("reference") || method === "legacy-basis"
                ? "Operating inputs unavailable at cutoff"
                : "Required historical quarters unavailable at cutoff",
          });
          continue;
        }
        cases.push({
          method,
          trainThrough: origin.period,
          cutoff: origin.availableAt,
          period: actual.period,
          end: actual.end,
          actual: actual.revenue,
          actualAvailableAt: actual.availableAt,
          actualSource: actual.url,
          horizon,
          trainingCount: train.length,
          training: train.map((r) => ({
            period: r.period,
            availableAt: r.availableAt,
            revenue: r.revenue,
          })),
          prediction,
          ...scorePrediction(prediction, actual.revenue),
        });
      }
    }
  }
  const reference = cases.filter(
    (r) => r.method === "reference" && r.horizon === 1,
  );
  const paired = comparePaired(
    reference,
    cases.filter((r) => r.method === "naive" && r.horizon === 1),
  );
  const basisComparison = comparePaired(
    reference,
    cases.filter((r) => r.method === "legacy-basis" && r.horizon === 1),
  );
  let contiguous = history.length ? 1 : 0;
  for (
    let i = history.length - 2;
    i >= 0 && quarterDistance(history[i].period, history[i + 1].period) === 1;
    i--
  )
    contiguous++;
  const gates = [
    {
      name: "Contiguous quarterly history",
      actual: contiguous,
      required: VALIDATION_RULES.minimumHistory,
      pass: contiguous >= VALIDATION_RULES.minimumHistory,
    },
    {
      name: "Distinct one-quarter reference origins",
      actual: paired.origins,
      required: VALIDATION_RULES.minimumOrigins,
      pass: paired.origins >= VALIDATION_RULES.minimumOrigins,
    },
    {
      name: "One-quarter interval cases",
      actual: reference.length,
      required: VALIDATION_RULES.minimumCoverageCases,
      pass: reference.length >= VALIDATION_RULES.minimumCoverageCases,
    },
    {
      name: "Lower paired MAE than last-quarter benchmark",
      actual: paired.improvement,
      required: 0,
      pass: paired.improvement !== null && paired.improvement > 0,
    },
  ];
  return {
    version: VALIDATION_VERSION,
    intervalEvaluation: INTERVAL_EVALUATION,
    asOf: snapshot.retrievedAt.slice(0, 10),
    status: gates.every((g) => g.pass)
      ? "provisional"
      : "insufficient-evidence",
    history,
    historyCount: history.length,
    contiguousHistory: contiguous,
    cases,
    skipped,
    paired,
    basisComparison,
    gates,
    methods: methods.map(([id, label]) => ({
      id,
      label,
      ...summarizeScores(
        cases.filter((r) => r.method === id && r.horizon === 1),
      ),
    })),
    byHorizon: Array.from({ length: 8 }, (_, i) => ({
      horizon: i + 1,
      ...summarizeScores(
        cases.filter((r) => r.method === "reference" && r.horizon === i + 1),
      ),
    })),
    limitations: [
      "Retrospective tests use only publication-dated records available at each origin. Later comparatives do not move that date backwards.",
      "Actuals are first available standalone-quarter observations, not later restatements. Incomplete operating histories leave some structural cases unscored.",
      "Policy changes inspected against these holdouts are development diagnostics; they require future issued-forecast results before an accuracy claim.",
      "Coverage is descriptive. Small, dependent time-series samples do not establish a calibrated 90% interval. Eight-quarter accuracy is unmeasured where no cases exist.",
      "Fiscal-quarter distance defines horizon; publication lag can make the target quarter partly elapsed at issuance. This is not a fixed 90-day lead-time test.",
      "EBITDA is not backtested: comparable publication-dated adjusted cost histories are insufficient. No investment-performance claim is made.",
    ],
  };
}
