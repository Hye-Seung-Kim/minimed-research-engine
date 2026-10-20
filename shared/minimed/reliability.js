import { simulate } from "./model.js";
import { backtest } from "./backtest.js";
import { intervalSensitivity } from "./interval-sensitivity.js";
export function forecastReliability(snapshot, input) {
  const report = backtest(snapshot);
  const summaries = report.methods.filter((m) =>
    ["reference", "naive"].includes(m.id),
  );
  // Explicit structural stress tests. These are not extra Monte Carlo probability draws.
  const changes = [
    ["Lower renewal share", { renewalShare: 35 }],
    ["Higher renewal share", { renewalShare: 75 }],
    ["Lower churn", { churn: 0.5 }],
    ["Higher churn", { churn: 1.5 }],
    ["Lower adoption / higher churn", { renewalShare: 75, churn: 1.5 }],
    ["Higher adoption / lower churn", { renewalShare: 35, churn: 0.5 }],
  ];
  const stresses = changes.map(([label, change]) => ({
    label,
    change,
    quarterly: simulate(
      snapshot,
      { ...input, ...change, paths: 500 },
      { internal: true },
    ).quarterly.map((r) => ({ quarter: r.quarter, median: r.revenue.p50 })),
  }));
  return {
    version: report.version,
    status: report.status,
    historyCount: report.historyCount,
    contiguousHistory: report.contiguousHistory,
    summaries,
    paired: report.paired,
    gates: report.gates,
    byHorizon: report.byHorizon,
    stressScenarios: stresses,
    stressEnvelope: Array.from({ length: input.quarters }, (_, i) => ({
      quarter: i + 1,
      low: Math.min(...stresses.map((s) => s.quarterly[i].median)),
      high: Math.max(...stresses.map((s) => s.quarterly[i].median)),
    })),
    intervalStatus: "uncalibrated",
    intervalSensitivity: intervalSensitivity(snapshot, input),
    note: "The fan combines parameter uncertainty with per-path volatility draws calibrated under independent Gaussian historical shocks. Its conditional justification does not establish actual coverage; the interval remains uncalibrated. The separate shock sensitivity compares assumed future persistence and occasional large shocks. Renewal/churn stresses have no assigned scenario probabilities.",
  };
}
