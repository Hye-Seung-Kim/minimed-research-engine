import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { Worker } from "node:worker_threads";
import { runtimeMismatch, currentValidation } from "../shared/minimed/runtime.js";
import { INTERVAL_EVALUATION } from "../shared/minimed/interval-policy.js";

test("runtime guards identify mixed model or policy versions and stale validation", () => {
  const versions = { modelVersion: "1.3.0", policyVersion: "reference-1.2" };
  const forecast = { modelVersion: versions.modelVersion, policy: { version: versions.policyVersion } };
  assert.equal(runtimeMismatch(versions, versions, forecast), null);
  assert.match(runtimeMismatch(versions, { ...versions, modelVersion: "1.1.0" }, forecast), /Restart/);
  assert.match(runtimeMismatch(versions, { modelVersion: "1.3.0" }, forecast), /unknown policy/);
  assert.match(runtimeMismatch(versions, versions, { ...forecast, policy: { version: "old" } }), /saved forecast/);
  const report = { ...versions, dataVersion: "data-a", backtest: { intervalEvaluation: INTERVAL_EVALUATION } };
  assert.equal(currentValidation(report, { version: "data-a" }, versions), true);
  assert.equal(currentValidation({ ...report, policyVersion: "old" }, { version: "data-a" }, versions), false);
  assert.equal(currentValidation(report, { version: "data-b" }, versions), false);
  assert.equal(currentValidation({ ...report, backtest: {} }, { version: "data-a" }, versions), false);
});

test("a worker rejects stale server versions before evaluating any data", async () => {
  const worker = new Worker(new URL("../server/minimed/worker.js", import.meta.url), {
    workerData: { type: "forecast", snapshot: null, expectedVersions: { modelVersion: "old", policyVersion: "old" } },
  });
  const [message] = await once(worker, "message");
  assert.match(message.error, /Restart the local server/);
  await worker.terminate();
});
