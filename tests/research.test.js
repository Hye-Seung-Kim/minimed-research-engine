import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createStore } from "../server/minimed/store.js";
import { createResearchService } from "../server/minimed/research-service.js";
import {
  evidenceCatalogue, triggerMetrics, validateThesisInput,
  researchTemplates, researchView, evidenceBaseline,
} from "../shared/minimed/research.js";

const snapshot = JSON.parse(await readFile(new URL("../data/minimed/snapshot.json", import.meta.url), "utf8"));
const clock = () => new Date("2026-10-19T12:00:00Z");
const catalogue = evidenceCatalogue(snapshot, clock().toISOString());
const draft = () => structuredClone(researchTemplates(catalogue)[0].input);
const threshold = (overrides = {}) => ({
  id: "attachment-review", metricKey: "quarterly:attachment:%", unit: "%",
  operator: "lt", threshold: 70, afterPeriod: "Q4 FY26", ...overrides,
});
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "minimed-research-"));
  const store = await createStore({ uri: "", directory });
  let current = structuredClone(snapshot);
  const service = createResearchService({ store, getSnapshot: () => current, clock });
  t.after(async () => { await store.close(); await rm(directory, { recursive: true, force: true }); });
  return { store, service, directory, set: (s) => { current = s; } };
}

test("research catalogue separates reported observations, units and frequencies from assumptions and unsafe URLs", () => {
  const changed = structuredClone(snapshot);
  changed.metrics.push(
    { ...snapshot.metrics[0], id: "future", documentDate: "2099-01-01" },
    { ...snapshot.metrics[0], id: "assumption", classification: "Assumed" },
    { ...snapshot.metrics[0], id: "undated", sourceId: "unknown", documentDate: null },
    { ...snapshot.metrics[0], id: "bad-link", url: "javascript:alert(1)" },
  );
  const evidence = evidenceCatalogue(changed, "2100-01-01");
  assert.equal(evidence.some((e) => e.id === "metric:future"), false, "snapshot retrieval date caps apparent knowledge");
  assert.equal(evidence.find((e) => e.id === "metric:assumption").metricKey, null);
  assert.equal(evidence.find((e) => e.id === "metric:undated").metricKey, null);
  assert.equal(evidence.find((e) => e.id === "metric:bad-link").url, null);
  assert.equal(evidence.find((e) => e.id === "metric:Q1 FY27:extraWeekLow").metricKey, null, "reported estimate range is not an observed operating metric");
  const metrics = triggerMetrics(evidence);
  assert.ok(metrics.some((m) => m.key === "annual:nps:thousand pumps"));
  assert.ok(metrics.some((m) => m.key === "quarterly:nps:pumps"));
  assert.deepEqual(metrics.find((m) => m.key === "quarterly:attachment:%"), {
    key: "quarterly:attachment:%", label: "CGM attachment", unit: "%", periodType: "quarterly", latestPeriod: "Q1 FY27", latestValue: 69,
  });
  assert.ok(evidence.some((e) => e.kind === "peer" && e.excerpt.includes("not MiniMed market share")));
});

test("research input rejects unknown evidence, duplicate claims, malformed triggers and invalid dates", () => {
  const valid = draft();
  assert.equal(validateThesisInput(valid, catalogue).status, "draft");
  for (const [patch, reason] of [
    [{ dueAt: "2026-02-30" }, /Review date/],
    [{ status: "confirmed" }, /Status/],
    [{ status: "active", falsification: " " }, /Falsification/],
    [{ scenarioId: "missing" }, /scenario/],
    [{ evidenceLinks: [{ evidenceId: "manual:made-up", stance: "supports" }] }, /catalogue/],
    [{ evidenceLinks: [valid.evidenceLinks[0], valid.evidenceLinks[0]] }, /duplicate/],
    [{ triggers: [threshold({ metricKey: "forecast:revenue" })] }, /observed metric/],
    [{ triggers: [threshold({ threshold: "70" })] }, /finite number/],
    [{ triggers: [threshold({ threshold: Infinity })] }, /finite number/],
    [{ triggers: [threshold({ unit: "fraction" })] }, /unit/],
    [{ triggers: [threshold({ afterPeriod: "FY26" })] }, /quarterly/],
    [{ triggers: [threshold({ operator: "eq" })] }, /operator/],
    [{ tasks: [{ id: "a", text: "", status: "open" }] }, /Task text/],
  ]) assert.throws(() => validateThesisInput({ ...valid, ...patch }, catalogue), reason);
});

test("alerts request review using latest comparable observed metrics, never forecast values or independent evidence votes", () => {
  const input = validateThesisInput({ ...draft(), dueAt: "2026-10-19", triggers: [threshold()] }, catalogue);
  input.evidenceLinks = input.evidenceLinks.map((link) => ({ ...link, dependencyGroup: "same-results-release" }));
  const thesis = { ...input, evidenceBaseline: evidenceBaseline(input, catalogue, snapshot.version, clock().toISOString()) };
  const view = researchView(thesis, catalogue, clock().toISOString());
  assert.equal(view.alerts.filter((a) => a.type === "threshold").length, 1);
  assert.deepEqual(view.alerts.find((a) => a.type === "threshold").evidenceIds, ["metric:Q1 FY27:attachment"]);
  assert.ok(view.alerts.some((a) => a.type === "review-due"));
  assert.equal(view.dependencies.groups[0].evidenceIds.length, 3);
  assert.ok(view.dependencies.sharedSources.length > 0);
  assert.equal(view.confidence, undefined);
  const waiting = researchView({ ...thesis, triggers: [threshold({ afterPeriod: "Q1 FY27" })] }, catalogue, clock().toISOString());
  assert.equal(waiting.alerts.some((a) => a.type === "threshold"), false);
  assert.ok(waiting.alerts.some((a) => a.message.includes("waiting for comparable data")));
  assert.equal(researchView({ ...thesis, status: "archived" }, catalogue, clock().toISOString()).alerts.length, 0);
});

test("research persistence records revisions, serialized stale-write conflicts and linked scenarios", async (t) => {
  const { service, store, directory } = await fixture(t);
  await store.put("scenarios", "saved-scenario", { id: "saved-scenario" });
  const thesis = await service.create({ ...draft(), scenarioId: "saved-scenario" });
  assert.equal(thesis.revision, 1);
  const updates = await Promise.allSettled([
    service.update(thesis.id, { ...thesis, title: "First edit" }),
    service.update(thesis.id, { ...thesis, title: "Conflicting edit" }),
  ]);
  assert.equal(updates.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(updates.find((r) => r.status === "rejected").reason.status, 409);
  const saved = (await service.list()).theses[0];
  assert.equal(saved.title, "First edit");
  assert.equal(saved.revision, 2);
  const anotherStore = await createStore({ uri: "", directory });
  try {
    const reopened = createResearchService({ store: anotherStore, getSnapshot: () => snapshot, clock });
    assert.equal((await reopened.list()).theses[0].revision, 2);
  } finally { await anotherStore.close(); }
  const exported = await service.export();
  assert.deepEqual(exported.revisions.map((r) => r.revision), [1, 2]);
  assert.equal(exported.revisions[0].title, thesis.title);
  assert.ok(exported.snapshotVersions.includes(snapshot.version));
  assert.equal(exported.evidence.length, catalogue.length);
});

test("snapshot refresh reports changed/new linked evidence without overwriting the last evidence review", async (t) => {
  const { service, set } = await fixture(t);
  let thesis = await service.create(draft());
  const changed = structuredClone(snapshot);
  changed.version = "research-refresh";
  changed.retrievedAt = "2026-10-19T10:00:00Z";
  const attachment = changed.metrics.find((m) => m.id === "Q1 FY27:attachment");
  attachment.value = 68;
  changed.metrics.push({ ...attachment, id: "Q2 FY27:attachment", period: "Q2 FY27", value: 67, documentDate: "2026-10-18" });
  set(changed);
  let view = (await service.list()).theses[0];
  assert.ok(view.alerts.some((a) => a.type === "evidence-changed"));
  assert.ok(view.alerts.some((a) => a.type === "new-evidence"));
  assert.equal(view.revision, 1, "refresh does not edit analyst records");
  thesis = await service.update(thesis.id, { ...thesis, title: "An edited question" });
  assert.ok(thesis.alerts.some((a) => a.type === "evidence-changed"), "ordinary edits cannot acknowledge a source change");
  thesis = await service.update(thesis.id, { ...thesis, acknowledgeEvidence: true });
  assert.equal(thesis.alerts.filter((a) => ["evidence-changed", "new-evidence"].includes(a.type)).length, 0);
  assert.equal(thesis.evidenceBaseline.dataVersion, changed.version);
  const exported = await service.export();
  assert.equal(JSON.parse(exported.revisions[0].evidenceBaseline.fingerprints["metric:Q1 FY27:attachment"])[1], 69, "frozen revision retains the reviewed reported value");
  assert.ok(exported.snapshotVersions.includes("research-refresh"));
});

test("missing old citations, triggers or deleted scenarios remain editable and archivable while new invalid links fail", async (t) => {
  const { service, store, set } = await fixture(t);
  await store.put("scenarios", "later-deleted", { id: "later-deleted" });
  let thesis = await service.create({ ...draft(), scenarioId: "later-deleted", triggers: [threshold()] });
  const missing = { ...snapshot, version: "missing-citations", metrics: [], market: [] };
  set(missing);
  await store.remove("scenarios", "later-deleted");
  const view = (await service.list()).theses[0];
  assert.ok(view.alerts.some((a) => a.id === "missing-scenario"));
  assert.ok(view.alerts.some((a) => a.id.startsWith("missing:metric:")));
  thesis = await service.update(thesis.id, { ...thesis, title: "Still editable" });
  assert.equal(thesis.revision, 2);
  await assert.rejects(service.update(thesis.id, { ...thesis, evidenceLinks: [...thesis.evidenceLinks, { evidenceId: "unknown-new", stance: "context" }] }), /catalogue/);
  thesis = await service.update(thesis.id, { ...thesis, status: "archived", acknowledgeEvidence: true });
  assert.equal(thesis.alerts.length, 0);
  assert.ok(thesis.evidenceBaseline.fingerprints["metric:Q1 FY27:attachment"], "unavailable citation content remains in the record");
});

test("research export retains a bounded history and templates never become persisted theses automatically", async (t) => {
  const { service } = await fixture(t);
  const initial = await service.list();
  assert.equal(initial.theses.length, 0);
  assert.equal(initial.templates.length, 3);
  let thesis = await service.create(draft());
  for (let i = 0; i < 23; i++) thesis = await service.update(thesis.id, { ...thesis, title: `Question revision ${i}` });
  const exported = await service.export();
  assert.equal(exported.revisions.length, 20);
  assert.equal(exported.revisions[0].revision, 5);
  assert.equal(exported.revisions.at(-1).revision, 24);
  assert.equal(exported.retention.revisionsPerThesis, 20);
});

test("new SEC filings alert every thesis driver without becoming observed model inputs", async (t) => {
  const { service, set } = await fixture(t);
  const thesis = await service.create({ ...draft(), driver: "costs" });
  const next = structuredClone(snapshot);
  next.version = "new-filing-discovered";
  next.filings = [...(next.filings || []), {
    form: "10-Q", date: "2026-10-18", accession: "0002062583-26-999999",
    url: "https://www.sec.gov/Archives/edgar/data/2062583/2026/example.htm",
  }];
  set(next);
  const workspace = await service.list();
  const filing = workspace.evidence.find((e) => e.id === "filing:0002062583-26-999999");
  assert.equal(filing.classification, "Unreviewed");
  assert.equal(filing.metricKey, null);
  assert.ok(workspace.theses.find((t) => t.id === thesis.id).alerts.some((a) => a.type === "new-evidence" && a.evidenceIds.includes(filing.id)));
  assert.equal(workspace.triggerMetrics.some((m) => m.key.includes("filing")), false);
});
