import { backtest } from "./backtest.js";
import { simulate, DEFAULT_INPUT, MODEL_VERSION } from "./model.js";
import { FORECAST_POLICY_VERSION } from "./policy.js";
import { forecastPolicy } from "./policy.js";
import { intervalSensitivity } from "./interval-sensitivity.js";

export function evaluate(snapshot) {
  const input = { ...DEFAULT_INPUT, paths: 5000 };
  const base = simulate(snapshot, input);
  const shocks = [
    ["Attachment +5pp", { attachment: input.attachment + 5 }, "revenue"],
    ["Conversion +5pp", { conversion: input.conversion + 5 }, "revenue"],
    ["Faster cost normalization", { cost: "fast" }, "margin"],
    ["Churn +1pp", { churn: input.churn + 1 }, "revenue"],
  ];
  const directionality = shocks.map(([name, change, key], i) => {
    const result = simulate(snapshot, { ...input, ...change });
    const delta = result[key].mean - base[key].mean;
    return {
      name,
      delta,
      unit: key === "margin" ? "pp" : "USD million",
      expected: i === 3 ? "decrease" : "increase",
      pass: i === 3 ? delta < 0 : delta > 0,
    };
  });
  const ablations = [
    ["Event timing", { delay: 0, deferred: 0, fx: 0 }],
    [
      "Attachment expansion",
      { attachment: snapshot.baseline.attachment * 100 },
    ],
  ].map(([name, change]) => ({
    name,
    delta:
      simulate(snapshot, { ...input, ...change }).revenue.mean -
      base.revenue.mean,
  }));
  ablations.push({
    name: "Review overlay",
    delta: 0,
    note: "By design: qualitative evidence is never fed into revenue.",
  });
  const report = backtest(snapshot);
  const holdouts = report.cases.filter((r) => r.method === "reference");
  return {
    modelVersion: MODEL_VERSION,
    policyVersion: FORECAST_POLICY_VERSION,
    dataVersion: snapshot.version,
    directionality,
    ablations,
    holdouts,
    sampleSize: holdouts.length,
    backtest: report,
    intervalSensitivity: intervalSensitivity(snapshot, forecastPolicy(snapshot).input),
    note: "The structural holdouts use the same reference policy as the forecast board. Revenue is scored in reported USD. Origins and all training data are publication-dated; errors are measured against first-release actuals. Retrospective policy comparisons are development diagnostics, not independent confirmation.",
  };
}
