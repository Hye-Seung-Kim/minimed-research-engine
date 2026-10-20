import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { createApp } from "../server/index.js";
import { createStore } from "../server/minimed/store.js";
import { DEFAULT_INPUT } from "../shared/minimed/model.js";

test("API runs real simulations, persists and exactly replays immutable scenarios, rejects invalid requests", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "minimed-test-"));
  const snapshot = JSON.parse(
    await readFile(
      new URL("../data/minimed/snapshot.json", import.meta.url),
      "utf8",
    ),
  );
  let store = await createStore({ uri: "", directory });
  const { server } = await createApp({ store, snapshot });
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await store.close();
    await rm(directory, { recursive: true, force: true });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/api/minimed`;
  const request = (url, method = "GET", body, headers = {}) => {
    const options = {
      method,
      headers: { "Content-Type": "application/json", ...headers },
    };
    if (body !== undefined && method !== "GET")
      options.body = JSON.stringify(body);
    return fetch(base + url, options);
  };
  const health = await (await request("/health")).json();
  assert.equal(health.status, "ok");
  assert.equal(health.storage, "SQLite · local");
  const forecast = await (await request("/forecasts")).json();
  assert.equal(forecast.latest.quarterly.length, 8);
  assert.equal(forecast.latest.policy.input.conversion, 0);
  assert.equal(forecast.status.enabled, false);
  assert.equal(forecast.latest.reliability.status, "insufficient-evidence");
  assert.equal(await (await request("/validation")).json(), null);
  const validation = await (await request("/evaluate", "POST", {})).json();
  assert.ok(validation.id);
  assert.equal(validation.backtest.historyCount, 7);
  assert.equal((await (await request("/validation")).json()).id, validation.id);
  const validationExport = await (await request("/validation/export")).json();
  assert.equal(validationExport.snapshot.version, snapshot.version);
  assert.equal(validationExport.report.id, validation.id);
  assert.equal(
    (await (await request("/monitor")).json()).baselinePeriod,
    "Q1 FY27",
  );
  const forecastExport = await (await request("/forecasts/export")).json();
  assert.equal(forecastExport.snapshots[0].version, snapshot.version);

  assert.equal(
    (await request("/simulate", "POST", { ...DEFAULT_INPUT, paths: 5 })).status,
    400,
  );
  assert.equal(
    (
      await request("/simulate", "POST", DEFAULT_INPUT, {
        Origin: "https://untrusted.example",
      })
    ).status,
    403,
  );
  assert.equal(
    (await request("/scenarios", "POST", { name: "", runId: "missing" }))
      .status,
    400,
  );
  const response = await request("/simulate", "POST", DEFAULT_INPUT);
  assert.equal(response.status, 200);
  const run = await response.json();
  assert.ok(run.revenue.p50 > 0);
  assert.equal(run.dataVersion, snapshot.version);
  assert.ok(run.evidence.metrics.some((m) => m.id === "Q1 FY27:revenue"));
  const saved = await request("/scenarios", "POST", {
    name: "API integration case",
    runId: run.id,
  });
  assert.equal(saved.status, 201);
  const scenario = await saved.json();
  const list = await (await request("/scenarios")).json();
  assert.equal(list[0].name, "API integration case");
  // A multibyte name split across two TCP chunks must decode intact.
  const payload = Buffer.from(
    JSON.stringify({ name: "기준 시나리오", runId: run.id }),
  );
  const split = payload.indexOf(Buffer.from("기")) + 1;
  const korean = await new Promise((resolve, reject) => {
    const req = httpRequest(
      `${base}/scenarios`,
      { method: "POST", headers: { "Content-Type": "application/json" } },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (text += c));
        res.on("end", () => resolve({ status: res.statusCode, text }));
      },
    );
    req.on("error", reject);
    req.flushHeaders();
    req.write(payload.subarray(0, split));
    setTimeout(() => req.end(payload.subarray(split)), 50);
  });
  assert.equal(korean.status, 201);
  assert.equal(JSON.parse(korean.text).name, "기준 시나리오");
  const replay = await (
    await request(`/scenarios/${scenario.id}/replay`, "POST", {})
  ).json();
  assert.equal(replay.reproduced, true);
  assert.deepEqual(replay.quarterly, run.quarterly);
  const exported = await (
    await request(`/scenarios/${scenario.id}/export`)
  ).json();
  assert.deepEqual(exported.snapshot, snapshot);
  assert.deepEqual(exported.result.input, DEFAULT_INPUT);
  // A later refresh cannot change the snapshot used by the saved run.
  const current = {
    ...snapshot,
    version: "newer-version",
    baseline: { ...snapshot.baseline, revenue: 999 },
  };
  await store.put("snapshots", current.version, current);
  const replayAgain = await (
    await request(`/scenarios/${scenario.id}/replay`, "POST", {})
  ).json();
  assert.deepEqual(replayAgain.quarterly, run.quarterly);
  await store.close();
  store = await createStore({ uri: "", directory });
  assert.equal((await store.get("scenarios", scenario.id)).runId, run.id);
});
