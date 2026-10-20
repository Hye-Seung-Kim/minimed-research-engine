// Analyst-owned research records. Evidence links are citations, not independent votes.
export const RESEARCH_SCHEMA_VERSION = 1;
export const RESEARCH_LIMITS = Object.freeze({
  theses: 100,
  evidenceLinks: 30,
  tasks: 20,
  triggers: 10,
  revisionsPerThesis: 20,
});
const DRIVERS = ["attachment", "new-patients", "costs", "competition", "other"];
const OBSERVED_KEYS = new Set([
  "revenue", "pumpRevenue", "consumablesRevenue", "cgmRevenue", "otherRevenue",
  "nps", "attachment", "organicGrowth", "fxAdjustment", "priorOrganicRevenue",
  "adjustedGrossProfit", "adjustedEbitda", "transitionCosts", "installedBase",
  "npsGrowth", "usGrowth",
]);
const DRIVER_KEYS = {
  attachment: ["attachment", "cgmRevenue", "consumablesRevenue"],
  "new-patients": ["nps", "npsGrowth", "installedBase", "pumpRevenue"],
  costs: ["transitionCosts", "adjustedEbitda", "adjustedGrossProfit"],
  competition: ["revenue"],
  other: [],
};
const issue = (message) => Object.assign(new Error(message), { status: 400 });
const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
function string(x, label, max, required = false) {
  if (x === undefined && !required) return "";
  if (typeof x !== "string" || x.length > max || (required && !x.trim()))
    throw issue(`${label} must be ${required ? "1" : "0"}–${max} characters`);
  return x.trim();
}
function list(x, label, max) {
  if (x === undefined) return [];
  if (!Array.isArray(x) || x.length > max)
    throw issue(`${label} must contain at most ${max} items`);
  return x;
}
function unique(items, key, label) {
  if (new Set(items.map((x) => x[key])).size !== items.length)
    throw issue(`${label} must not contain duplicate ${key} values`);
  return items;
}
function enumValue(x, values, label) {
  if (!values.includes(x)) throw issue(`${label} must be one of ${values.join(", ")}`);
  return x;
}
function dateOnly(x) {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return null;
  const time = Date.parse(`${x}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === x ? x : null;
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}
function periodInfo(period) {
  const quarter = /^Q([1-4]) FY(\d{2})$/.exec(period || "");
  if (quarter) return { type: "quarterly", order: Number(quarter[2]) * 4 + Number(quarter[1]) };
  const year = /^FY(\d{2})$/.exec(period || "");
  return year ? { type: "annual", order: Number(year[1]) * 4 + 4 } : null;
}
// Deterministic content identity. Not a security hash; full source hashes remain in snapshots.
function fingerprint(item) {
  return JSON.stringify([
    item.claim, item.value, item.unit, item.classification, item.sourceId,
    item.url, item.publishedAt, item.excerpt, item.sourceStatus,
  ]);
}

export function evidenceCatalogue(snapshot, asOf = snapshot.retrievedAt) {
  const cutoff = [String(asOf), String(snapshot.retrievedAt)].sort()[0].slice(0, 10);
  const sources = new Map((snapshot.sources || []).map((s) => [s.id, s]));
  const result = [];
  const add = (item) => {
    if (item.publishedAt && item.publishedAt > cutoff) return;
    const normalized = { ...item, url: safeUrl(item.url) };
    result.push({ ...normalized, fingerprint: fingerprint(normalized) });
  };
  for (const m of snapshot.metrics || []) {
    const source = sources.get(m.sourceId);
    const info = periodInfo(m.period);
    const publication = dateOnly(m.documentDate || source?.date);
    const eligible = m.classification === "Observed" && OBSERVED_KEYS.has(m.key) && Number.isFinite(m.value) && info && publication;
    add({
      id: `metric:${m.id}`, kind: "metric", originalId: m.id,
      metricKey: eligible ? `${info.type}:${m.key}:${m.unit}` : null,
      period: m.period || null, claim: `${m.period} · ${m.label || m.key}`,
      value: Number.isFinite(m.value) ? m.value : null, unit: m.unit || null,
      classification: m.classification || "Unclassified", sourceId: m.sourceId,
      url: m.url || source?.url, publishedAt: publication,
      dependencyGroup: null, sourceStatus: source?.status || "unknown", excerpt: m.excerpt || "",
    });
  }
  for (const event of snapshot.events || []) {
    const source = sources.get(event.sourceId);
    add({
      id: `event:${event.id}`, originalId: event.id, kind: "event", metricKey: null,
      period: null, claim: event.label, value: null, unit: null,
      classification: event.classification || "Observed", sourceId: event.sourceId,
      url: event.url || source?.url, publishedAt: dateOnly(source?.date || event.date),
      dependencyGroup: null, sourceStatus: source?.status || "unknown", excerpt: event.excerpt || "",
    });
  }
  // Filing discovery creates a research task; an unreviewed filing never supplies
  // numerical inputs to the forecast or observed-KPI triggers.
  const reviewedUrls = new Set((snapshot.sources || []).map((s) => s.url));
  for (const filing of snapshot.filings || []) {
    if (reviewedUrls.has(filing.url) || !filing.accession || !dateOnly(filing.date)) continue;
    add({
      id: `filing:${filing.accession}`, originalId: filing.accession, kind: "filing",
      metricKey: null, period: null, claim: `MiniMed ${filing.form} · published ${filing.date}`,
      value: null, unit: null, classification: "Unreviewed",
      sourceId: `filing:${filing.accession}`, url: filing.url, publishedAt: filing.date,
      dependencyGroup: null, sourceStatus: "discovered",
      excerpt: "Newly discovered SEC filing. Review the document and reporting scope before using it as evidence or updating the operating baseline.",
    });
  }
  for (const peer of snapshot.market || []) {
    for (const quarter of peer.quarters || []) {
      if (!Number.isFinite(quarter.revenue)) continue;
      add({
        id: `peer:${peer.id}:${quarter.end}:revenue`, kind: "peer", metricKey: null,
        period: quarter.end, claim: `${peer.name} · quarter ended ${quarter.end} company revenue`,
        value: quarter.revenue, unit: "USD million", classification: "Observed",
        sourceId: `peer:${peer.id}:${quarter.accession || quarter.filed}`,
        url: quarter.url || peer.url, publishedAt: dateOnly(quarter.filed),
        dependencyGroup: null, sourceStatus: peer.status || "unknown",
        excerpt: `${peer.scope || "Company revenue"}. Different company/product scope; not MiniMed market share.`,
      });
    }
  }
  return [...new Map(result.map((e) => [e.id, e])).values()].sort((a, b) =>
    (b.publishedAt || "").localeCompare(a.publishedAt || "") || a.id.localeCompare(b.id),
  );
}

export function triggerMetrics(evidence) {
  const groups = new Map();
  for (const item of evidence) {
    if (!item.metricKey || item.classification !== "Observed" || !Number.isFinite(item.value)) continue;
    const prior = groups.get(item.metricKey);
    if (!prior || periodInfo(item.period).order > periodInfo(prior.period).order) groups.set(item.metricKey, item);
  }
  return [...groups].map(([key, latest]) => ({
    key, label: latest.claim.replace(/^.*? · /, ""), unit: latest.unit,
    periodType: periodInfo(latest.period).type, latestPeriod: latest.period, latestValue: latest.value,
  })).sort((a, b) => a.key.localeCompare(b.key));
}

export function validateThesisInput(input, evidence, knownScenarioIds = [], prior = null) {
  if (!isObject(input)) throw issue("A thesis must be a JSON object");
  const title = string(input.title, "Title", 120, true);
  const statement = string(input.statement, "Statement", 2000, true);
  const driver = enumValue(input.driver, DRIVERS, "Driver");
  const status = enumValue(input.status || "draft", ["draft", "active", "archived"], "Status");
  const falsification = string(input.falsification, "Falsification criteria", 2000, status === "active");
  let dueAt = null;
  if (input.dueAt !== undefined && input.dueAt !== null && input.dueAt !== "") {
    dueAt = dateOnly(input.dueAt);
    if (!dueAt) throw issue("Review date must be a valid YYYY-MM-DD date");
  }
  const scenarioId = input.scenarioId ?? null;
  if (scenarioId !== null && (typeof scenarioId !== "string" || !knownScenarioIds.includes(scenarioId) && scenarioId !== prior?.scenarioId))
    throw issue("Linked scenario does not exist");
  const ids = new Set([...evidence.map((e) => e.id), ...(prior?.evidenceLinks || []).map((e) => e.evidenceId)]);
  const evidenceLinks = unique(list(input.evidenceLinks, "Evidence links", RESEARCH_LIMITS.evidenceLinks).map((link) => {
    if (!isObject(link) || !ids.has(link.evidenceId)) throw issue("Evidence link is not in the current catalogue");
    return {
      evidenceId: link.evidenceId,
      stance: enumValue(link.stance, ["supports", "counters", "context"], "Evidence stance"),
      note: string(link.note, "Evidence note", 500),
      dependencyGroup: string(link.dependencyGroup, "Dependency group", 80),
    };
  }), "evidenceId", "Evidence links");
  const tasks = unique(list(input.tasks, "Tasks", RESEARCH_LIMITS.tasks).map((task) => {
    if (!isObject(task)) throw issue("Each task must be an object");
    return {
      id: string(task.id, "Task ID", 80, true), text: string(task.text, "Task text", 500, true),
      status: enumValue(task.status, ["open", "done"], "Task status"),
    };
  }), "id", "Tasks");
  const metrics = new Map(triggerMetrics(evidence).map((m) => [m.key, m]));
  for (const previous of prior?.triggers || []) {
    if (!metrics.has(previous.metricKey)) metrics.set(previous.metricKey, { unit: previous.unit, periodType: previous.metricKey.split(":")[0] });
  }
  const triggers = unique(list(input.triggers, "Triggers", RESEARCH_LIMITS.triggers).map((trigger) => {
    if (!isObject(trigger)) throw issue("Each trigger must be an object");
    const metric = metrics.get(trigger.metricKey);
    if (!metric) throw issue("Trigger metric must be a supported observed metric");
    if (typeof trigger.threshold !== "number" || !Number.isFinite(trigger.threshold)) throw issue("Trigger threshold must be a finite number");
    if (trigger.unit !== metric.unit) throw issue(`Trigger unit must be ${metric.unit}`);
    const afterPeriod = trigger.afterPeriod || null;
    if (afterPeriod && periodInfo(afterPeriod)?.type !== metric.periodType)
      throw issue(`Trigger after-period must be a ${metric.periodType} fiscal period`);
    return {
      id: string(trigger.id, "Trigger ID", 80, true), metricKey: trigger.metricKey,
      operator: enumValue(trigger.operator, ["lt", "lte", "gt", "gte"], "Trigger operator"),
      threshold: trigger.threshold, unit: metric.unit, afterPeriod,
    };
  }), "id", "Triggers");
  return { title, statement, driver, status, falsification, dueAt, scenarioId, evidenceLinks, tasks, triggers };
}

function relevant(thesis, item, linked) {
  if (item.kind === "filing") return true;
  const metricTypes = new Set(linked.map((e) => e.metricKey).filter(Boolean));
  if (item.metricKey && metricTypes.has(item.metricKey)) return true;
  if (item.kind === "metric" && DRIVER_KEYS[thesis.driver]?.includes(item.metricKey?.split(":")[1])) return true;
  if (item.kind === "peer") return thesis.driver === "competition" || linked.some((e) => e.kind === "peer");
  if (item.kind === "event") return ["attachment", "new-patients"].includes(thesis.driver);
  return false;
}
export function evidenceBaseline(thesis, evidence, dataVersion, reviewedAt) {
  const ids = new Set(thesis.evidenceLinks.map((e) => e.evidenceId));
  return {
    dataVersion, reviewedAt,
    fingerprints: Object.fromEntries(evidence.filter((e) => ids.has(e.id)).map((e) => [e.id, e.fingerprint])),
    catalogueIds: evidence.map((e) => e.id),
  };
}
export function researchView(thesis, evidence, asOf, scenarioIds = null) {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const linked = thesis.evidenceLinks.map((link) => byId.get(link.evidenceId)).filter(Boolean);
  const groups = new Map(), sourceGroups = new Map();
  for (const link of thesis.evidenceLinks) {
    if (link.dependencyGroup) {
      const set = groups.get(link.dependencyGroup) || [];
      set.push(link.evidenceId); groups.set(link.dependencyGroup, set);
    }
    const source = byId.get(link.evidenceId)?.sourceId;
    if (source) { const set = sourceGroups.get(source) || []; set.push(link.evidenceId); sourceGroups.set(source, set); }
  }
  const alerts = [];
  if (thesis.status !== "archived") {
    if (thesis.scenarioId && scenarioIds && !scenarioIds.has(thesis.scenarioId)) alerts.push({
      id: "missing-scenario", type: "evidence-missing", message: "The linked scenario was deleted. Its identifier is retained in this research record; choose a current scenario or clear the link.", evidenceIds: [],
    });
    if (thesis.dueAt && thesis.dueAt <= asOf.slice(0, 10)) alerts.push({
      id: `due:${thesis.dueAt}`, type: "review-due", message: `Review was scheduled for ${thesis.dueAt}.`, evidenceIds: [],
    });
    for (const link of thesis.evidenceLinks) {
      const current = byId.get(link.evidenceId);
      if (!current) alerts.push({ id: `missing:${link.evidenceId}`, type: "evidence-missing", message: "A linked item is absent from the current snapshot. Review the saved revision before removing the citation.", evidenceIds: [link.evidenceId] });
      else if (thesis.evidenceBaseline?.fingerprints?.[link.evidenceId] !== current.fingerprint) alerts.push({
        id: `changed:${link.evidenceId}`, type: "evidence-changed", message: `${current.claim} changed since the recorded evidence review.`, evidenceIds: [current.id],
      });
    }
    const known = new Set(thesis.evidenceBaseline?.catalogueIds || []);
    const additions = evidence.filter((e) => !known.has(e.id) && relevant(thesis, e, linked));
    if (additions.length) alerts.push({
      id: "new-evidence", type: "new-evidence", message: `${additions.length} new items may be relevant to this thesis. Review their scope and publication dates.`, evidenceIds: additions.map((e) => e.id),
    });
    const operators = { lt: (a, b) => a < b, lte: (a, b) => a <= b, gt: (a, b) => a > b, gte: (a, b) => a >= b };
    for (const trigger of thesis.triggers) {
      const candidates = evidence.filter((e) => e.metricKey === trigger.metricKey && e.unit === trigger.unit && e.classification === "Observed" && Number.isFinite(e.value) &&
        (!trigger.afterPeriod || periodInfo(e.period).order > periodInfo(trigger.afterPeriod).order));
      candidates.sort((a, b) => periodInfo(b.period).order - periodInfo(a.period).order);
      const latest = candidates[0];
      if (!latest) alerts.push({
        id: `unavailable:${trigger.id}`, type: "evidence-missing", message: `No published observed ${trigger.metricKey} value is available${trigger.afterPeriod ? ` after ${trigger.afterPeriod}` : ""}. This trigger is waiting for comparable data.`, evidenceIds: [], triggerId: trigger.id,
      });
      if (latest && operators[trigger.operator](latest.value, trigger.threshold)) alerts.push({
        id: `threshold:${trigger.id}:${latest.id}`, type: "threshold", triggerId: trigger.id,
        message: `${latest.claim}: ${latest.value} ${latest.unit} meets ${trigger.operator} ${trigger.threshold} ${trigger.unit}. Review the thesis; this is not a causal conclusion.`, evidenceIds: [latest.id],
      });
    }
  }
  return {
    ...thesis, alerts,
    dependencies: {
      groups: [...groups].map(([group, evidenceIds]) => ({ group, evidenceIds })),
      sharedSources: [...sourceGroups].filter(([, ids]) => ids.length > 1).map(([sourceId, evidenceIds]) => ({ sourceId, evidenceIds })),
      note: "Dependency groups are analyst annotations. Shared sources may contain independent claims; repeated or correlated claims do not count as additional independent confirmation. No confidence probability is calculated.",
    },
  };
}

export function researchTemplates(evidence) {
  const exists = new Set(evidence.map((e) => e.id));
  const links = (rows) => rows.filter(([id]) => exists.has(id)).map(([evidenceId, stance, note]) => ({ evidenceId, stance, note, dependencyGroup: "" }));
  const base = { status: "draft", dueAt: null, scenarioId: null, triggers: [] };
  return [
    {
      id: "cgm-attachment", label: "CGM attachment and recurring revenue",
      caveat: "A higher attachment rate is consistent with greater CGM use, but pricing, sensor mix, churn and the extra week can also affect revenue. This is a proposed research question, not a validated conclusion.",
      input: { ...base, title: "Does CGM attachment sustain recurring revenue?", driver: "attachment",
        statement: "Test whether the reported increase in CGM attachment supports recurring revenue after accounting for price, product mix and the extra week.",
        falsification: "Revisit if subsequent comparable quarters show attachment or CGM revenue weakening, or if disclosed price/mix explains the change without greater recurring use.",
        evidenceLinks: links([["metric:Q4 FY26:attachment", "context", "Earlier reported attachment."], ["metric:Q1 FY27:attachment", "supports", "Reported attachment is consistent with the hypothesis; it does not establish causation."], ["metric:Q1 FY27:cgmRevenue", "context", "Revenue also depends on price, mix and fiscal weeks."]]),
        tasks: [{ id: "mix", text: "Separate price, sensor mix and 14-week effects from adoption in the next disclosure.", status: "open" }],
      },
    },
    {
      id: "coverage-new-patients", label: "Coverage access and new patients",
      caveat: "The coverage announcement establishes access, not realized uptake or payer-specific sales. Published pump shipments do not identify Medicare conversion.",
      input: { ...base, title: "Does expanded coverage translate into new patients?", driver: "new-patients",
        statement: "Investigate whether expanded Medicare access leads to sustained new-patient starts once the product launch and fiscal calendar are accounted for.",
        falsification: "Revisit if comparable new-patient starts fail to improve, or payer/channel evidence shows access does not translate into completed starts.",
        evidenceLinks: links([["event:coverage", "supports", "Access announcement only; realized patient conversion remains unmeasured."], ["metric:Q1 FY27:nps", "context", "Company-wide starts, not a Medicare cohort."], ["event:launch", "context", "Launch timing may confound attribution."]]),
        tasks: [{ id: "payer", text: "Find disclosed payer mix or completed patient starts attributable to expanded access.", status: "open" }],
      },
    },
    {
      id: "transition-costs", label: "Transition costs and operating margin",
      caveat: "Reported transition costs are not a committed savings forecast. Exit timing, replacement costs and recurring operating costs need separate evidence.",
      input: { ...base, title: "Will transition-cost reductions improve operating margin?", driver: "costs",
        statement: "Test whether lower transition-service costs translate into retained operating savings after replacement systems and standalone costs.",
        falsification: "Revisit if replacement or recurring costs absorb the reduction, transition costs persist beyond disclosed milestones, or comparable operating margins fail to improve.",
        evidenceLinks: links([["metric:Q1 FY27:transitionCosts", "context", "Reported starting cost pool; not guaranteed removable savings."], ["metric:Q1 FY27:adjustedEbitda", "context", "Adjusted EBITDA is affected by factors beyond transition costs."]]),
        tasks: [{ id: "replacement", text: "Track disclosed TSA exit milestones, replacement costs and comparable margin outcomes.", status: "open" }],
      },
    },
  ];
}
