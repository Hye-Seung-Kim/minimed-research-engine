import { quarterlyHistory, quarterDistance } from "./history.js";
import { companyAdapter } from "./companies.js";
import { percentileOf } from "./model.js";
import { explainGap } from "./gap.js";
import { forecastSignatureData } from "./forecast.js";

export const COMPARISON_BASES = {
  "reported-usd-m": "Reported revenue · USD million",
  "organic-growth-percent": "Organic revenue growth · %",
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export function validDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function text(value, name, max, optional = false) {
  if (optional && (value === undefined || value === null)) return "";
  if (typeof value !== "string" || (!optional && !value.trim()) || value.trim().length > max)
    throw fail(`${name} must contain ${optional ? "at most" : "1–"}${max} characters`);
  return value.trim();
}
export function validateComparison(input, { today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw fail("A benchmark object is required");
  const companyId = input.companyId || "minimed";
  try { companyAdapter(companyId); } catch { throw fail("Unknown company"); }
  if (!["guidance", "consensus"].includes(input.kind)) throw fail("Choose company guidance or analyst consensus");
  if (input.metric !== "revenue") throw fail("Only revenue benchmarks are supported");
  if (!Object.hasOwn(COMPARISON_BASES, input.basis)) throw fail("Unsupported measurement basis");
  const targetPeriod = text(input.targetPeriod, "Target period", 9).toUpperCase().replace(/\s+/g, " ");
  if (!/^(Q[1-4] )?FY\d{2}$/.test(targetPeriod)) throw fail("Use a fiscal period such as Q2 FY27 or FY27");
  if (!validDate(input.publishedAt) || input.publishedAt > today) throw fail("Publication date must be a valid date no later than today");
  const low = input.low, high = input.high;
  if (![low, high].every((v) => typeof v === "number" && Number.isFinite(v)) || low > high)
    throw fail("Benchmark values must be finite numbers with low no greater than high");
  if (input.basis === "reported-usd-m" && (low <= 0 || high > 1e9)) throw fail("Reported revenue must be positive USD millions");
  if (input.basis === "organic-growth-percent" && (low < -100 || high > 1000)) throw fail("Organic growth must be between -100% and 1000%");
  const rawUrl = text(input.url, "Source URL", 2000);
  let url;
  try { url = new URL(rawUrl); } catch { throw fail("A valid HTTP(S) source URL is required"); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw fail("A public HTTP(S) source URL without credentials is required");
  return {
    companyId, kind: input.kind, metric: "revenue", basis: input.basis,
    publisher: text(input.publisher, "Publisher", 200), publishedAt: input.publishedAt,
    targetPeriod, low, high, approximate: input.approximate === true,
    url: url.href, excerpt: text(input.excerpt, "Source excerpt", 2000),
    note: text(input.note, "Note", 2000, true),
  };
}

export function compareBenchmark(row, snapshot, forecast, { today = new Date().toISOString().slice(0, 10), forecastSnapshot = snapshot } = {}) {
  const result = { benchmarkId: row.id, status: "blocked", reasons: [], modelValue: null, delta: null, deltaPercent: null, components: [] };
  const block = (code, message) => ({ ...result, reasons: [{ code, message }] });
  try { validateComparison(row, { today }); } catch (error) { return block("invalid-benchmark", error.message); }
  if (row.status === "archived") return block("archived", "This benchmark has been archived.");
  if (row.companyId !== "minimed") return block("company-mismatch", "The current forecast covers MiniMed; peer company totals are not comparable.");
  if (!snapshot || !forecast?.quarterly?.length) return block("forecast-unavailable", "A reference forecast is required.");
  const snapshotDate = snapshot.retrievedAt?.slice(0, 10);
  const forecastDate = forecast.createdAt?.slice(0, 10);
  if (!validDate(snapshotDate) || !validDate(forecastDate)) return block("missing-vintage", "The forecast and snapshot need recorded dates.");
  if (snapshotDate < row.publishedAt || forecastDate < row.publishedAt)
    return block("predates-benchmark", `This forecast or its data predates the benchmark. Use a forecast and data snapshot dated on or after ${row.publishedAt}.`);
  if (forecastDate > today || snapshotDate > today) return block("future-vintage", "Forecast or snapshot date is in the future.");
  if (row.basis !== "reported-usd-m") return block("basis-mismatch", "The model projects reported revenue in USD. Organic growth needs a complete currency and adjustment bridge before comparison.");
  const periods = row.targetPeriod.startsWith("Q") ? [row.targetPeriod] : [1, 2, 3, 4].map((q) => `Q${q} ${row.targetPeriod}`);
  const history = quarterlyHistory(snapshot, snapshotDate);
  const components = periods.map((period) => {
    const actual = history.find((entry) => entry.period === period);
    if (actual) return { period, type: "actual", value: actual.revenue, publishedAt: actual.availableAt, url: actual.url || null };
    const projected = forecast.quarterly.find((entry) => entry.period === period);
    if (Number.isFinite(projected?.revenue?.p50)) return { period, type: "forecast", value: projected.revenue.p50, forecastId: forecast.id || null };
    return { period, type: "missing", value: null };
  });
  result.components = components;
  if (components.some((p) => p.type === "missing")) return block("incomplete-period", `Missing ${components.filter((p) => p.type === "missing").map((p) => p.period).join(", ")}; a partial period cannot be compared.`);
  if (!components.some((p) => p.type === "forecast")) return block("period-completed", "All target quarters are reported; this is no longer a forecast comparison.");
  const midpoint = (row.low + row.high) / 2;
  // Prefer the simulated distribution of the whole period: its median and range come
  // from the same paths. Older forecasts without it fall back to summed medians.
  const quarterIndex = (period) => forecast.quarterly.find((q) => q.period === period)?.quarter;
  const saved = periods.length === 1 ? null : forecast.periodSums?.find((p) => p.period === row.targetPeriod);
  const distribution = periods.length === 1
    ? forecast.quarterly.find((q) => q.period === periods[0])?.revenue
    : saved?.revenue;
  // The saved annual distribution is usable only if it fixed exactly the reported
  // quarters shown here; otherwise its headline and the component table would disagree.
  const shownActuals = components.filter((p) => p.type === "actual");
  const sameSplit = periods.length === 1 || (
    saved &&
    Math.abs(saved.offset - shownActuals.reduce((s, p) => s + p.value, 0)) < 1e-9 &&
    JSON.stringify(saved.reported || []) === JSON.stringify(shownActuals.map((p) => ({ period: p.period, value: p.value }))) &&
    JSON.stringify(saved.quarters) === JSON.stringify(components.filter((p) => p.type === "forecast").map((p) => quarterIndex(p.period)))
  );
  const joint = Boolean(sameSplit) && Array.isArray(distribution?.grid) && Number.isFinite(distribution.p50);
  const staleDistribution = Boolean(saved) && !sameSplit;
  const laterActuals = shownActuals.filter((p) => quarterDistance(snapshot.baseline.period, p.period) > 0).map((p) => p.period);
  const modelValue = joint ? distribution.p50 : components.reduce((sum, p) => sum + p.value, 0);
  const forecastQuarters = components.filter((p) => p.type === "forecast").map((p) => quarterIndex(p.period));
  const spec = {
    quarters: forecastQuarters,
    offset: components.filter((p) => p.type === "actual").reduce((s, p) => s + p.value, 0),
  };
  let percentile = null, judgment = null;
  if (joint) {
    percentile = percentileOf(distribution.grid, midpoint);
    judgment = percentile >= 5 && percentile <= 95 ? "inside-range" : "outside-range";
  }
  // Keep the current actuals in reconciliation, but explain only a compatible
  // frozen forecast. A reviews/HTML refresh does not change financial inputs.
  let explanation;
  if (staleDistribution)
    explanation = { status: "unavailable", reason: "Reported-quarter composition changed. Recalculate the forecast before decomposing this annual total." };
  else if (!forecastSnapshot || forecastSnapshot.version !== forecast.dataVersion)
    explanation = { status: "unavailable", reason: "The forecast's original data snapshot is unavailable. Restore it before decomposing the gap." };
  else if (JSON.stringify(forecastSignatureData(forecastSnapshot)) !== JSON.stringify(forecastSignatureData(snapshot)))
    explanation = { status: "unavailable", reason: "Financial inputs changed since this forecast. Recalculate the forecast before decomposing the gap." };
  else
    explanation = { ...explainGap(forecastSnapshot, forecast, spec, midpoint, modelValue), dataVersion: forecastSnapshot.version };
  return {
    ...result, status: "comparable", reasons: [], modelValue,
    benchmarkMidpoint: midpoint, delta: modelValue - midpoint,
    deltaPercent: midpoint ? (modelValue / midpoint - 1) * 100 : null,
    position: modelValue < row.low ? "below" : modelValue > row.high ? "above" : "within",
    components,
    interval: joint ? { p05: distribution.p05, p25: distribution.p25, p75: distribution.p75, p95: distribution.p95 } : null,
    benchmarkPercentile: percentile,
    judgment,
    distributionStatus: joint ? "joint" : staleDistribution ? "stale" : "unavailable",
    distributionNote: staleDistribution
      ? "The saved annual distribution predates newer reported quarters, so its median and range are not shown. Refresh the forecast; until then the model value is reported actuals plus quarterly medians."
      : joint && laterActuals.length
        ? `${laterActuals.join(", ")} ${laterActuals.length > 1 ? "are" : "is"} fixed at reported revenue. The remaining quarters are still simulated from the reviewed ${snapshot.baseline.period} operating baseline and are not conditioned on ${laterActuals.length > 1 ? "these results" : "this result"}.`
        : null,
    judgmentNote: judgment === "inside-range"
      ? "The benchmark lies inside the model's 90% range. At this precision the difference is not evidence that either view is wrong; it is a statement about this simulation, not a probability that the benchmark is correct."
      : judgment === "outside-range"
        ? "The benchmark lies outside the model's 90% range. Review the assumptions driving the gap before relying on either view."
        : null,
    explanation,
    aggregation: joint
      ? periods.length === 1 ? "Median of simulated quarterly revenue" : "Median of simulated annual totals (reported quarters + simulated quarters on the same paths)"
      : periods.length === 1 ? "Quarterly forecast median" : "Reported actuals + sum of quarterly forecast medians",
    caveat: joint
      ? "Ranges include parameter uncertainty and historical revenue volatility; out-of-sample coverage is unverified. Quarterly medians below do not sum to the annual median."
      : periods.length === 1 ? "An assumption-driven model comparison; no claim of predictive accuracy." : "This sum is not the median of an annual probability distribution; no annual interval is inferred.",
    forecastId: forecast.id || null, forecastCreatedAt: forecast.createdAt,
    modelVersion: forecast.modelVersion, forecastDataVersion: forecast.dataVersion,
    actualDataVersion: snapshot.version,
  };
}
