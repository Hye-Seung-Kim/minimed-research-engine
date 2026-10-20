import { randomUUID } from "node:crypto";
import { MODEL_VERSION } from "../../shared/minimed/model.js";
import {
  RESEARCH_SCHEMA_VERSION, RESEARCH_LIMITS, evidenceCatalogue, triggerMetrics,
  validateThesisInput, evidenceBaseline, researchView, researchTemplates,
} from "../../shared/minimed/research.js";

const failure = (status, message) => Object.assign(new Error(message), { status });
// All callers of a store in this API process share a queue. A stale browser cannot
// overwrite another browser's edit between the revision read and document write.
const queues = new WeakMap();
function serialize(store, fn) {
  const previous = queues.get(store) || Promise.resolve();
  const pending = previous.catch(() => {}).then(fn);
  queues.set(store, pending.catch(() => {}));
  return pending;
}

export function createResearchService({ store, getSnapshot, clock = () => new Date() }) {
  function context() {
    const snapshot = getSnapshot();
    const asOf = clock().toISOString();
    // Do not surface a source that post-dates the captured dataset or the clock.
    const cutoff = snapshot.retrievedAt < asOf ? snapshot.retrievedAt : asOf;
    return { snapshot, asOf, evidence: evidenceCatalogue(snapshot, cutoff) };
  }
  async function persist(thesis) {
    const revisions = (await store.list("research-revisions"))
      .filter((r) => r.id === thesis.id)
      .sort((a, b) => b.revision - a.revision);
    await store.put("research-revisions", `${thesis.id}:${thesis.revision}`, thesis);
    await store.put("research-theses", thesis.id, thesis);
    for (const old of revisions.slice(RESEARCH_LIMITS.revisionsPerThesis - 1))
      await store.remove("research-revisions", `${old.id}:${old.revision}`);
  }
  async function payload() {
    const { snapshot, asOf, evidence } = context();
    const scenarioIds = new Set((await store.list("scenarios")).map((s) => s.id));
    const theses = (await store.list("research-theses"))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .map((t) => researchView(t, evidence, asOf, scenarioIds));
    return {
      theses, evidence, templates: researchTemplates(evidence), triggerMetrics: triggerMetrics(evidence),
      asOf, dataVersion: snapshot.version, modelVersion: MODEL_VERSION,
    };
  }
  return {
    async list() {
      await queues.get(store);
      return payload();
    },
    create(input) {
      return serialize(store, async () => {
        if ((await store.list("research-theses")).length >= RESEARCH_LIMITS.theses)
          throw failure(413, `Workspace limit reached (${RESEARCH_LIMITS.theses} theses including archived items)`);
        const { snapshot, asOf, evidence } = context();
        const scenarios = await store.list("scenarios");
        const clean = validateThesisInput(input, evidence, scenarios.map((s) => s.id));
        const thesis = {
          ...clean, id: randomUUID(), revision: 1, createdAt: asOf, updatedAt: asOf,
          dataVersion: snapshot.version, modelVersion: MODEL_VERSION,
          evidenceBaseline: evidenceBaseline(clean, evidence, snapshot.version, asOf),
        };
        await persist(thesis);
        return researchView(thesis, evidence, asOf, new Set(scenarios.map((s) => s.id)));
      });
    },
    update(id, input) {
      return serialize(store, async () => {
        const prior = await store.get("research-theses", id);
        if (!prior) throw failure(404, "Thesis not found");
        if (!input || !Number.isSafeInteger(input.revision) || input.revision < 1)
          throw failure(400, "Provide the current integer revision");
        if (input.revision !== prior.revision)
          throw failure(409, "This thesis changed in another session. Reload before saving your edits.");
        if (input.acknowledgeEvidence !== undefined && typeof input.acknowledgeEvidence !== "boolean")
          throw failure(400, "acknowledgeEvidence must be a boolean");
        const { snapshot, asOf, evidence } = context();
        const scenarios = await store.list("scenarios");
        const clean = validateThesisInput(input, evidence, scenarios.map((s) => s.id), prior);
        const baseline = input.acknowledgeEvidence
          ? evidenceBaseline(clean, evidence, snapshot.version, asOf)
          : {
              ...prior.evidenceBaseline,
              // Newly selected citations are captured now. Existing citations keep
              // their prior reviewed content until the user explicitly reviews them.
              fingerprints: Object.fromEntries(clean.evidenceLinks.map((link) => [
                link.evidenceId,
                prior.evidenceBaseline?.fingerprints?.[link.evidenceId] ?? evidence.find((e) => e.id === link.evidenceId)?.fingerprint ?? "unavailable",
              ])),
            };
        for (const link of clean.evidenceLinks) {
          if (!baseline.fingerprints[link.evidenceId]) baseline.fingerprints[link.evidenceId] = prior.evidenceBaseline?.fingerprints?.[link.evidenceId] || "unavailable";
        }
        const thesis = {
          ...clean, id, revision: prior.revision + 1, createdAt: prior.createdAt, updatedAt: asOf,
          dataVersion: snapshot.version, modelVersion: MODEL_VERSION, evidenceBaseline: baseline,
        };
        await persist(thesis);
        return researchView(thesis, evidence, asOf, new Set(scenarios.map((s) => s.id)));
      });
    },
    async export() {
      return serialize(store, async () => {
        const current = await payload();
        const thesisIds = new Set(current.theses.map((t) => t.id));
        const revisions = (await store.list("research-revisions"))
          .filter((r) => thesisIds.has(r.id))
          .sort((a, b) => a.id.localeCompare(b.id) || a.revision - b.revision);
        const snapshotVersions = [...new Set([
          current.dataVersion,
          ...revisions.flatMap((r) => [r.dataVersion, r.evidenceBaseline?.dataVersion]).filter(Boolean),
        ])];
        return {
          ...current, schemaVersion: RESEARCH_SCHEMA_VERSION, exportedAt: current.asOf,
          revisions, snapshotVersions, retention: RESEARCH_LIMITS,
          caveat: "Research records and review alerts reflect analyst judgments. Evidence dependence is not converted into a probability. Only the latest 20 revisions per thesis are retained.",
        };
      });
    },
  };
}
