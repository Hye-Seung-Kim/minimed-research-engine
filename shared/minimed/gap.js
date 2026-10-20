import { MODEL_VERSION, PARAMETERS, makeBaseline, path } from "./model.js";
// Explain a model-versus-benchmark gap with the reference policy's own assumptions.
// Contributions are exact Shapley values on the deterministic central path (no
// parameter or revenue-shock draws); the Monte Carlo median differs by a reported
// reconciliation term, so every line adds up to the comparison shown.
export const GAP_GROUPS = [
  {
    id: "installedBase",
    label: "Installed-base growth",
    detail: "New placements less churn under the assumed renewal share and churn rate.",
  },
  {
    id: "growth",
    label: "New-patient growth",
    detail: "Annual NPS trend used as the new-patient growth proxy.",
  },
  {
    id: "attachment",
    label: "CGM attachment trend",
    detail: "Damped logit trend in reported annual attachment.",
  },
  {
    id: "arpu",
    label: "CGM revenue per attached user",
    detail: "Residual of the damped CGM-to-consumables trend.",
  },
  {
    id: "seasonality",
    label: "Fiscal-quarter seasonality",
    detail: "Shrunk seasonal factors relative to the baseline quarter.",
  },
];
const LEVERS = [
  { id: "attachment", unit: "%", label: "End-of-horizon CGM attachment" },
  { id: "arpu", unit: "% / year", label: "CGM revenue per attached user growth" },
  { id: "growth", unit: "% / year", label: "New-patient placement growth" },
];
const factorial = (n) => (n <= 1 ? 1 : n * factorial(n - 1));

export function explainGap(snapshot, forecast, spec, benchmarkValue, modelMedian) {
  const unavailable = (reason) => ({ status: "unavailable", reason });
  if (forecast?.modelVersion !== MODEL_VERSION)
    return unavailable(`The forecast uses model ${forecast?.modelVersion}; the decomposition needs the running model ${MODEL_VERSION}.`);
  if (forecast.dataVersion !== snapshot.version)
    return unavailable("The forecast was built from a different data snapshot. Refresh the forecast before decomposing the gap.");
  const policy = forecast.policy?.input;
  if (!policy) return unavailable("The forecast has no recorded policy inputs.");
  const current = snapshot.baseline.attachment * 100;
  const baselines = {
    on: makeBaseline(snapshot, policy, { revenueNoise: false }),
    off: makeBaseline(snapshot, policy, { revenueNoise: false, seasonality: false }),
  };
  const total = (flags, override = {}) => {
    const input = {
      ...policy,
      growth: flags.growth ? policy.growth : 0,
      attachment: flags.attachment ? policy.attachment : current,
      arpu: flags.arpu ? policy.arpu : 0,
      ...override,
    };
    const rows = path(
      {
        growth: input.growth / 100,
        conversion: input.conversion / 100,
        attachment: input.attachment / 100,
        arpuFactor: 1 + input.arpu / 100,
      },
      input,
      flags.seasonality ? baselines.on : baselines.off,
      flags.installedBase ? 7 : 6,
    );
    return spec.offset + spec.quarters.reduce((s, q) => s + rows[q - 1].revenue, 0);
  };
  const ids = GAP_GROUPS.map((g) => g.id),
    n = ids.length;
  const value = new Map();
  const v = (mask) => {
    if (!value.has(mask))
      value.set(mask, total(Object.fromEntries(ids.map((id, i) => [id, Boolean(mask & (1 << i))]))));
    return value.get(mask);
  };
  const all = (1 << n) - 1;
  const contributions = GAP_GROUPS.map((group, g) => {
    let sum = 0;
    for (let mask = 0; mask <= all; mask++) {
      if (mask & (1 << g)) continue;
      let size = 0;
      for (let i = 0; i < n; i++) size += (mask >> i) & 1;
      const weight = (factorial(size) * factorial(n - size - 1)) / factorial(n);
      sum += weight * (v(mask | (1 << g)) - v(mask));
    }
    return { ...group, value: sum, policyValue: policy[group.id] ?? null };
  });
  const anchor = v(0),
    central = v(all);
  // Single-lever values that would close the gap on their own, holding the others.
  const targetCentral = benchmarkValue - (modelMedian - central);
  const allOn = Object.fromEntries(ids.map((id) => [id, true]));
  const levers = LEVERS.map((lever) => {
    const { min, max } = PARAMETERS[lever.id];
    const at = (x) => total(allOn, { [lever.id]: x });
    const lo = at(min),
      hi = at(max);
    const base = { ...lever, policyValue: policy[lever.id], range: [min, max] };
    if (targetCentral < lo || targetCentral > hi)
      return { ...base, required: null, reachable: false };
    let a = min,
      b = max;
    for (let i = 0; i < 60; i++) {
      const mid = (a + b) / 2;
      if (at(mid) < targetCentral) a = mid;
      else b = mid;
    }
    return { ...base, required: (a + b) / 2, reachable: true };
  });
  const forecastPart = central - spec.offset;
  return {
    status: "explained",
    anchor,
    anchorNote: `${spec.offset ? "Reported quarters plus " : ""}${spec.quarters.length} forecast quarter${spec.quarters.length > 1 ? "s" : ""} at the 13-week ${snapshot.baseline.period} run-rate (extra week removed), with no growth, trend or seasonality.`,
    contributions,
    central,
    monteCarlo: modelMedian - central,
    modelMedian,
    benchmark: benchmarkValue,
    gap: modelMedian - benchmarkValue,
    levers,
    uniformUplift: forecastPart > 0 ? (targetCentral - central) / forecastPart : null,
    note: "Contributions explain the model's own number, not the company's. Each lever is solved alone with the others at policy values; together they are alternatives, not a combined requirement. Lever values are approximate: they are solved on the deterministic central path with the simulation adjustment held fixed, not by re-running the full simulation. Consumables price per user is not a model lever.",
  };
}
