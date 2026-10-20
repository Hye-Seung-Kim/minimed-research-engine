import { DEFAULT_INPUT, PARAMETERS, calibrate, makeBaseline } from "./model.js";
export const FORECAST_POLICY_VERSION = "reference-1.2";
// Fixed before inspecting any holdout; matches the damped year-over-year benchmark.
export const TREND_DAMPING = 0.5;
const logit = (p) => Math.log(p / (1 - p));
const bound = (key, x) =>
  Math.max(PARAMETERS[key].min, Math.min(PARAMETERS[key].max, x));
// Product trends from reviewed annual disclosures public at the cutoff. Annual and
// quarterly observations are never mixed. In the model, CGM / consumables revenue
// = attachment × CGM revenue per attached user (relative), so that ratio is the
// identified quantity; attachment takes its own logit trend and per-user revenue
// takes the remainder. Consumables price per user is not identified (no user history).
export function productTrends(snapshot, quarters) {
  const asOf = snapshot.retrievedAt.slice(0, 10);
  const rows = snapshot.panel
    .filter(
      (p) =>
        p.frequency === "annual" &&
        p.availableAt <= asOf &&
        p.attachment > 0 &&
        p.attachment < 1 &&
        p.cgmRevenue > 0 &&
        p.consumablesRevenue > 0,
    )
    .sort((a, b) => a.end.localeCompare(b.end));
  const current = snapshot.baseline.attachment;
  if (rows.length < 2)
    return {
      status: "unavailable",
      observations: Math.max(rows.length - 1, 0),
      attachmentTarget: current,
      arpuGrowth: 0,
      reason: `${rows.length} reviewed annual product disclosure(s) were public at this cutoff; at least two are required. Attachment held flat and per-user revenue growth set to zero.`,
    };
  const changes = rows.slice(1).map((r, i) => ({
    logitAttachment: logit(r.attachment) - logit(rows[i].attachment),
    logRatio:
      Math.log(r.cgmRevenue / r.consumablesRevenue) -
      Math.log(rows[i].cgmRevenue / rows[i].consumablesRevenue),
  }));
  const avg = (key) => changes.reduce((s, c) => s + c[key], 0) / changes.length;
  const years = quarters / 4;
  const target =
    1 /
    (1 +
      Math.exp(
        -(logit(current) + TREND_DAMPING * avg("logitAttachment") * years),
      ));
  const attachmentTarget = bound("attachment", target * 100) / 100;
  const ratioGrowth = Math.exp(TREND_DAMPING * avg("logRatio")) - 1;
  const attachmentGrowth = (attachmentTarget / current) ** (1 / years) - 1;
  const arpuGrowth = bound(
    "arpu",
    ((1 + ratioGrowth) / (1 + attachmentGrowth) - 1) * 100,
  ) / 100;
  return {
    status: "derived",
    observations: changes.length,
    attachmentTarget,
    arpuGrowth,
    ratioGrowth,
    attachmentGrowth,
    historical: {
      attachmentPpPerYear:
        ((rows.at(-1).attachment - rows[0].attachment) / changes.length) * 100,
      cgmToConsumablesGrowth: Math.exp(avg("logRatio")) - 1,
    },
    reason: `${changes.length} annual changes, damped ${TREND_DAMPING * 100}%. Attachment follows its logit trend (saturating). CGM revenue per attached user is set so CGM relative to consumables follows its own damped trend (${(ratioGrowth * 100).toFixed(1)}% / year).`,
  };
}
export function forecastPolicy(snapshot) {
  const priors = calibrate(snapshot.panel, snapshot.retrievedAt.slice(0, 10));
  const trends = productTrends(snapshot, 8);
  const input = {
    ...DEFAULT_INPUT,
    growth: Math.max(-25, Math.min(40, priors.growthCenter)),
    attachment: trends.attachmentTarget * 100,
    conversion: 0,
    arpu: trends.arpuGrowth * 100,
    deferred: 0,
    replacementCost: 100,
    fx: 0,
    quarters: 8,
    hurdle: snapshot.baseline.revenue,
  };
  const seasonality = makeBaseline(snapshot, input).seasonality;
  const pct = (x) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}%`;
  return {
    version: FORECAST_POLICY_VERSION,
    input,
    assumptions: [
      {
        label: "New-patient growth proxy",
        value: `${input.growth.toFixed(2)}% / year`,
        classification: priors.classification,
        reason: priors.observations
          ? `Mean of ${priors.observations} annual total-NPS changes, used as a provisional proxy; the new/renewal split is unobserved.`
          : "No annual NPS changes were available at this cutoff. The 5% fallback is an assumption, not an observed growth estimate.",
      },
      {
        label: "CGM attachment",
        value: `${(snapshot.baseline.attachment * 100).toFixed(1)}% → ${input.attachment.toFixed(1)}% by ${input.quarters} quarters`,
        classification: trends.status === "derived" ? "Derived" : "Assumed",
        reason: trends.reason,
      },
      {
        label: "CGM revenue / attached user",
        value: `${input.arpu.toFixed(2)}% / year`,
        classification: trends.status === "derived" ? "Derived" : "Assumed",
        reason:
          trends.status === "derived"
            ? "Residual of the damped CGM-to-consumables trend after attachment; historically per-user CGM revenue fell relative to consumables."
            : trends.reason,
      },
      {
        label: "Conversion / consumables price / FX",
        value: "0% incremental uplift",
        classification: "Assumed",
        reason:
          "No estimated competitive share gains or exchange-rate changes. Consumables revenue per pump user is held flat: it is not identified without installed-base history.",
      },
      {
        label: "Renewals / churn",
        value: `${input.renewalShare}% / ${input.churn}% per quarter`,
        classification: "Assumed",
        reason:
          "Unverified structural assumptions retained explicitly; renewals do not create users.",
      },
      {
        label: "Cost replacement",
        value: "100% retained",
        classification: "Assumed",
        reason: "No unverified future TSA savings credited.",
      },
      {
        label: "Fiscal-quarter seasonality",
        value:
          seasonality.status === "unavailable"
            ? "Not applied"
            : [1, 2, 3, 4]
                .map((q) => `Q${q} ${pct(seasonality.effects[q])}`)
                .join(" · "),
        classification:
          seasonality.status === "unavailable" ? "Assumed" : "Derived",
        reason: seasonality.reason,
      },
      {
        label: "Deferred purchases",
        value: "0 incremental pool",
        classification: "Assumed",
        reason: "No unobserved carryover demand is added.",
      },
    ],
  };
}
export { forecastPeriod } from "./history.js";
