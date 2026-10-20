import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  ArrowSquareOut,
  Check,
  DownloadSimple,
  Plus,
  Trash,
} from "@phosphor-icons/react";
import "./research.css";

const API = "/api/minimed/research";
const DRAFT_KEY = "minimed.research.draft.v1";
const CHANGE_KEY = "minimed.research.changed.v1";
const DRIVERS = [
  ["attachment", "CGM attachment"],
  ["new-patients", "New patients"],
  ["costs", "Costs & margins"],
  ["competition", "Competition"],
  ["other", "Other business driver"],
];
const STANCES = [
  ["supports", "Supports"],
  ["counters", "Counters"],
  ["context", "Context only"],
];
const EMPTY = {
  title: "",
  statement: "",
  driver: "attachment",
  status: "draft",
  falsification: "",
  dueAt: "",
  scenarioId: "",
  evidenceLinks: [],
  tasks: [],
  triggers: [],
};

function editable(thesis) {
  return {
    ...EMPTY,
    ...Object.fromEntries(
      Object.keys(EMPTY).map((key) => [key, thesis[key] ?? EMPTY[key]]),
    ),
  };
}
function restoreDraft() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    if (saved?.draft && Array.isArray(saved.draft.evidenceLinks)) return saved;
  } catch { /* Browser storage may be unavailable. */ }
  return null;
}
function rememberChange() {
  try { localStorage.setItem(CHANGE_KEY, String(Date.now())); } catch { /* Optional cross-tab signal. */ }
}
async function request(path = "", method = "GET", body, signal) {
  const response = await fetch(`${API}${path}`, {
    method,
    signal,
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error("The research server is unavailable. Retry when the local server is running.");
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || `The request failed (${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return result;
}
function showDate(value) {
  return value ? new Date(value).toLocaleDateString("en-US", {
    year: "numeric", month: "short", day: "numeric", timeZone: "UTC",
  }) : "No review date";
}
function metricValue(value, unit) {
  if (!Number.isFinite(value)) return "Not available";
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit === "%" ? "%" : ` ${unit || ""}`}`;
}
function alertLabel(type) {
  return ({
    "review-due": "Review due",
    "evidence-changed": "Source changed",
    "evidence-missing": "Source missing",
    "new-evidence": "New evidence",
    threshold: "Threshold crossed",
  })[type] || "Review requested";
}
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

function SourceReference({ evidence, onSource }) {
  const url = safeUrl(evidence?.url);
  return (
    <div className="mm-rw-source">
      <span>{evidence?.classification || "Evidence"}</span>
      <span>{evidence?.publishedAt ? showDate(evidence.publishedAt) : "Publication date unavailable"}</span>
      {url && <a href={url} target="_blank" rel="noreferrer">Original source <ArrowSquareOut size={12} /></a>}
      {evidence && onSource && <button type="button" onClick={() => onSource({
        title: evidence.claim,
        description: evidence.excerpt,
        excerpt: evidence.excerpt,
        classification: evidence.classification,
        source: evidence.sourceId,
        url: evidence.url,
      })}>Details</button>}
    </div>
  );
}

export function ThesisWorkspace({ data, scenarios = [], onSource, onScenario }) {
  const [restored] = useState(restoreDraft);
  const [workspace, setWorkspace] = useState(null);
  const [selectedId, setSelectedId] = useState(restored?.selectedId || null);
  const [revision, setRevision] = useState(restored?.revision || null);
  const [draft, setDraft] = useState(restored?.draft || null);
  const [dirty, setDirty] = useState(Boolean(restored?.draft));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(restored?.draft ? "Your unsaved draft has been restored in this browser tab." : "");
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState(null);
  const [evidenceQuery, setEvidenceQuery] = useState("");
  const [evidenceKind, setEvidenceKind] = useState("all");
  const [showArchived, setShowArchived] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const live = useRef({ dirty, selectedId, draft, revision });
  const form = useRef(null);
  const latestRequest = useRef(0);
  const firstLoaded = useRef(false);

  useEffect(() => { live.current = { dirty, selectedId, draft, revision }; }, [dirty, selectedId, draft, revision]);

  const select = useCallback((item) => {
    setSelectedId(item?.id || null);
    setRevision(item?.revision || null);
    setDraft(item ? editable(item) : null);
    setDirty(false);
    setConflict(false);
    setError("");
    setPickerOpen(false);
  }, []);

  const refresh = useCallback(async ({ quiet = false, signal } = {}) => {
    const requestNumber = ++latestRequest.current;
    if (!quiet) setLoading(true);
    try {
      const result = await request("", "GET", undefined, signal);
      if (requestNumber !== latestRequest.current) return;
      setWorkspace(result);
      const current = live.current;
      const selected = result.theses.find((item) => item.id === current.selectedId);
      if (current.dirty) {
        if (selected && selected.revision !== current.revision) setConflict(true);
        if (!quiet) setNotice("Sources and saved theses refreshed. Your unsaved edits are preserved.");
      } else if (selected) {
        select(selected);
      } else if (!firstLoaded.current && !current.draft) {
        select(result.theses.find((item) => item.status !== "archived") || null);
      }
      firstLoaded.current = true;
      if (!quiet) setError("");
    } catch (err) {
      if (err.name !== "AbortError" && requestNumber === latestRequest.current) setError(err.message);
    } finally {
      if (requestNumber === latestRequest.current) setLoading(false);
    }
  }, [select]);

  useEffect(() => {
    const controller = new AbortController();
    refresh({ signal: controller.signal });
    return () => controller.abort();
  }, [refresh, data?.version]);

  useEffect(() => {
    const onFocus = () => refresh({ quiet: true });
    const onStorage = (event) => { if (event.key === CHANGE_KEY) refresh({ quiet: true }); };
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    const timer = setInterval(() => refresh({ quiet: true }), 30000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  useEffect(() => {
    try {
      if (dirty && draft) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ selectedId, revision, draft }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch { /* Saving to the server remains available if browser storage is disabled. */ }
    const onUnload = (event) => {
      if (dirty) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [dirty, draft, selectedId, revision]);

  const change = (key, value) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setNotice("");
  };
  const perform = (action) => {
    setPending(null);
    setNotice("");
    if (action.type === "select") select(action.item);
    if (action.type === "new") {
      setSelectedId(null);
      setRevision(null);
      setDraft(editable(action.input || EMPTY));
      setDirty(true);
      setConflict(false);
      setError("");
      setPickerOpen(false);
      if (action.caveat) setNotice(action.caveat);
    }
  };
  const choose = (action) => { if (dirty) setPending(action); else perform(action); };

  const save = async ({ acknowledgeEvidence = false, status, next } = {}) => {
    if (!draft || !form.current?.reportValidity()) return false;
    const invalidTrigger = draft.triggers.find((trigger) =>
      trigger.threshold === "" || !Number.isFinite(Number(trigger.threshold)),
    );
    if (invalidTrigger) { setError("Enter a numeric threshold for every review trigger."); return false; }
    setSaving(true);
    setError("");
    try {
      const body = {
        ...draft,
        status: status || draft.status,
        dueAt: draft.dueAt || null,
        scenarioId: draft.scenarioId || null,
        triggers: draft.triggers.map((trigger) => ({ ...trigger, threshold: Number(trigger.threshold), afterPeriod: trigger.afterPeriod || null })),
        ...(selectedId ? { revision, acknowledgeEvidence } : {}),
      };
      const saved = await request(selectedId ? `/theses/${encodeURIComponent(selectedId)}` : "/theses", selectedId ? "PUT" : "POST", body);
      // Invalidate reads started before this save so that an older response cannot replace it.
      latestRequest.current += 1;
      setWorkspace((current) => ({ ...current, theses: [saved, ...(current?.theses || []).filter((item) => item.id !== saved.id)] }));
      select(saved);
      live.current = { dirty: false, selectedId: saved.id, draft: editable(saved), revision: saved.revision };
      setNotice(acknowledgeEvidence ? "Saved. Current evidence has been marked as reviewed. Date and threshold alerts remain until their conditions change." : `Saved revision ${saved.revision}.`);
      rememberChange();
      if (next) perform(next);
      return true;
    } catch (err) {
      if (err.status === 409) setConflict(true);
      setError(err.message);
      return false;
    } finally { setSaving(false); }
  };

  const theses = workspace?.theses || [];
  const selected = theses.find((item) => item.id === selectedId);
  const catalog = workspace?.evidence || [];
  const evidenceById = new Map(catalog.map((item) => [item.id, item]));
  const triggerMetrics = workspace?.triggerMetrics || [];
  const alerts = theses.flatMap((thesis) => (thesis.alerts || []).map((alert) => ({ ...alert, thesis })));
  const linkedIds = new Set((draft?.evidenceLinks || []).map((link) => link.evidenceId));
  const query = evidenceQuery.trim().toLowerCase();
  const matchingEvidence = catalog.filter((item) =>
    !linkedIds.has(item.id) && (evidenceKind === "all" || item.kind === evidenceKind) &&
    (!query || `${item.claim} ${item.period || ""} ${item.sourceId} ${item.excerpt}`.toLowerCase().includes(query)),
  );
  const displayedEvidence = matchingEvidence.slice(0, 30);
  const linkedScenario = scenarios.find((scenario) => scenario.id === draft?.scenarioId);
  const dependencies = selected?.dependencies;
  const updateLink = (index, patch) => change("evidenceLinks", draft.evidenceLinks.map((link, i) => i === index ? { ...link, ...patch } : link));
  const updateTask = (index, patch) => change("tasks", draft.tasks.map((task, i) => i === index ? { ...task, ...patch } : task));
  const updateTrigger = (index, patch) => change("triggers", draft.triggers.map((trigger, i) => i === index ? { ...trigger, ...patch } : trigger));

  return (
    <div className="mm-page-stack mm-research-workspace">
      <div className="mm-section-intro">
        <div><p className="mm-eyebrow">HYPOTHESIS → EVIDENCE → REVIEW</p><h1>Research workspace</h1><p>State the investment question, test it against sources, and keep track of what would change your view.</p></div>
        <div className="mm-rw-actions">
          <a className="mm-secondary mm-rw-export" href={`${API}/export`} download><DownloadSimple size={16} /> Export research</a>
          <button type="button" className="mm-secondary" disabled={loading || saving} onClick={() => refresh()}><ArrowClockwise size={16} /> {loading ? "Refreshing…" : "Refresh research"}</button>
        </div>
      </div>
      {error && <div className="mm-rw-message mm-rw-error" role="alert"><strong>Could not complete the request.</strong> {error}<button type="button" onClick={() => refresh()} disabled={loading || saving}>Retry loading</button></div>}
      {notice && <div className="mm-rw-message" role="status">{notice}</div>}
      {!workspace && loading && <section className="mm-panel mm-rw-empty" aria-live="polite"><p>Loading research and source evidence…</p></section>}
      {workspace && <>
        <div className="mm-rw-overview">
          <div><span>Active theses</span><strong>{theses.filter((thesis) => thesis.status === "active").length}</strong></div>
          <div><span>Review signals</span><strong>{alerts.length}</strong><small>Prompts for an analyst review</small></div>
          <div><span>Workspace checked (UTC)</span><strong>{showDate(workspace.asOf)}</strong><small>Sources collected {showDate(data.retrievedAt)} · Model {workspace.modelVersion}</small></div>
        </div>
        {alerts.length > 0 && <details className="mm-rw-alert-list" open={alerts.length <= 3}>
          <summary>{alerts.length} signal{alerts.length === 1 ? "" : "s"} to review <span>These do not confirm or reject a thesis automatically.</span></summary>
          <div>{alerts.slice(0, 15).map((alert) => <button type="button" key={`${alert.thesis.id}:${alert.id}`} onClick={() => choose({ type: "select", item: alert.thesis })}><span className="mm-rw-label">{alertLabel(alert.type)}</span><strong>{alert.thesis.title}</strong><span>{alert.message}</span><ArrowRight size={16} /></button>)}</div>
          {alerts.length > 15 && <p className="mm-fine">Showing the first 15 signals. Select a thesis to see all of its signals.</p>}
        </details>}
        <div className="mm-rw-layout">
          <aside className="mm-panel mm-rw-sidebar" aria-label="Research theses">
            <div className="mm-rw-sidebar-head"><h2>Your theses</h2><button type="button" className="mm-secondary" onClick={() => choose({ type: "new" })} disabled={saving}><Plus size={15} /> New</button></div>
            <label className="mm-rw-check"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Show archived</label>
            <div className="mm-rw-thesis-list">
              {theses.filter((thesis) => showArchived || thesis.status !== "archived").map((thesis) => <button type="button" key={thesis.id} className={selectedId === thesis.id ? "selected" : ""} aria-pressed={selectedId === thesis.id} onClick={() => { if (selectedId !== thesis.id) choose({ type: "select", item: thesis }); }} disabled={saving}>
                <span className={`mm-rw-status ${thesis.status}`}>{thesis.status}</span><strong>{thesis.title}</strong><span>{DRIVERS.find(([key]) => key === thesis.driver)?.[1]}</span><small>{thesis.alerts?.length ? `${thesis.alerts.length} review signal${thesis.alerts.length === 1 ? "" : "s"} · ` : ""}{showDate(thesis.dueAt)}</small>
              </button>)}
              {!theses.some((thesis) => showArchived || thesis.status !== "archived") && <p className="mm-rw-list-empty">No theses yet. Start with your own question or use one of the suggested drafts.</p>}
            </div>
            <details className="mm-rw-templates" open={!theses.length}>
              <summary>Suggested starting points</summary><p>Unverified hypotheses. Add your reasoning before activating.</p>
              {(workspace.templates || []).map((template) => <button type="button" key={template.id} onClick={() => choose({ type: "new", input: template.input, caveat: template.caveat })} disabled={saving}><Plus size={14} /><span>{template.label}</span></button>)}
            </details>
          </aside>
          <div className="mm-rw-editor">
            {pending && <div className="mm-rw-confirm" role="alert"><strong>You have unsaved changes.</strong><p>Save this draft or discard its edits before switching.</p><div className="mm-rw-actions"><button type="button" className="mm-primary" disabled={saving || conflict} onClick={() => save({ next: pending })}>Save & continue</button><button type="button" className="mm-secondary" disabled={saving} onClick={() => perform(pending)}>Discard & continue</button><button type="button" className="mm-secondary" onClick={() => setPending(null)}>Keep editing</button></div></div>}
            {conflict && <div className="mm-rw-confirm" role="alert"><strong>A newer revision was saved elsewhere.</strong><p>Your edits are kept here. Load the saved revision to compare, or keep your edits as a separate new draft.</p><div className="mm-rw-actions"><button type="button" className="mm-secondary" onClick={() => { const current = theses.find((item) => item.id === selectedId); if (current) choose({ type: "select", item: current }); }}>Load saved revision</button><button type="button" className="mm-secondary" onClick={() => { setSelectedId(null); setRevision(null); setConflict(false); setDirty(true); setError(""); setNotice("Your edits are now a new draft. Save to create a separate thesis."); }}>Keep as new draft</button></div></div>}
            {!draft ? <section className="mm-panel mm-rw-empty"><p className="mm-eyebrow">START WITH A QUESTION</p><h2>What would change your view?</h2><p>A thesis connects a business driver to supporting and conflicting evidence. Set a review date and the observations that would make you reconsider.</p><button type="button" className="mm-primary" onClick={() => choose({ type: "new" })}><Plus size={16} /> Write a thesis</button></section> : <form ref={form} onSubmit={(event) => { event.preventDefault(); save(); }}>
              <fieldset className="mm-rw-form-fields" disabled={saving}>
                <section className="mm-panel">
                  <div className="mm-panel-head"><div><p className="mm-eyebrow">01 / THE INVESTMENT QUESTION</p><h2>{selectedId ? "Edit thesis" : "New thesis"}</h2></div><span className="mm-rw-save-state">{dirty ? "Unsaved changes" : `Saved · revision ${revision}`}</span></div>
                  <div className="mm-rw-fields">
                    <label>Thesis title<input value={draft.title} onChange={(event) => change("title", event.target.value)} maxLength={120} required placeholder="e.g. CGM attachment can improve recurring revenue" /></label>
                    <label>What do you believe, and why?<textarea value={draft.statement} onChange={(event) => change("statement", event.target.value)} maxLength={2000} rows={4} required placeholder="Describe the driver, expected direction, and the evidence you need." /></label>
                    <div className="mm-rw-grid-three">
                      <label>Business driver<select value={draft.driver} onChange={(event) => change("driver", event.target.value)}>{DRIVERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                      <label>Status<select value={draft.status} onChange={(event) => change("status", event.target.value)}><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select></label>
                      <label>Review date (UTC)<input type="date" value={draft.dueAt || ""} onChange={(event) => change("dueAt", event.target.value)} /></label>
                    </div>
                    <label>What would disprove or change this view?<textarea value={draft.falsification} onChange={(event) => change("falsification", event.target.value)} maxLength={2000} rows={3} required={draft.status === "active"} placeholder="Name a measurable condition and how you would investigate it." /><small>Required for an active thesis. A crossed threshold requests review; it does not settle the investment question.</small></label>
                  </div>
                </section>

                {selected?.alerts?.length > 0 && <section className="mm-rw-thesis-alerts" aria-label="Review signals for this thesis"><h3>Review this thesis</h3>{selected.alerts.map((alert) => <div key={alert.id}><span className="mm-rw-label">{alertLabel(alert.type)}</span><p>{alert.message}</p></div>)}<p className="mm-fine">Signals reflect the saved thesis and current sources. Save changes to re-evaluate them.</p></section>}

                <section className="mm-panel">
                  <div className="mm-panel-head"><div><p className="mm-eyebrow">02 / EVIDENCE FOR & AGAINST</p><h2>Build the case <span className="mm-rw-count">{draft.evidenceLinks.length}/30</span></h2></div><button type="button" className="mm-secondary" aria-expanded={pickerOpen} onClick={() => setPickerOpen(!pickerOpen)}><Plus size={15} /> Link evidence</button></div>
                  <p className="mm-fine">Label how each source relates to this thesis. A source can support distinct claims; repeated claims do not become independent evidence.</p>
                  {draft.evidenceLinks.length === 0 && <p className="mm-rw-placeholder">No evidence linked. Include counter-evidence as well as observations that support the view.</p>}
                  <div className="mm-rw-linked-evidence">{draft.evidenceLinks.map((link, index) => {
                    const evidence = evidenceById.get(link.evidenceId);
                    return <article key={link.evidenceId} className={`mm-rw-evidence-card ${link.stance}`}>
                      <div className="mm-rw-card-title"><div><strong>{evidence?.claim || "Evidence no longer in the current catalogue"}</strong><span>{evidence?.period}{Number.isFinite(evidence?.value) ? ` · ${metricValue(evidence.value, evidence.unit)}` : ""}</span></div><button type="button" className="mm-rw-icon-button" aria-label={`Remove ${evidence?.claim || "missing evidence"}`} onClick={() => change("evidenceLinks", draft.evidenceLinks.filter((_, i) => i !== index))}><Trash size={15} /></button></div>
                      <SourceReference evidence={evidence} onSource={onSource} />
                      {evidence?.excerpt && <details className="mm-rw-excerpt"><summary>Source excerpt</summary><p>{evidence.excerpt}</p></details>}
                      {evidence?.sourceStatus && evidence.sourceStatus !== "ok" && <p className="mm-rw-warning">Source status: {evidence.sourceStatus}. Check the original before relying on this observation.</p>}
                      <div className="mm-rw-grid-two"><label>Relation to thesis<select value={link.stance} onChange={(event) => updateLink(index, { stance: event.target.value })}>{STANCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Related claim group (optional)<input maxLength={80} value={link.dependencyGroup || ""} onChange={(event) => updateLink(index, { dependencyGroup: event.target.value })} placeholder="e.g. Q1 adoption disclosure" /></label></div>
                      <label>Why does this matter?<textarea rows={2} value={link.note || ""} maxLength={500} onChange={(event) => updateLink(index, { note: event.target.value })} placeholder="Explain the connection or limitation." /></label>
                    </article>;
                  })}</div>
                  {pickerOpen && <div className="mm-rw-picker">
                    <div className="mm-rw-grid-two"><label>Search available evidence<input type="search" value={evidenceQuery} onChange={(event) => setEvidenceQuery(event.target.value)} placeholder="Revenue, attachment, Insulet…" /></label><label>Evidence type<select value={evidenceKind} onChange={(event) => setEvidenceKind(event.target.value)}><option value="all">All sources</option><option value="metric">Reported metrics</option><option value="event">Product & regulatory events</option><option value="peer">Peer context</option><option value="filing">Unreviewed SEC filings</option></select></label></div>
                    <div className="mm-rw-picker-results">{displayedEvidence.map((evidence) => <div className="mm-rw-picker-row" key={evidence.id}><div><strong>{evidence.claim}</strong><p>{evidence.period}{Number.isFinite(evidence.value) ? ` · ${metricValue(evidence.value, evidence.unit)}` : ""}</p><SourceReference evidence={evidence} onSource={onSource} /></div><button type="button" className="mm-secondary" disabled={draft.evidenceLinks.length >= 30} onClick={() => change("evidenceLinks", [...draft.evidenceLinks, { evidenceId: evidence.id, stance: "context", note: "", dependencyGroup: "" }])}><Plus size={14} /> Link</button></div>)}</div>
                    {!matchingEvidence.length && <p className="mm-rw-placeholder">No unlinked evidence matches this search.</p>}
                    {matchingEvidence.length > 30 && <p className="mm-fine">Showing 30 of {matchingEvidence.length} matches. Narrow your search to find a specific observation.</p>}
                  </div>}
                  <details className="mm-rw-dependencies"><summary>Check evidence dependence</summary><p>Use the same claim group for observations that repeat or closely depend on one another. Grouping is an analyst judgment; it does not apply a numerical weight or confidence score.</p>{dirty && <p className="mm-rw-warning">Saved relationship checks appear below. Save to include your changes.</p>}{dependencies?.sharedSources?.length > 0 && <div><strong>Shared original sources</strong><ul>{dependencies.sharedSources.map((group) => <li key={group.sourceId}>{group.evidenceIds.length} linked observations share {group.sourceId}. Check whether they support separate claims.</li>)}</ul></div>}{dependencies?.groups?.length > 0 && <div><strong>Your related claim groups</strong><ul>{dependencies.groups.map((group) => <li key={group.group}>{group.group}: {group.evidenceIds.length} linked observations</li>)}</ul></div>}{!dependencies?.groups?.length && !dependencies?.sharedSources?.length && <p>No shared-source or manually grouped links in the saved thesis.</p>}</details>
                  {selectedId && <div className="mm-rw-review-evidence"><p>Last evidence review: {selected?.evidenceBaseline?.reviewedAt ? showDate(selected.evidenceBaseline.reviewedAt) : "Not recorded"}</p><button type="button" className="mm-secondary" disabled={saving || conflict} onClick={() => save({ acknowledgeEvidence: true })}><Check size={15} /> Mark current evidence reviewed</button></div>}
                </section>

                <section className="mm-panel">
                  <div className="mm-panel-head"><div><p className="mm-eyebrow">03 / WHEN TO RECONSIDER</p><h2>Observation thresholds</h2></div><button type="button" className="mm-secondary" disabled={draft.triggers.length >= 10 || !triggerMetrics.length} onClick={() => { const metric = triggerMetrics[0]; change("triggers", [...draft.triggers, { id: crypto.randomUUID(), metricKey: metric.key, operator: "lt", threshold: "", unit: metric.unit, afterPeriod: metric.latestPeriod || "" }]); }}><Plus size={15} /> Add trigger</button></div>
                  <p className="mm-fine">Compare reported observations in their stated units. These thresholds do not change the forecast. Data is checked when sources refresh and while you review this workspace.</p>
                  {!draft.triggers.length && <p className="mm-rw-placeholder">No numerical triggers yet. Your written falsification condition can still guide a review.</p>}
                  <div className="mm-rw-trigger-list">{draft.triggers.map((trigger, index) => {
                    const metric = triggerMetrics.find((item) => item.key === trigger.metricKey);
                    return <div className="mm-rw-trigger" key={trigger.id}>
                      <div className="mm-rw-trigger-fields"><label>Reported metric<select value={trigger.metricKey} onChange={(event) => { const nextMetric = triggerMetrics.find((item) => item.key === event.target.value); updateTrigger(index, { metricKey: nextMetric.key, unit: nextMetric.unit, afterPeriod: nextMetric.latestPeriod || "" }); }}>{!metric && <option value={trigger.metricKey}>Metric unavailable ({trigger.unit})</option>}{triggerMetrics.map((item) => <option key={item.key} value={item.key}>{item.label} · {item.periodType} · {item.unit}</option>)}</select></label><label>Review when<select value={trigger.operator} onChange={(event) => updateTrigger(index, { operator: event.target.value })}><option value="lt">Below (&lt;)</option><option value="lte">At or below (≤)</option><option value="gt">Above (&gt;)</option><option value="gte">At or above (≥)</option></select></label><label>Threshold ({trigger.unit})<input type="number" step="any" required value={trigger.threshold} onChange={(event) => updateTrigger(index, { threshold: event.target.value })} /></label><button type="button" className="mm-rw-icon-button" aria-label={`Remove trigger ${index + 1}`} onClick={() => change("triggers", draft.triggers.filter((_, i) => i !== index))}><Trash size={15} /></button></div>
                      <div className="mm-rw-grid-two"><label>Evaluate periods after (optional)<input value={trigger.afterPeriod || ""} onChange={(event) => updateTrigger(index, { afterPeriod: event.target.value })} placeholder={metric?.periodType === "annual" ? "FY26" : "Q1 FY27"} pattern={metric?.periodType === "annual" ? "FY[0-9]{2}" : "Q[1-4] FY[0-9]{2}"} /><small>Leave blank to include the latest observation.</small></label><p className="mm-rw-latest"><span>Latest available</span><strong>{metric ? metricValue(metric.latestValue, metric.unit) : "Metric unavailable"}</strong><span>{metric?.latestPeriod || "No reported period"}</span></p></div>
                    </div>;
                  })}</div>
                </section>

                <section className="mm-panel">
                  <div className="mm-panel-head"><div><p className="mm-eyebrow">04 / NEXT RESEARCH STEPS</p><h2>Investigation checklist</h2></div><button type="button" className="mm-secondary" disabled={draft.tasks.length >= 20} onClick={() => change("tasks", [...draft.tasks, { id: crypto.randomUUID(), text: "", status: "open" }])}><Plus size={15} /> Add task</button></div>
                  {!draft.tasks.length && <p className="mm-rw-placeholder">Add the work needed to test this view: check a filing, compare a competitor, or resolve conflicting evidence.</p>}
                  <div className="mm-rw-tasks">{draft.tasks.map((task, index) => <div key={task.id} className={task.status === "done" ? "done" : ""}><input type="checkbox" aria-label={`Mark research task ${index + 1} complete`} checked={task.status === "done"} onChange={(event) => updateTask(index, { status: event.target.checked ? "done" : "open" })} /><input aria-label={`Research task ${index + 1}`} value={task.text} maxLength={500} required onChange={(event) => updateTask(index, { text: event.target.value })} placeholder="What needs to be checked?" /><button type="button" className="mm-rw-icon-button" aria-label={`Remove research task ${index + 1}`} onClick={() => change("tasks", draft.tasks.filter((_, i) => i !== index))}><Trash size={15} /></button></div>)}</div>
                </section>

                <section className="mm-panel">
                  <div className="mm-panel-head"><div><p className="mm-eyebrow">05 / PUT THE VIEW INTO NUMBERS</p><h2>Linked scenario</h2></div></div>
                  <label>Saved simulation<select value={draft.scenarioId || ""} onChange={(event) => change("scenarioId", event.target.value)}><option value="">No scenario linked</option>{draft.scenarioId && !linkedScenario && <option value={draft.scenarioId}>Linked scenario unavailable</option>}{scenarios.map((scenario) => <option key={scenario.id} value={scenario.id}>{scenario.name} · {showDate(scenario.createdAt)}</option>)}</select></label>
                  <p className="mm-fine">A scenario records the financial consequences of assumptions. Linking it does not verify the thesis or change the reference forecast.</p>
                  {onScenario && <button type="button" className="mm-rw-text-button" onClick={() => onScenario(linkedScenario || undefined)}>{linkedScenario ? "Open linked scenario" : "Open scenario lab"}<ArrowRight size={15} /></button>}
                </section>
              </fieldset>
              <div className="mm-rw-save-bar"><div><strong>{dirty ? "Changes are not yet saved" : "Research is saved"}</strong><span>{selectedId ? `Revision ${revision} · ${showDate(selected?.updatedAt)}` : "This draft stays in this browser tab until you save it."}</span></div><div className="mm-rw-actions">{selectedId && draft.status !== "archived" && <button type="button" className="mm-secondary" disabled={saving || conflict} onClick={() => save({ status: "archived" })}>Archive thesis</button>}<button type="submit" className="mm-primary" disabled={saving || conflict}><Check size={16} />{saving ? "Saving…" : "Save thesis"}</button></div></div>
            </form>}
          </div>
        </div>
      </>}
    </div>
  );
}
