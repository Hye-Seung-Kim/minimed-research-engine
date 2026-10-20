import { simulate } from "./model.js";
import { SHOCK_SCENARIOS } from "./shocks.js";
export const INTERVAL_SENSITIVITY_VERSION = "shock-stress-1";
export function intervalSensitivity(snapshot, input) {
  const rows = SHOCK_SCENARIOS.map((scenario) => {
    const run = simulate(snapshot, { ...input, paths: 1000 }, { internal: true, shockScenario: scenario.id });
    return {
      ...scenario,
      volatilityAvailable: run.baseline.volatility.status === "estimated",
      horizons: [...new Set([1, 4, input.quarters])].filter((h) => h <= input.quarters).map((horizon) => ({
        horizon, ...run.quarterly[horizon - 1].revenue,
      })).map(({ grid: _grid, ...summary }) => summary),
    };
  });
  return {
    version: INTERVAL_SENSITIVITY_VERSION,
    paths: 1000,
    seed: input.seed,
    status: rows[0].volatilityAvailable ? "assumption-stress" : "unavailable",
    scenarios: rows,
    note: "All rows use the same 1,000 parameter draws, seed, and independent-Gaussian historical volatility estimate. Only future innovations change. Alternative assumptions are not fitted or recalibrated; no scenario probabilities or actual coverage claims are assigned. Compare these rows with each other, not their sampling differences against the 5,000-path headline.",
  };
}
