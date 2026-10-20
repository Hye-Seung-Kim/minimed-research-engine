// Describes evaluation, not the forecast model. Changes must not reissue frozen forecasts.
export const INTERVAL_EVALUATION = Object.freeze({
  version: "interval-evaluation-1",
  historical: "Historical 90% range inclusion counts all cases with finite bounds, including parameter-only ranges, whether they hit or miss. It is an exploratory diagnostic, not validation of the current revenue-shock calibration.",
  prospective: "Issued forecast performance uses first-release actuals published after issuance, grouped by model, policy and horizon. Revisions share one actual quarter; no eligible actuals means not measured, not 0%.",
  gate: "The interval-case gate counts historical modeled ranges. Passing it alone does not establish calibration or prospective accuracy.",
});
