import { buildForecast } from "../../shared/minimed/forecast.js";
import { parentPort, workerData } from "node:worker_threads";
import { simulate, MODEL_VERSION } from "../../shared/minimed/model.js";
import { FORECAST_POLICY_VERSION } from "../../shared/minimed/policy.js";
import { evaluate } from "../../shared/minimed/evaluate.js";
try {
  if (workerData.expectedVersions && (
    workerData.expectedVersions.modelVersion !== MODEL_VERSION ||
    workerData.expectedVersions.policyVersion !== FORECAST_POLICY_VERSION
  )) throw new Error("Model code changed while the server was running. Restart the local server before calculating.");
  const result =
    workerData.type === "forecast"
      ? buildForecast(workerData.snapshot)
      : workerData.type === "evaluate"
        ? evaluate(workerData.snapshot)
        : simulate(workerData.snapshot, workerData.input);
  parentPort.postMessage({ result });
} catch (e) {
  parentPort.postMessage({ error: e.message });
}
