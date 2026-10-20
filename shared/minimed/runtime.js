import { INTERVAL_EVALUATION } from "./interval-policy.js";
// Keep a browser, API and saved forecast from silently presenting different policies.
export function runtimeMismatch(expected, health, forecast) {
  if (!health?.modelVersion) return null;
  if (health.modelVersion !== expected.modelVersion || health.policyVersion !== expected.policyVersion)
    return `The running server uses model ${health.modelVersion} / ${health.policyVersion || "unknown policy"}; this screen expects ${expected.modelVersion} / ${expected.policyVersion}. Restart the local server and reload before using these results.`;
  if (forecast && (forecast.modelVersion !== health.modelVersion || forecast.policy?.version !== health.policyVersion))
    return "The saved forecast and running server use different versions. Refresh the forecast before using these results.";
  return null;
}

export function currentValidation(report, snapshot, health) {
  return Boolean(report && report.dataVersion === snapshot?.version &&
    report.backtest?.intervalEvaluation?.version === INTERVAL_EVALUATION.version &&
    report.modelVersion === health?.modelVersion &&
    report.policyVersion === health?.policyVersion);
}
