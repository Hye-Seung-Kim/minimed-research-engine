import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/index.js";
import { createStore } from "../server/minimed/store.js";
import { MODEL_VERSION } from "../shared/minimed/model.js";
import { FORECAST_POLICY_VERSION } from "../shared/minimed/policy.js";

test("research and benchmark routes save, reject stale edits, export and reopen SQLite records", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "minimed-research-api-"));
  const snapshot = JSON.parse(await readFile(new URL("../data/minimed/snapshot.json", import.meta.url)));
  let app;
  async function stop() {
    app.server.closeAllConnections();
    await new Promise((resolve) => app.server.close(resolve));
    await app.store.close();
  }
  async function start() {
    const store = await createStore({ uri: "", directory });
    app = await createApp({ store, snapshot });
    app.server.listen(0, "127.0.0.1");
    await once(app.server, "listening");
    return `http://127.0.0.1:${app.server.address().port}/api/minimed`;
  }
  let base = await start();
  t.after(async () => { await stop(); await rm(directory, { recursive: true, force: true }); });
  const request = (path, method = "GET", body) => fetch(base + path, {
    method, headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const health = await (await request("/health")).json();
  assert.equal(health.modelVersion, MODEL_VERSION);
  assert.equal(health.policyVersion, FORECAST_POLICY_VERSION);
  const initial = await (await request("/research")).json();
  assert.equal(initial.theses.length, 0);
  const input = { ...initial.templates[0].input, title: "CGM adoption research", status: "active" };
  const createdResponse = await request("/research/theses", "POST", input);
  assert.equal(createdResponse.status, 201);
  const thesis = await createdResponse.json();
  assert.equal(thesis.revision, 1);
  const edit = await request(`/research/theses/${thesis.id}`, "PUT", { ...thesis, title: "Updated research" });
  assert.equal(edit.status, 200);
  assert.equal((await request(`/research/theses/${thesis.id}`, "PUT", thesis)).status, 409);
  const exported = await (await request("/research/export")).json();
  assert.equal(exported.revisions.length, 2);
  assert.equal(exported.revisions[0].statement, input.statement);
  const initialComparison = await (await request("/comparisons")).json();
  assert.equal(initialComparison.rows.filter((r) => r.verification === "reviewed-primary-source").length, 2);
  const benchmarkInput = {
    companyId: "minimed", kind: "consensus", publisher: "API test fixture",
    publishedAt: "2026-09-01", targetPeriod: "FY27", metric: "revenue", basis: "reported-usd-m",
    low: 3400, high: 3500, url: "https://example.com/test-fixture", excerpt: "Test fixture only; FY27 revenue expectation.",
  };
  assert.equal((await request("/comparisons", "POST", { ...benchmarkInput, url: "javascript:bad" })).status, 400);
  const benchmarkResponse = await request("/comparisons", "POST", benchmarkInput);
  assert.equal(benchmarkResponse.status, 201);
  const benchmark = await benchmarkResponse.json();
  assert.equal((await request("/comparisons", "POST", benchmarkInput)).status, 409);
  assert.equal((await request(`/comparisons/${benchmark.id}`, "DELETE")).status, 200);
  await stop();
  base = await start();
  assert.equal((await (await request("/research")).json()).theses[0].revision, 2);
  assert.equal((await (await request("/comparisons")).json()).rows.find((r) => r.id === benchmark.id).status, "archived");
});
