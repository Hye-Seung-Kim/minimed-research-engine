import { forecastPeriod, quarterWeeks } from "./history.js";
import { revenueShocks, SHOCK_SCENARIOS } from "./shocks.js";
import {
  estimateSeasonality,
  estimateRevenueVolatility,
} from "./seasonality.js";
export const MODEL_VERSION = "1.6.0";
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;

export const PARAMETERS = {
  growth: {
    label: "New-patient placement growth",
    unit: "% / year",
    min: -25,
    max: 40,
    step: 1,
    value: 5,
    description:
      "Assumed annual growth in organic new-patient placements; bounded normal. Total historical NPS informs variance only; renewals scale with the installed base.",
    source: "Q1 FY27:npsGrowth",
  },
  conversion: {
    label: "Competitive conversion",
    unit: "% uplift",
    min: 0,
    max: 30,
    step: 1,
    value: 8,
    description:
      "Incremental new-to-company placements relative to baseline NPS. Triangular prior; no market-share claim.",
    source: "q1",
  },
  attachment: {
    label: "CGM attachment target",
    unit: "%",
    min: 40,
    max: 95,
    step: 1,
    value: 76,
    description:
      "End-of-horizon attachment; bounded beta distribution. Current reported attachment is 69%.",
    source: "Q1 FY27:attachment",
  },
  arpu: {
    label: "CGM revenue / user growth",
    unit: "% / year",
    min: -20,
    max: 25,
    step: 1,
    value: 2,
    description:
      "CGM revenue per attached user; lognormal growth factor. Consumables accrue to all pump users.",
    source: "Q1 FY27:cgmRevenue",
  },
  renewalShare: {
    label: "Renewals within NPS",
    unit: "%",
    min: 0,
    max: 100,
    step: 1,
    value: 55,
    description:
      "Assumed split. Renewals maintain the installed base and are never counted as new users.",
    source: "quarterly",
  },
  churn: {
    label: "Quarterly user churn",
    unit: "%",
    min: 0,
    max: 5,
    step: 0.1,
    value: 1,
    description: "Assumed quarterly installed-base attrition.",
    source: "quarterly",
  },
  delay: {
    label: "Launch delay",
    unit: "quarters",
    min: 0,
    max: 4,
    step: 1,
    value: 0,
    description:
      "Counterfactual delay from the observed commercial launch; shifts conversion and releases deferred demand.",
    source: "fda",
  },
  deferred: {
    label: "Deferred purchase pool",
    unit: "% of NPS",
    min: 0,
    max: 30,
    step: 1,
    value: 8,
    description:
      "Unobserved carryover pool, released over two quarters after launch. This is temporary demand.",
    source: "q4",
  },
  extraWeek: {
    label: "Historical extra-week bridge",
    unit: "ppt",
    min: 4,
    max: 6,
    step: 0.1,
    value: 5,
    description:
      "Removes 4–6 percentage points × prior organic revenue from the Q1 baseline, not 4–6% of current revenue.",
    source: "Q1 FY27:extraWeekLow",
  },
  fx: {
    label: "Future FX revenue effect",
    unit: "%",
    min: -10,
    max: 10,
    step: 0.5,
    value: 0,
    description:
      "Assumed future currency translation change relative to the current reported USD basis. Zero retains that basis.",
    source: "Q1 FY27:fxAdjustment",
  },
  replacementCost: {
    label: "TSA replacement cost",
    unit: "% retained",
    min: 70,
    max: 100,
    step: 1,
    value: 90,
    description:
      "Assumed replacement cost for disclosed Medtronic services. Does not assume that all TSA spending disappears.",
    source: "Q1 FY27:transitionCosts",
  },
};

export const DEFAULT_INPUT = {
  ...Object.fromEntries(
    Object.entries(PARAMETERS).map(([k, v]) => [k, v.value]),
  ),
  paths: 5000,
  quarters: 4,
  seed: 20260901,
  cost: "base",
  hurdle: 843,
};

export function validateInput(value, { internal = false } = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Simulation input must be an object");
  const unknown = Object.keys(value).filter(
    (k) => !Object.hasOwn(DEFAULT_INPUT, k),
  );
  if (unknown.length)
    throw new Error(`Unknown parameters: ${unknown.join(", ")}`);
  const v = { ...DEFAULT_INPUT, ...value };
  for (const [key, spec] of Object.entries(PARAMETERS)) {
    if (
      typeof v[key] !== "number" ||
      !Number.isFinite(v[key]) ||
      v[key] < spec.min ||
      v[key] > spec.max
    )
      throw new Error(`${key} must be ${spec.min}–${spec.max}`);
  }
  if (!Number.isInteger(v.delay))
    throw new Error("Delay must be a whole quarter");
  if (
    !Number.isInteger(v.paths) ||
    v.paths < (internal ? 50 : 5000) ||
    v.paths > 10000
  )
    throw new Error("Paths must be 5,000–10,000");
  if (
    !Number.isInteger(v.quarters) ||
    v.quarters < (internal ? 1 : 4) ||
    v.quarters > 8
  )
    throw new Error("Horizon must be 4–8 quarters");
  if (!Number.isInteger(v.seed) || v.seed < 0 || v.seed > 4294967295)
    throw new Error("Seed must be an unsigned 32-bit integer");
  if (!["slow", "base", "fast"].includes(v.cost))
    throw new Error("Unknown cost scenario");
  if (!Number.isFinite(v.hurdle) || v.hurdle < 0 || v.hurdle > 10000)
    throw new Error("Quarterly revenue hurdle must be $0–10,000m");
  return v;
}

export function random(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normal(rng) {
  return (
    Math.sqrt(-2 * Math.log(Math.max(rng(), 1e-12))) *
    Math.cos(2 * Math.PI * rng())
  );
}
function gamma(shape, rng) {
  if (shape < 1)
    return gamma(shape + 1, rng) * Math.pow(Math.max(rng(), 1e-12), 1 / shape);
  const d = shape - 1 / 3,
    c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(rng),
      v = (1 + c * x) ** 3;
    if (v <= 0) continue;
    const u = rng();
    if (
      u < 1 - 0.0331 * x ** 4 ||
      Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))
    )
      return d * v;
  }
}
function beta(target, concentration, rng) {
  const a = gamma(target * concentration, rng),
    b = gamma((1 - target) * concentration, rng);
  return a / (a + b);
}
function triangular(mode, rng) {
  const u = rng();
  return u < 0.5
    ? mode * Math.sqrt(2 * u)
    : 2 * mode - mode * Math.sqrt(2 * (1 - u));
}
export function quantiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p) => {
    const pos = (sorted.length - 1) * p,
      i = Math.floor(pos);
    return (
      sorted[i] +
      (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (pos - i)
    );
  };
  return {
    p05: q(0.05),
    p25: q(0.25),
    p50: q(0.5),
    p75: q(0.75),
    p95: q(0.95),
    mean: mean(values),
  };
}
export function percentileGrid(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return Array.from({ length: 99 }, (_, i) => {
    const pos = ((sorted.length - 1) * (i + 1)) / 100,
      lo = Math.floor(pos);
    return (
      sorted[lo] +
      (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo)
    );
  });
}
// Percentile (0–100) of a value within a 1st–99th percentile grid; clamped at the tails.
export function percentileOf(grid, value) {
  if (value <= grid[0]) return value < grid[0] ? 0.5 : 1;
  if (value >= grid.at(-1)) return value > grid.at(-1) ? 99.5 : 99;
  const i = grid.findIndex((g) => g >= value);
  const span = grid[i] - grid[i - 1];
  return i + (span > 0 ? (value - grid[i - 1]) / span : 0);
}
function histogram(values, count = 24) {
  const min = Math.min(...values),
    max = Math.max(...values),
    width = (max - min || 1) / count;
  const bins = Array.from({ length: count }, (_, i) => ({
    from: min + i * width,
    to: min + (i + 1) * width,
    count: 0,
  }));
  for (const v of values)
    bins[Math.min(count - 1, Math.floor((v - min) / width))].count++;
  return bins;
}

export function calibrate(panel, asOf) {
  // Do not mix quarterly observations with annual observations or see future releases.
  const rows = panel
    .filter((p) => p.frequency === "annual" && p.availableAt <= asOf)
    .sort((a, b) => a.end.localeCompare(b.end));
  const rates = rows.slice(1).map((p, i) => p.nps / rows[i].nps - 1);
  const center = rates.length ? mean(rates) : DEFAULT_INPUT.growth / 100;
  const empiricalSd =
    rates.length > 1
      ? Math.sqrt(
          rates.reduce((s, x) => s + (x - center) ** 2, 0) / (rates.length - 1),
        )
      : 0;
  return {
    growthCenter: center * 100,
    growthSd: Math.max(0.08, empiricalSd),
    attachmentConcentration: 180,
    arpuSigma: 0.06,
    observations: rates.length,
    asOf,
    classification: rates.length ? "Derived" : "Assumed",
    status: "provisional",
    note: "Annual NPS variation informs growth only; an assumed 8pp uncertainty floor prevents false precision. Conversion, attachment concentration and ARPU width are assumptions. No posterior-validation claim.",
  };
}

export function makeBaseline(snapshot, input, options = {}) {
  const b = snapshot.baseline;
  const fiscal = /^Q[1-4] FY\d+$/.test(b.period || "");
  // Prefer the disclosed bridge; otherwise the fiscal calendar identifies a 14-week baseline.
  const extraWeek =
    b.extraWeekLow !== undefined
      ? (b.priorOrganicRevenue * input.extraWeek) / 100
      : fiscal && quarterWeeks(b.period) > 13
        ? (b.revenue * input.extraWeek) / (100 + input.extraWeek)
        : 0;
  // Symmetric treatment: a 14-week target quarter adds the same ppt back. Applied to
  // modelled 13-week revenue, it approximates ppt × prior-year organic revenue.
  const extraWeekUplift = Array.from({ length: input.quarters }, (_, i) =>
    fiscal && quarterWeeks(forecastPeriod(b.period, i + 1)) > 13
      ? input.extraWeek / 100
      : 0,
  );
  // Seasonal revenue relative to the baseline quarter's season. Zero when unavailable.
  const seasonality = fiscal
    ? estimateSeasonality(
        snapshot,
        input.extraWeek,
        b.extraWeekLow !== undefined ? extraWeek : undefined,
      )
    : estimateSeasonality({}, input.extraWeek);
  // options.seasonality === false switches the factors off for decompositions.
  const seasonalUplift = Array.from({ length: input.quarters }, (_, i) => {
    if (seasonality.status === "unavailable" || options.seasonality === false)
      return 0;
    const target = forecastPeriod(b.period, i + 1)[1];
    return Math.exp(seasonality.effects[target] - seasonality.effects[b.period[1]]) - 1;
  });
  const volatility =
    options.revenueNoise === false
      ? { status: "disabled", sigma: 0, changes: 0, reason: "Revenue shocks disabled for this calculation." }
      : fiscal
        ? estimateRevenueVolatility(
            snapshot,
            seasonality,
            input.extraWeek,
            b.extraWeekLow !== undefined ? extraWeek : undefined,
          )
        : estimateRevenueVolatility({}, seasonality, input.extraWeek);
  // Forecasts are scored against reported USD sales. A zero future FX shock
  // holds the current currency basis; a YoY organic bridge is not a recurring deduction.
  const normalizedRevenue = b.revenue - extraWeek -
    (options.baselineBasis === "legacy-organic" ? (b.fxAdjustment || 0) : 0);
  const ratio = normalizedRevenue / b.revenue;
  const costsObserved =
    Number.isFinite(b.adjustedGrossProfit) && Number.isFinite(b.adjustedEbitda);
  const newShare = 1 - input.renewalShare / 100;
  const installed =
    b.bridgeQuarters === 0
      ? b.installedBase
      : b.installedBase * (1 - input.churn / 100) + b.nps * newShare;
  const launch = snapshot.events?.find(
    (e) => e.type === "commercial availability",
  );
  const clearance = snapshot.events?.find((e) => e.type === "clearance");
  const availableDate = launch
    ? [launch.date, clearance?.date || launch.date].sort().at(-1)
    : b.end;
  const launchQuarter = Math.max(
    0,
    Math.ceil(
      (Date.parse(availableDate) - Date.parse(b.end)) / (91.3125 * 86400000),
    ),
  );
  return {
    ...b,
    installed,
    normalizedRevenue,
    extraWeek,
    extraWeekUplift,
    seasonality,
    seasonalUplift,
    volatility,
    ratio,
    basePump: b.pumpRevenue * ratio,
    baseCgm: b.cgmRevenue * ratio,
    baseConsumables: b.consumablesRevenue * ratio,
    baseOther:
      (b.otherRevenue +
        b.revenue -
        b.pumpRevenue -
        b.cgmRevenue -
        b.consumablesRevenue -
        b.otherRevenue) *
      ratio,
    costsObserved,
    grossMargin: costsObserved ? b.adjustedGrossProfit / b.revenue : null,
    // Effective adjusted operating cost is a derived reconciliation, not GAAP OpEx.
    effectiveCost: costsObserved
      ? (b.adjustedGrossProfit - b.adjustedEbitda) * ratio
      : null,
    transitionCosts: b.transitionCosts ?? 0,
    launchQuarter,
    eventState: {
      clearance: clearance?.date || null,
      commercialAvailability: launch?.date || null,
      coverage:
        snapshot.events?.find((e) => e.type === "coverage")?.date || null,
      sensorCompatibility:
        snapshot.events?.find((e) => e.type === "sensor compatibility")?.date ||
        null,
    },
  };
}

export function path(sample, input, baseline, mask = 7) {
  const adoption = Boolean(mask & 1),
    monetization = Boolean(mask & 2),
    timing = Boolean(mask & 4);
  const newShare = 1 - input.renewalShare / 100;
  let base = baseline.installed;
  // Keep renewal and new-patient backlogs separate: deferred new users must not be lost
  // or accidentally treated as renewals when their purchases are released.
  let newBacklog = timing
    ? ((baseline.nps * input.deferred) / 100) * newShare
    : 0;
  let renewalBacklog = timing
    ? ((baseline.nps * input.deferred) / 100) * (1 - newShare)
    : 0;
  const rows = [];
  for (let q = 1; q <= input.quarters; q++) {
    const launchQuarter = timing ? baseline.launchQuarter + input.delay : 0;
    const opened = q > launchQuarter;
    const ramp = opened ? Math.min(1, (q - launchQuarter) / 2) : 0;
    const ordinaryNew =
      baseline.nps * newShare * Math.pow(1 + sample.growth, q / 4);
    const conversions = baseline.nps * sample.conversion * ramp;
    const plannedNew = adoption
      ? ordinaryNew + conversions
      : (baseline.installed * input.churn) / 100;
    const plannedRenewals = adoption
      ? baseline.nps * (1 - newShare) * (base / baseline.installed)
      : baseline.nps - plannedNew;
    const deferRate = timing && !opened ? 0.2 : 0;
    newBacklog += plannedNew * deferRate;
    renewalBacklog += plannedRenewals * deferRate;
    const releaseRate =
      timing && opened ? (q === launchQuarter + 1 ? 0.65 : 1) : 0;
    const releasedNew = newBacklog * releaseRate,
      releasedRenewals = renewalBacklog * releaseRate;
    newBacklog -= releasedNew;
    renewalBacklog -= releasedRenewals;
    const newUsers = plannedNew * (1 - deferRate) + releasedNew;
    const renewalNps = plannedRenewals * (1 - deferRate) + releasedRenewals;
    const totalNps = newUsers + renewalNps;
    base = base * (1 - input.churn / 100) + newUsers;
    const attachment = monetization
      ? clamp(
          baseline.attachment +
            ((sample.attachment - baseline.attachment) * q) / input.quarters,
          0,
          1,
        )
      : baseline.attachment;
    const arpu = monetization ? Math.pow(sample.arpuFactor, q / 4) : 1;
    // Calendar length scales revenue and operating cost; seasonality scales revenue
    // only, so margins carry the seasonal swing. Placements are not re-timed.
    const calendar = 1 + (timing ? baseline.extraWeekUplift?.[q - 1] || 0 : 0);
    const season = 1 + (timing ? baseline.seasonalUplift?.[q - 1] || 0 : 0);
    // Unexplained revenue shock (cumulative); operating cost does not absorb it.
    const sales = calendar * season * (sample.revenueShock?.[q - 1] ?? 1);
    const pump = ((baseline.basePump * totalNps) / baseline.nps) * sales;
    const cgm =
      baseline.baseCgm *
      (base / baseline.installed) *
      (attachment / baseline.attachment) *
      arpu *
      sales;
    const consumables =
      baseline.baseConsumables * (base / baseline.installed) * sales;
    const other = baseline.baseOther * sales;
    const fxRevenue =
      (pump + cgm + consumables + other) * (timing ? input.fx / 100 : 0);
    const revenue = pump + cgm + consumables + other + fxRevenue;
    const progress = Math.min(
      1,
      q / { slow: 12, base: 8, fast: 4 }[input.cost],
    );
    const costSavings =
      baseline.transitionCosts * (1 - input.replacementCost / 100) * progress;
    const ebitda = baseline.costsObserved
      ? revenue * baseline.grossMargin -
        baseline.effectiveCost * calendar +
        costSavings
      : null;
    rows.push({
      quarter: q,
      revenue,
      ebitda,
      margin: ebitda === null ? null : (ebitda / revenue) * 100,
      base,
      attached: base * attachment,
      attachment,
      nps: totalNps,
      renewals: renewalNps,
      newUsers,
      newBacklog,
      renewalBacklog,
      pump,
      cgm,
      consumables,
      other,
      fxRevenue,
      costSavings,
    });
  }
  return rows;
}

export function simulate(snapshot, rawInput, options = {}) {
  if (options.shockScenario && !SHOCK_SCENARIOS.some((s) => s.id === options.shockScenario))
    throw new Error("Unknown revenue-shock diagnostic");
  const input = validateInput(rawInput, options),
    baseline = makeBaseline(snapshot, input, options);
  const priors = calibrate(snapshot.panel, snapshot.retrievedAt.slice(0, 10));
  const paths = [],
    contributions = [0, 0, 0];
  let shockEffect = 0;
  const volatility = baseline.volatility;
  const ratioGrid =
    volatility.status === "estimated" ? volatility.ratioGrid : null;
  for (let i = 0; i < input.paths; i++) {
    // Independent parameter streams preserve other draws when one assumption changes.
    const stream = (salt) =>
      random((input.seed ^ Math.imul(i + 1, 0x9e3779b9) ^ salt) >>> 0);
    const growthRng = stream(0x243f6a88);
    let growth;
    do {
      growth = input.growth / 100 + normal(growthRng) * priors.growthSd;
    } while (growth < -0.5 || growth > 0.7);
    const sample = {
      growth,
      conversion: triangular(input.conversion / 100, stream(0x85a308d3)),
      attachment: beta(
        input.attachment / 100,
        priors.attachmentConcentration,
        stream(0x13198a2e),
      ),
      arpuFactor: Math.exp(
        Math.log(1 + input.arpu / 100) -
          0.5 * priors.arpuSigma ** 2 +
          priors.arpuSigma * normal(stream(0x03707344)),
      ),
    };
    // Random walk in log revenue with a zero-median shock that persists. Each path draws
    // its shock s.d. as s / R from the estimator's calibrated pivot distribution, so the
    // uncertainty in the volatility estimate itself is carried into the ranges.
    let revenueShock = null;
    if (ratioGrid) {
      const shockRng = stream(0x7c4a1d39);
      const pathSigma =
        volatility.sampleSigma /
        ratioGrid[Math.floor(shockRng() * ratioGrid.length)];
      revenueShock = revenueShocks({
        sigma: pathSigma, quarters: input.quarters, rng: shockRng,
        regimeRng: stream(0x6a09e667), scenario: options.shockScenario || "independent",
      });
    }
    const main = path({ ...sample, revenueShock }, input, baseline);
    paths.push(main);
    // Shapley drivers are allocated on shock-free paths; the shock is reported separately.
    const clean = revenueShock ? path(sample, input, baseline) : main;
    shockEffect += (main.at(-1).revenue - clean.at(-1).revenue) / input.paths;
    const outcomes = Array.from({ length: 8 }, (_, mask) =>
      mask === 7
        ? clean.at(-1).revenue
        : path(sample, input, baseline, mask).at(-1).revenue,
    );
    // Exact Shapley allocation across adoption, monetization, and timing; interactions shared fairly.
    for (let driver = 0; driver < 3; driver++)
      for (let mask = 0; mask < 8; mask++) {
        if (mask & (1 << driver)) continue;
        const size = (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
        const weight = size === 1 ? 1 / 6 : 1 / 3;
        contributions[driver] +=
          (weight * (outcomes[mask | (1 << driver)] - outcomes[mask])) /
          input.paths;
      }
  }
  const marginQuantiles = (values) =>
    baseline.costsObserved ? quantiles(values) : null;
  // Quantiles plus a 1st–99th percentile grid, so an outside benchmark can be located.
  const distribution = (values) => ({
    ...quantiles(values),
    grid: percentileGrid(values),
  });
  const quarterly = Array.from({ length: input.quarters }, (_, q) => ({
    quarter: q + 1,
    revenue: distribution(paths.map((p) => p[q].revenue)),
    margin: marginQuantiles(paths.map((p) => p[q].margin)),
    base: quantiles(paths.map((p) => p[q].base)),
    attachment: quantiles(paths.map((p) => p[q].attachment)),
  }));
  const terminal = paths.map((p) => p.at(-1)),
    revenues = terminal.map((p) => p.revenue),
    margins = terminal.map((p) => p.margin);
  contributions[2] += baseline.normalizedRevenue - baseline.revenue;
  const totalChange = mean(revenues) - baseline.revenue;
  const attribution = [
    {
      id: "adoption",
      label: "Durable adoption",
      value: contributions[0],
      equation:
        "New-to-company NPS + competitive conversion − churn; renewals do not expand the user base.",
      sources: ["Q1 FY27:nps", "Q4 FY26:installedBase"],
      classification: "Derived",
    },
    {
      id: "monetization",
      label: "CGM monetization",
      value: contributions[1],
      equation: "Pump users × CGM attachment × revenue per attached user.",
      sources: ["Q1 FY27:attachment", "Q1 FY27:cgmRevenue"],
      classification: "Derived",
    },
    {
      id: "timing",
      label: "Timing & FX",
      value: contributions[2],
      equation:
        "Deferred demand release + future FX − historical extra-week bridge + extra week in any 53-week target quarter + estimated fiscal-quarter seasonality. Reported currency basis retained. Includes shared interactions.",
      sources: ["Q1 FY27:extraWeekLow", "Q1 FY27:fxAdjustment", "q4"],
      classification: "Derived",
    },
    {
      id: "shock",
      label: "Unexplained revenue variation",
      value: shockEffect,
      equation:
        "Mean effect of the quarterly revenue shocks estimated from historical volatility; zero median by construction.",
      sources: [],
      classification: "Derived",
    },
    {
      id: "residual",
      label: "Model reconciliation",
      value: totalChange - contributions.reduce((a, b) => a + b, 0) - shockEffect,
      equation:
        "Numerical reconciliation only. A zero value does not mean historical growth is fully explained.",
      sources: [],
      classification: "Derived",
    },
  ];
  return {
    modelVersion: MODEL_VERSION,
    dataVersion: snapshot.version,
    input,
    // The calibration grid is an input to the draws, not a result worth storing per run.
    baseline: {
      ...baseline,
      volatility: Object.fromEntries(
        Object.entries(baseline.volatility).filter(([k]) => k !== "ratioGrid"),
      ),
    },
    priors,
    quarterly,
    revenue: quantiles(revenues),
    margin: marginQuantiles(margins),
    cumulativeRevenue: quantiles(
      paths.map((p) => p.reduce((s, q) => s + q.revenue, 0)),
    ),
    // Simulated totals over caller-defined periods (e.g. a fiscal year that mixes
    // reported quarters, given as a fixed offset, with forecast quarters).
    periodSums: (options.periodSums || []).map((spec) => ({
      ...spec,
      revenue: distribution(
        paths.map(
          (p) => spec.offset + spec.quarters.reduce((s, q) => s + p[q - 1].revenue, 0),
        ),
      ),
    })),
    downside: revenues.filter((v) => v < input.hurdle).length / input.paths,
    histogram: histogram(revenues),
    marginHistogram: baseline.costsObserved ? histogram(margins) : null,
    attribution,
    meanCostSavings: mean(terminal.map((p) => p.costSavings)),
    totalChange,
    previewPaths: paths.slice(0, 12).map((p) => p.map((q) => q.revenue)),
    explanation: attribution
      .filter((d) => d.id !== "residual")
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .map((d) => ({
        ...d,
        text: `${d.label} contributes ${d.value >= 0 ? "+" : ""}$${d.value.toFixed(1)}m to mean terminal quarterly revenue versus reported ${baseline.period}.`,
      })),
    warnings: [
      "Assumption-driven research simulation; priors remain provisional.",
      "Attribution explains this model, not a verified historical causal decomposition.",
      "A common gross margin and constant effective operating cost are assumptions. Product mix margins are not calibrated.",
      baseline.seasonality.status === "unavailable"
        ? `Seasonality not applied: ${baseline.seasonality.reason}`
        : "Seasonal factors are provisional, shrunk estimates from a short history; their estimation error is not in the fan.",
      baseline.volatility.status === "estimated"
        ? "Ranges include a persistent quarterly revenue shock whose size is drawn per path from the calibrated distribution of the historical volatility estimate. Coverage is nominal only under independent Gaussian shocks; out-of-sample coverage is unverified."
        : `Ranges show parameter uncertainty only. ${baseline.volatility.reason}`,
    ],
  };
}
