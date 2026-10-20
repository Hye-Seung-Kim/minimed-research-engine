import { quarterlyHistory, quarterWeeks, quarterDistance } from "./history.js";
// Ratio-to-trend seasonal factors from publication-dated quarterly revenue.
// log(revenue₁₃) = a + b·t + s_q with Σ s_q = 0; 14-week quarters are put on a
// 13-week basis first so the extra week is not mistaken for seasonality.
export const SEASONALITY_RULES = {
  // Residual degrees of freedom after the trend and three seasonal effects.
  minimumResidualDof: 2,
  // Each fiscal quarter's effect is shrunk by n / (n + priorQuarters) toward zero.
  priorQuarters: 1,
};
const unavailable = (reason, extra = {}) => ({
  status: "unavailable",
  effects: { 1: 0, 2: 0, 3: 0, 4: 0 },
  observations: 0,
  counts: { 1: 0, 2: 0, 3: 0, 4: 0 },
  reason,
  ...extra,
});
function solve(matrix, vector) {
  const n = vector.length,
    a = matrix.map((row, i) => [...row, vector[i]]);
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(a[r][i]) > Math.abs(a[pivot][i])) pivot = r;
    if (Math.abs(a[pivot][i]) < 1e-12) return null;
    [a[i], a[pivot]] = [a[pivot], a[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = a[r][i] / a[i][i];
      for (let c = i; c <= n; c++) a[r][c] -= f * a[i][c];
    }
  }
  return a.map((row, i) => row[n] / row[i]);
}
// Publication-dated quarters with log revenue on a 13-week basis.
function thirteenWeekSeries(snapshot, extraWeekPpt, baselineExtraWeek) {
  const b = snapshot.baseline;
  return quarterlyHistory(snapshot)
    .filter((r) => /^Q[1-4] FY\d+$/.test(r.period))
    .map((r) => ({
      period: r.period,
      log: Math.log(
        quarterWeeks(r.period) > 13
          ? r.period === b?.period && Number.isFinite(baselineExtraWeek)
            ? r.revenue - baselineExtraWeek
            : (r.revenue * 100) / (100 + extraWeekPpt)
          : r.revenue,
      ),
    }));
}
export const VOLATILITY_RULES = {
  minimumChanges: 4,
  coverage: 0.9,
  calibrationDraws: 20000,
  calibrationSeed: 0x5eed1234,
};
// Deterministic generator for the calibration below (same family as the model's).
function generator(seed) {
  let state = seed >>> 0;
  const uniform = () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(Math.max(uniform(), 1e-12))) *
    Math.cos(2 * Math.PI * uniform());
}
// Sample s.d. of adjacent quarter-on-quarter log changes after removing unshrunk OLS
// seasonal effects (when seasonal adjustment applies). Unshrunk OLS effects make the
// residual a linear function of the shocks alone, so s / σ does not depend on the true
// trend or seasonality; that is what allows the calibration below.
function volatilityStatistic(periods, y, seasonal) {
  let effect = () => 0;
  if (seasonal) {
    const fit = fitSeasonal(periods, y);
    if (fit.ok) effect = (p) => fit.raw[p[1]];
  }
  const changes = periods.slice(1).flatMap((p, i) =>
    quarterDistance(periods[i], p) === 1
      ? [y[i + 1] - effect(p) - (y[i] - effect(periods[i]))]
      : [],
  );
  const n = changes.length;
  if (n < VOLATILITY_RULES.minimumChanges) return { n };
  const mean = changes.reduce((a, b) => a + b, 0) / n;
  return {
    n,
    mean,
    s: Math.sqrt(changes.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1)),
  };
}
// Distribution of R = s / σ when log revenue is a random walk with independent Gaussian
// quarterly shocks, found by simulating this exact estimator on the same quarters
// (including gaps, seasonal fitting and differencing). R is pivotal, so:
// - c = 1 / R₀.₁₀ gives P(c·s ≥ σ) = 90%: a valid upper bound on the shock s.d.;
// - drawing σ = s / R per path makes s·√h·Z/R the predictive pivot for an h-quarter
//   cumulative shock, so the shock layer's ranges have nominal coverage at each horizon.
// This replaces a chi-square formula that assumed independent residuals and ignored the seasonal fit.
const calibrations = new Map();
export function volatilityCalibration(periods, seasonal) {
  const key = `${seasonal}|${periods.join(",")}`;
  if (calibrations.has(key)) return calibrations.get(key);
  const normal = generator(VOLATILITY_RULES.calibrationSeed);
  const ratios = [];
  for (let draw = 0; draw < VOLATILITY_RULES.calibrationDraws; draw++) {
    let level = 0;
    const y = periods.map((p, i) => {
      if (i)
        for (let k = 0; k < quarterDistance(periods[i - 1], p); k++)
          level += normal();
      return level;
    });
    const stat = volatilityStatistic(periods, y, seasonal);
    if (Number.isFinite(stat.s) && stat.s > 0) ratios.push(stat.s);
  }
  ratios.sort((x, z) => x - z);
  const at = (q) => ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * q))];
  const value = ratios.length
    ? {
        multiplier: 1 / at(1 - VOLATILITY_RULES.coverage),
        medianRatio: at(0.5),
        // 1,000 equally spaced quantiles of R for per-path draws.
        ratioGrid: Array.from({ length: 1000 }, (_, k) => at((k + 0.5) / 1000)),
      }
    : null;
  calibrations.set(key, value);
  return value;
}
export function estimateRevenueVolatility(
  snapshot,
  seasonality,
  extraWeekPpt,
  baselineExtraWeek,
) {
  if (!snapshot.retrievedAt || !snapshot.panel)
    return { status: "unavailable", sigma: 0, changes: 0, reason: "No publication-dated revenue history supplied." };
  const rows = thirteenWeekSeries(snapshot, extraWeekPpt, baselineExtraWeek);
  const periods = rows.map((r) => r.period),
    y = rows.map((r) => r.log);
  const seasonal = seasonality?.status !== "unavailable";
  const stat = volatilityStatistic(periods, y, seasonal);
  if (!Number.isFinite(stat.s))
    return {
      status: "unavailable",
      sigma: 0,
      changes: stat.n,
      reason: `${stat.n} adjacent quarter changes were public; ${VOLATILITY_RULES.minimumChanges} are required. The fan shows parameter uncertainty only and is uncalibrated.`,
    };
  const calibration = volatilityCalibration(periods, seasonal);
  if (!calibration)
    return { status: "unavailable", sigma: 0, changes: stat.n, reason: "Volatility calibration failed." };
  const sigma = stat.s * calibration.multiplier;
  return {
    status: "estimated",
    // σ is the 90% upper confidence bound on the shock s.d.; the fan does not use it
    // as a fixed scale but draws σ = s / R per path from ratioGrid.
    sigma,
    typicalSigma: stat.s / calibration.medianRatio,
    sampleSigma: stat.s,
    multiplier: calibration.multiplier,
    ratioGrid: calibration.ratioGrid,
    changes: stat.n,
    meanChange: stat.mean,
    seasonalAdjustment: seasonal,
    reason: `${stat.n} ${seasonal ? "seasonally adjusted " : ""}quarter-on-quarter revenue changes have a sample s.d. of ${(stat.s * 100).toFixed(2)}%. Simulating this exact estimator (same quarters${seasonal ? ", seasonal fit" : ""} and differencing) under independent Gaussian quarterly shocks to log revenue gives a median shock s.d. of ${((stat.s / calibration.medianRatio) * 100).toFixed(2)}% and a 90% upper bound of ${(sigma * 100).toFixed(2)}%. Each simulated path draws its own shock s.d. from that distribution, so the shock layer's ranges have nominal coverage under this assumption. Autocorrelated, fat-tailed or regime-changing shocks are not covered, and out-of-sample forecast coverage is unverified.`,
  };
}
// Gated OLS fit of log revenue on [1, t, sum-to-zero quarter effects].
function fitSeasonal(periods, y) {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (const p of periods) counts[p[1]]++;
  const dof = periods.length - 5;
  if (Object.values(counts).some((c) => c === 0))
    return { ok: false, counts, reason: "Every fiscal quarter must be observed at least once." };
  if (dof < SEASONALITY_RULES.minimumResidualDof)
    return {
      ok: false,
      counts,
      reason: `${periods.length} quarters leave ${Math.max(dof, 0)} residual degrees of freedom; ${SEASONALITY_RULES.minimumResidualDof} are required.`,
    };
  const design = periods.map((period) => {
    const q = Number(period[1]);
    return [
      1,
      quarterDistance(periods[0], period),
      ...[1, 2, 3].map((k) => (q === k ? 1 : q === 4 ? -1 : 0)),
    ];
  });
  const p = design[0].length;
  const xtx = Array.from({ length: p }, (_, i) =>
    Array.from({ length: p }, (_, j) =>
      design.reduce((s, row) => s + row[i] * row[j], 0),
    ),
  );
  const xty = Array.from({ length: p }, (_, i) =>
    design.reduce((s, row, k) => s + row[i] * y[k], 0),
  );
  const beta = solve(xtx, xty);
  if (!beta || beta.some((x) => !Number.isFinite(x)))
    return { ok: false, counts, reason: "Seasonal regression is not identified." };
  const residuals = y.map(
    (v, i) => v - design[i].reduce((s, x, j) => s + x * beta[j], 0),
  );
  return {
    ok: true,
    counts,
    dof,
    raw: { 1: beta[2], 2: beta[3], 3: beta[4], 4: -(beta[2] + beta[3] + beta[4]) },
    residualSd: Math.sqrt(residuals.reduce((s, e) => s + e * e, 0) / dof),
  };
}
export function estimateSeasonality(snapshot, extraWeekPpt, baselineExtraWeek) {
  if (!snapshot.retrievedAt || !snapshot.panel)
    return unavailable("No publication-dated revenue history supplied.");
  const series = thirteenWeekSeries(snapshot, extraWeekPpt, baselineExtraWeek);
  const periods = series.map((r) => r.period);
  const fit = fitSeasonal(periods, series.map((r) => r.log));
  if (!fit.ok)
    return unavailable(fit.reason, { observations: periods.length, counts: fit.counts });
  const { raw, counts, dof } = fit;
  const shrunk = Object.fromEntries(
    Object.entries(raw).map(([q, s]) => [
      q,
      (s * counts[q]) / (counts[q] + SEASONALITY_RULES.priorQuarters),
    ]),
  );
  const centre = (shrunk[1] + shrunk[2] + shrunk[3] + shrunk[4]) / 4;
  return {
    status: "provisional",
    effects: Object.fromEntries(
      Object.entries(shrunk).map(([q, s]) => [q, s - centre]),
    ),
    rawEffects: raw,
    observations: periods.length,
    counts,
    residualDof: dof,
    residualSd: fit.residualSd,
    periods,
    reason: `Log-linear trend with sum-to-zero quarter effects on ${periods.length} publication-dated quarters (${dof} residual degrees of freedom). Effects are shrunk by n/(n+${SEASONALITY_RULES.priorQuarters}) toward no seasonality; estimation error is not in the fan.`,
  };
}
