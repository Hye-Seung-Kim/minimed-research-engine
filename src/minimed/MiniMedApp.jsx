import { FilingReview } from "./FilingReview.jsx";
import { BacktestReport } from "./ReliabilityPanel.jsx";
import { ThesisWorkspace } from "./ThesisWorkspace.jsx";
import { AnalysisDashboard, ForecastBoard } from "./ResearchDashboard.jsx";
import { useEffect, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  ArrowSquareOut,
  ChartLineUp,
  Check,
  CheckCircle,
  Database,
  DownloadSimple,
  Flask,
  GitBranch,
  Info,
  Play,
  Plus,
  SlidersHorizontal,
  Stack,
  X,
} from "@phosphor-icons/react";
import { DEFAULT_INPUT, PARAMETERS, MODEL_VERSION } from "../../shared/minimed/model.js";
import { FORECAST_POLICY_VERSION } from "../../shared/minimed/policy.js";
import { runtimeMismatch, currentValidation } from "../../shared/minimed/runtime.js";
import { Attribution, Distribution, FanChart } from "./charts.jsx";
import "./minimed.css";

const API = "/api/minimed";
async function request(path, method = "GET", body) {
  const options = { method };
  if (body !== undefined && method !== "GET") {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(API + path, options);
  const type = response.headers.get("content-type");
  if (!type?.includes("application/json"))
    throw new Error(
      "MiniMed server is unavailable. Start with npm run dev:minimed.",
    );
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
const usd = (value, decimals = 0) =>
  `$${value.toLocaleString("en-US", { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}m`;
const pct = (value) => `${value.toFixed(1)}%`;
const date = (value) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
const tabs = [
  ["analysis", "Analysis dashboard", ChartLineUp],
  ["forecast", "Forecast", GitBranch],
  ["research", "Research workspace", Flask],
  ["simulate", "Scenario lab", ChartLineUp],
  ["evidence", "Evidence room", Database],
  ["events", "Product timeline", GitBranch],
  ["validation", "Model validation", Flask],
  ["scenarios", "Saved scenarios", Stack],
];

function Badge({ children, type = "Observed" }) {
  return (
    <span className={`mm-badge ${type.toLowerCase()}`}>{children || type}</span>
  );
}
function Panel({ title, eyebrow, aside, children, className = "" }) {
  return (
    <section className={`mm-panel ${className}`}>
      <div className="mm-panel-head">
        <div>
          {eyebrow && <p className="mm-eyebrow">{eyebrow}</p>}
          <h2>{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
function SourceLink({ metric, onOpen, children }) {
  return (
    <button className="mm-source-link" onClick={() => onOpen(metric)}>
      {children}
      <ArrowSquareOut size={12} />
    </button>
  );
}

function Control({ name, value, onChange, onOpen }) {
  const spec = PARAMETERS[name];
  return (
    <div className="mm-control">
      <div className="mm-control-top">
        <label htmlFor={`mm-${name}`}>{spec.label}</label>
        <output htmlFor={`mm-${name}`}>
          {value}
          {spec.unit.startsWith("%") ? "%" : spec.unit === "ppt" ? "pp" : ""}
        </output>
      </div>
      <input
        id={`mm-${name}`}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        onChange={(e) => onChange(name, Number(e.target.value))}
      />
      <div className="mm-control-note">
        <span>{spec.unit}</span>
        <button
          onClick={() =>
            onOpen({
              title: spec.label,
              description: spec.description,
              source: spec.source,
              classification: "Assumed",
            })
          }
        >
          Assumed <Info size={11} />
        </button>
      </div>
    </div>
  );
}

function Provenance({ item, data, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const metric =
    typeof item === "string" ? data.metrics.find((m) => m.id === item) : null;
  const source =
    typeof item === "string"
      ? data.sources.find((s) => s.id === item)
      : data.sources.find((s) => s.id === item.source);
  const resolved = metric || source || item;
  const linked = (item.sources || [item.source])
    .filter(Boolean)
    .map(
      (id) =>
        data.metrics.find((m) => m.id === id) ||
        data.sources.find((s) => s.id === id),
    )
    .filter(Boolean);
  return (
    <dialog
      ref={ref}
      className="mm-dialog"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mm-dialog-body">
        <button
          className="mm-close"
          onClick={onClose}
          aria-label="Close evidence"
        >
          <X size={22} />
        </button>
        <p className="mm-eyebrow">TRACE THE ASSUMPTION</p>
        <h2>
          {resolved.label ||
            resolved.name ||
            resolved.title ||
            "Model equation"}
        </h2>
        <Badge type={resolved.classification || "Derived"} />
        {metric && (
          <div className="mm-evidence-value">
            {metric.value.toLocaleString()} <small>{metric.unit}</small>
          </div>
        )}
        <p>{resolved.equation || resolved.description || resolved.note}</p>
        {metric && (
          <dl className="mm-definition">
            <dt>Period / geography</dt>
            <dd>
              {metric.period} · {metric.geography}
            </dd>
            <dt>Document published</dt>
            <dd>{metric.documentDate}</dd>
            <dt>Extraction</dt>
            <dd>{metric.extraction} · parser matched</dd>
          </dl>
        )}
        {resolved.excerpt && <blockquote>{resolved.excerpt}</blockquote>}
        {resolved.url && (
          <a
            className="mm-external"
            href={resolved.url}
            target="_blank"
            rel="noreferrer"
          >
            Open primary source <ArrowSquareOut size={15} />
          </a>
        )}
        {linked.map((s) => (
          <div className="mm-linked-source" key={s.id}>
            <h3>{s.label || s.name}</h3>
            {s.excerpt && <p>{s.excerpt}</p>}
            <a href={s.url} target="_blank" rel="noreferrer">
              View source <ArrowSquareOut size={13} />
            </a>
          </div>
        ))}
        {!metric && !source && (
          <p className="mm-fine">
            A modeled contribution is derived from explicit assumptions. It is
            not a company-reported decomposition.
          </p>
        )}
      </div>
    </dialog>
  );
}

function Evidence({
  data,
  health,
  onOpen,
  onRefresh,
  refreshing,
  onAI,
  annotations,
  aiBusy,
  onApproved,
}) {
  const [query, setQuery] = useState(""),
    [period, setPeriod] = useState("All periods");
  const metrics = data.metrics.filter(
    (m) =>
      (period === "All periods" || m.period === period) &&
      `${m.label} ${m.period}`.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <div className="mm-view-stack">
      <div className="mm-section-intro">
        <div>
          <p className="mm-eyebrow">EVERY INPUT HAS A TRAIL</p>
          <h1>Evidence room</h1>
          <p>
            Reported facts, auditable derivations, and assumptions stay
            distinguishable.
          </p>
        </div>
        <button
          className="mm-secondary"
          disabled={refreshing}
          onClick={onRefresh}
        >
          <ArrowClockwise size={16} />
          {refreshing ? "Fetching sources…" : "Refresh public data"}
        </button>
      </div>
      <div className="mm-source-grid">
        {["SEC filing", "Earnings", "FDA", "App Store"].map((kind) => {
          const sources = data.sources.filter((s) => s.kind === kind);
          return (
            <div className="mm-source-card" key={kind}>
              <Database size={20} />
              <h3>{kind}</h3>
              <span>{sources.length} public endpoints</span>
              <small>
                {sources.some((s) => s.status !== "ok")
                  ? "Cached · refresh needed"
                  : "Verified snapshot"}
              </small>
            </div>
          );
        })}
      </div>
      <Panel
        title="Quarterly & annual KPI panel"
        eyebrow={`${data.metrics.length} VERIFIED INPUTS`}
        aside={<Badge />}
      >
        <div className="mm-filters">
          <input
            aria-label="Search evidence"
            placeholder="Search metrics…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Filter period"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          >
            {["All periods", ...new Set(data.metrics.map((m) => m.period))].map(
              (p) => (
                <option key={p}>{p}</option>
              ),
            )}
          </select>
          <span>Annual and quarterly observations are kept separate.</span>
        </div>
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                <th>Period</th>
                <th>Value</th>
                <th>Unit</th>
                <th>Evidence</th>
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.id}>
                  <td>{m.label}</td>
                  <td>{m.period}</td>
                  <td className="mm-number">
                    {m.approximate ? "~" : ""}
                    {m.value.toLocaleString()}
                  </td>
                  <td>{m.unit}</td>
                  <td>
                    <SourceLink metric={m.id} onOpen={onOpen}>
                      {m.sourceId.toUpperCase()}
                    </SourceLink>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!metrics.length && <p className="mm-empty">No matching metrics.</p>}
        </div>
      </Panel>
      <Panel
        title="Product friction, in context"
        eyebrow="MINIMED FLEX · APP ID 6759810829"
        aside={<Badge type="Qualitative" />}
      >
        <p className="mm-description">
          {data.reviews.length} public reviews collected. This overlay does not
          change the sales forecast. Legacy MiniMed Mobile reviews are excluded.
        </p>
        <div className="mm-review-grid">
          {data.reviewSummary.categories.map((c) => (
            <div className="mm-review-stat" key={c.name}>
              <span>{c.name}</span>
              <strong>{c.share === null ? "—" : pct(c.share * 100)}</strong>
              <small>
                {c.count} low-rating mentions /{" "}
                {data.reviewSummary.currentCount} recent reviews
              </small>
              <em>
                {c.direction === "insufficient"
                  ? "Insufficient samples for trend"
                  : c.direction === "up"
                    ? "↑ More mentions"
                    : c.direction === "down"
                      ? "↓ Fewer mentions"
                      : "→ Stable"}
              </em>
            </div>
          ))}
        </div>
        <p className="mm-fine">
          30-day windows · Current n={data.reviewSummary.currentCount}, previous
          n={data.reviewSummary.previousCount} · Minimum n=
          {data.reviewSummary.minSample} per window. Categories can overlap.
          Keyword mentions require human review.
        </p>
        <details className="mm-review-details">
          <summary>Inspect sampled reviews</summary>
          {data.reviews.map((r) => (
            <article className="mm-review" key={r.id}>
              <div>
                <strong>{r.title}</strong>
                <small>
                  {r.rating}/5 · {date(r.date)} · v{r.version}
                </small>
              </div>
              <p>
                {r.text.slice(0, 220)}
                {r.text.length > 220 ? "…" : ""}
              </p>
              <span>{r.categories.join(" · ") || "No category match"}</span>
              <a href={r.url} target="_blank" rel="noreferrer">
                App Store <ArrowSquareOut size={12} />
              </a>
            </article>
          ))}
        </details>
      </Panel>
      <FilingReview data={data} health={health} onApproved={onApproved} />
      <Panel
        title="AI evidence annotations"
        eyebrow="OPTIONAL · HUMAN REVIEW REQUIRED"
        aside={
          <button
            className="mm-secondary"
            disabled={!health.aiConfigured || aiBusy}
            onClick={onAI}
          >
            {aiBusy ? "Annotating…" : "Annotate evidence"}
          </button>
        }
      >
        <p className="mm-description">
          {health.aiConfigured
            ? "Uses source excerpts to classify mechanisms. Annotations are drafts and never change forecast inputs."
            : "Local mode: deterministic extraction and keyword classification are active. Generative AI is not connected."}
        </p>
        {annotations?.annotations?.map((a, i) => (
          <div className="mm-annotation" key={`${a.id}-${i}`}>
            <Badge type="Qualitative">{a.category}</Badge>
            <p>{a.summary}</p>
            <small>
              Source: {a.id} · Confidence {(a.confidence * 100).toFixed(0)}% ·
              Review required
            </small>
          </div>
        ))}
      </Panel>
      <Panel title="Source ledger" eyebrow={`SNAPSHOT ${data.version}`}>
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th>Retrieved</th>
                <th>State</th>
                <th>Fingerprint</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((s) => (
                <tr key={s.id}>
                  <td>
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.name} <ArrowSquareOut size={12} />
                    </a>
                  </td>
                  <td>{date(s.retrievedAt)}</td>
                  <td>
                    {s.status === "ok" ? "Collected" : "Cached / stale"}
                    {s.error && <small>{s.error}</small>}
                  </td>
                  <td>
                    <code>{s.hash?.slice(0, 12)}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function Timeline({ data, onOpen }) {
  return (
    <div className="mm-view-stack">
      <div className="mm-section-intro">
        <div>
          <p className="mm-eyebrow">PRODUCT EVENTS, SEPARATELY MODELED</p>
          <h1>From clearance to conversion.</h1>
          <p>
            Regulatory permission, availability, coverage and sensor
            compatibility are distinct events.
          </p>
        </div>
      </div>
      <Panel title="Flex product cycle" eyebrow="2026 · UNITED STATES">
        <div className="mm-timeline">
          {data.events.map((e) => (
            <article key={e.id}>
              <div className="mm-time-date">
                {e.datePrecision === "quarter" ? "Q1 FY27" : date(e.date)}
                <span>{e.type}</span>
              </div>
              <div>
                <Badge />
                <h3>{e.label}</h3>
                <p>{e.excerpt}</p>
                {e.dateNote && <p className="mm-fine">{e.dateNote}</p>}
                <SourceLink metric={e.sourceId} onOpen={onOpen}>
                  Primary evidence
                </SourceLink>
              </div>
            </article>
          ))}
        </div>
      </Panel>
      <Panel title="How an event enters the model">
        <div className="mm-flow">
          {[
            "Announcement",
            "Purchase delay",
            "Commercial launch",
            "Deferred release",
            "Conversion & users",
          ].map((x, i) => (
            <div key={x}>
              <span>0{i + 1}</span>
              <strong>{x}</strong>
              {i < 4 && <ArrowRight size={18} />}
            </div>
          ))}
        </div>
        <p className="mm-description">
          The simulator starts after the reviewed operating baseline. The launch-delay control is a
          counterfactual, measured in quarters. Deferred purchases release over
          two quarters after availability; their starting size and the
          conversion response remain explicit assumptions.
        </p>
      </Panel>
    </div>
  );
}

function Validation({ data, report, busy, onEvaluate, audit }) {
  return (
    <div className="mm-view-stack">
      <div className="mm-section-intro">
        <div>
          <p className="mm-eyebrow">FORECAST VALIDATION</p>
          <h1>Forecast validation</h1>
          <p>
            Compare publication-dated predictions with actuals and simple
            benchmarks.
          </p>
        </div>
        <button className="mm-primary" onClick={onEvaluate} disabled={busy}>
          <Flask size={17} />
          {busy ? "Evaluating…" : "Run validation"}
        </button>
      </div>
      <div className="mm-callout">
        <Info size={19} />
        <p>
          Operating assumptions remain provisional. The validation report shows
          eligible tests, skipped cases, paired benchmark errors and the sample
          available at each forecast horizon.
        </p>
      </div>
      <Panel
        title="Financial reconciliation"
        eyebrow="EARNINGS TABLES ↔ SEC XBRL"
      >
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Period</th>
                <th>Reported revenue</th>
                <th>XBRL revenue</th>
                <th>Check</th>
              </tr>
            </thead>
            <tbody>
              {data.reconciliation.map((r) => (
                <tr key={r.period}>
                  <td>{r.period}</td>
                  <td>{usd(r.panel)}</td>
                  <td>{r.xbrl === null ? "Not available" : usd(r.xbrl)}</td>
                  <td className={r.status === "matched" ? "mm-good" : ""}>
                    {r.status === "matched"
                      ? "✓ Matched"
                      : r.status === "unavailable"
                        ? "No separate quarterly fact"
                        : "Mismatch"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {report && (
        <>
          <Panel
            title="Controlled assumption shocks"
            eyebrow="COMMON SEED · ONE VARIABLE AT A TIME"
          >
            <div className="mm-validation-grid">
              {report.directionality.map((d) => (
                <div key={d.name}>
                  <CheckCircle
                    size={22}
                    className={d.pass ? "mm-good" : "mm-bad"}
                  />
                  <h3>{d.name}</h3>
                  <strong>
                    {d.delta > 0 ? "+" : ""}
                    {d.delta.toFixed(2)}{" "}
                    {d.unit === "USD million" ? "$m" : d.unit}
                  </strong>
                  <p>
                    Expected {d.expected} · {d.pass ? "Passed" : "Failed"}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
          <BacktestReport report={report} />
          <Panel title="Ablation checks">
            <div className="mm-validation-grid">
              {report.ablations.map((a) => (
                <div key={a.name}>
                  <h3>Remove {a.name.toLowerCase()}</h3>
                  <strong>
                    {a.delta >= 0 ? "+" : ""}
                    {usd(a.delta, 1)}
                  </strong>
                  <p>
                    {a.note || "Change in mean terminal quarterly revenue."}
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        </>
      )}
      <Panel title="Calibration audit trail">
        <p className="mm-description">
          Refreshes log the triggering source, data version, and prior changes.
          Unreviewed new filings do not automatically overwrite the model.
        </p>
        {audit.length ? (
          audit.map((a) => (
            <div key={a.id} className="mm-audit">
              <strong>{date(a.createdAt)}</strong>
              <span>
                {a.from} → {a.to}
              </span>
              <span>NPS prior center Δ {a.growthDelta?.toFixed(2)}pp</span>
            </div>
          ))
        ) : (
          <p className="mm-empty">
            No refresh has changed this local ledger yet.
          </p>
        )}
      </Panel>
      <Panel title="Known limits">
        {data.limitations.map((l) => (
          <p className="mm-limit" key={l}>
            <Info size={15} />
            {l}
          </p>
        ))}
      </Panel>
    </div>
  );
}

function Scenarios({ scenarios, onReplay, onDelete, busy }) {
  const [selected, setSelected] = useState([]);
  const compare = scenarios.filter((s) => selected.includes(s.id));
  const compatible = compare.every(
    (s) =>
      s.dataVersion === compare[0]?.dataVersion &&
      s.input.quarters === compare[0]?.input.quarters &&
      s.input.hurdle === compare[0]?.input.hurdle,
  );
  return (
    <div className="mm-view-stack">
      <div className="mm-section-intro">
        <div>
          <p className="mm-eyebrow">PRESERVE THE DISAGREEMENT</p>
          <h1>Saved scenarios</h1>
          <p>
            Every case retains its data snapshot, assumptions, seed, and model
            version.
          </p>
        </div>
      </div>
      {!scenarios.length ? (
        <div className="mm-empty-state">
          <Stack size={35} />
          <h2>Your first thesis starts in the lab.</h2>
          <p>Run a simulation, name it, and save it to compare cases here.</p>
        </div>
      ) : (
        <Panel
          title="Scenario library"
          aside={<span className="mm-fine">Select up to three to compare</span>}
        >
          <div className="mm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Compare</th>
                  <th>Scenario</th>
                  <th>Median revenue</th>
                  <th>EBITDA margin</th>
                  <th>Downside</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {scenarios.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Compare ${s.name}`}
                        checked={selected.includes(s.id)}
                        disabled={
                          !selected.includes(s.id) && selected.length >= 3
                        }
                        onChange={() =>
                          setSelected((v) =>
                            v.includes(s.id)
                              ? v.filter((id) => id !== s.id)
                              : [...v, s.id],
                          )
                        }
                      />
                    </td>
                    <td>
                      <strong>{s.name}</strong>
                      <small>
                        {s.input.quarters}Q · {s.input.paths.toLocaleString()}{" "}
                        paths · seed {s.input.seed}
                      </small>
                    </td>
                    <td>{usd(s.revenue.p50)}</td>
                    <td>{pct(s.margin.p50)}</td>
                    <td>{pct(s.downside * 100)}</td>
                    <td>
                      <div className="mm-actions">
                        <button
                          disabled={busy}
                          onClick={() => onReplay(s)}
                          aria-label={`Replay ${s.name}`}
                        >
                          <Play size={14} />
                          Replay
                        </button>
                        <a
                          href={`${API}/scenarios/${s.id}/export`}
                          download={`${s.name.replace(/[^a-z0-9]/gi, "-")}.json`}
                          aria-label={`Export ${s.name}`}
                        >
                          <DownloadSimple size={16} />
                        </a>
                        <button
                          onClick={() => onDelete(s)}
                          aria-label={`Delete ${s.name}`}
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {compare.length > 0 && (
        <Panel title="Compare assumptions">
          {!compatible && (
            <div className="mm-callout">
              Different snapshots, horizons, or hurdles: results are not
              directly comparable.
            </div>
          )}
          <div className="mm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Assumption</th>
                  {compare.map((s) => (
                    <th key={s.id}>{s.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  ...Object.keys(PARAMETERS),
                  "cost",
                  "quarters",
                  "seed",
                  "hurdle",
                ].map((key) => (
                  <tr key={key}>
                    <td>{PARAMETERS[key]?.label || key}</td>
                    {compare.map((s) => (
                      <td key={s.id}>
                        {s.input[key]} {PARAMETERS[key]?.unit || ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

export default function MiniMedApp() {
  const [tab, setTab] = useState(() => {
      const selected = window.location.hash.slice(1);
      return tabs.some(([id]) => id === selected) ? selected : "analysis";
    }),
    [data, setData] = useState(null),
    [health, setHealth] = useState({}),
    [input, setInput] = useState(DEFAULT_INPUT),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [source, setSource] = useState(null),
    [scenarios, setScenarios] = useState([]),
    [scenarioName, setScenarioName] = useState("Base thesis"),
    [saving, setSaving] = useState(false),
    [report, setReport] = useState(null),
    [evaluating, setEvaluating] = useState(false),
    [audit, setAudit] = useState([]),
    [annotations, setAnnotations] = useState(null),
    [aiBusy, setAiBusy] = useState(false),
    [forecast, setForecast] = useState(null);
  useEffect(() => {
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${window.location.search}#${tab}`,
    );
  }, [tab]);
  useEffect(() => {
    let active = true;
    document.title = "MiniMed · Growth Engine";
    Promise.all([
      request("/data"),
      request("/health"),
      request("/scenarios"),
      request("/audit"),
      request("/ai/annotations"),
      request("/forecasts"),
      request("/validation"),
    ])
      .then(async ([d, h, s, a, ai, forecasts, validation]) => {
        if (!active) return;
        setData(d);
        setHealth(h);
        setScenarios(s);
        setAudit(a);
        setAnnotations(ai);
        setForecast(forecasts);
        if (
          currentValidation(validation, d, h)
        )
          setReport(validation);
        setBusy(true);
        try {
          const r = await request("/simulate", "POST", DEFAULT_INPUT);
          if (active) setResult(r);
        } catch (e) {
          if (active) setError(e.message);
        } finally {
          if (active) setBusy(false);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let stopped = false,
      pending = false;
    const timer = setInterval(async () => {
      if (pending) return;
      pending = true;
      try {
        const [current, currentHealth] = await Promise.all([request("/forecasts"), request("/health")]);
        if (stopped) return;
        setForecast(current);
        setHealth(currentHealth);
        setReport((saved) => currentValidation(saved, { version: current.status.dataVersion }, currentHealth) ? saved : null);
        if (current.status.dataVersion !== data?.version) {
          const [d, a] = await Promise.all([
            request("/data"),
            request("/audit"),
          ]);
          if (!stopped) {
            setData(d);
            setAudit(a);
            setReport(null);
            setAnnotations(null);
          }
        }
      } catch (e) {
        if (!stopped) setError(e.message);
      } finally {
        pending = false;
      }
    }, 30000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [data?.version]);
  const dirty =
    result && JSON.stringify(input) !== JSON.stringify(result.input);
  const versionWarning = runtimeMismatch(
    { modelVersion: MODEL_VERSION, policyVersion: FORECAST_POLICY_VERSION },
    health,
    forecast?.latest,
  );
  const change = (name, value) => setInput((v) => ({ ...v, [name]: value }));
  async function run() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setResult(await request("/simulate", "POST", input));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    if (!result) return;
    setSaving(true);
    setError("");
    try {
      const s = await request("/scenarios", "POST", {
        name: scenarioName,
        runId: result.id,
      });
      setScenarios((v) => [s, ...v]);
      setNotice(`“${s.name}” saved with its original data and seed.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function refresh() {
    setRefreshing(true);
    setError("");
    try {
      const d = await request("/refresh", "POST", {});
      setData(d);
      setReport(null);
      setAnnotations(null);
      setAudit(await request("/audit"));
      setForecast(await request("/forecasts"));
      setNotice(
        d.sources.some((s) => s.status !== "ok")
          ? "Refresh completed with stale sources. Inspect the source ledger before using this snapshot."
          : "Public sources refreshed. Reference forecast checked automatically; custom scenarios remain unchanged.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setRefreshing(false);
    }
  }
  async function replay(s) {
    setBusy(true);
    setError("");
    try {
      const r = await request(`/scenarios/${s.id}/replay`, "POST", {});
      setInput(r.input);
      setResult(r);
      setTab("simulate");
      setNotice(
        r.reproduced
          ? "Saved scenario reproduced exactly."
          : "Scenario replayed; output differs from the stored run.",
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(s) {
    try {
      await request(`/scenarios/${s.id}`, "DELETE");
      setScenarios((v) => v.filter((x) => x.id !== s.id));
    } catch (e) {
      setError(e.message);
    }
  }
  async function evaluate() {
    setEvaluating(true);
    setError("");
    try {
      setReport(await request("/evaluate", "POST", {}));
    } catch (e) {
      setError(e.message);
    } finally {
      setEvaluating(false);
    }
  }
  async function ai() {
    setAiBusy(true);
    setError("");
    try {
      setAnnotations(await request("/ai/annotate", "POST", {}));
    } catch (e) {
      setError(e.message);
    } finally {
      setAiBusy(false);
    }
  }
  return (
    <div className="mm-app">
      <aside className="mm-sidebar">
        <a className="mm-brand" href="/">
          <span className="mm-logo">
            m<span>↗</span>
          </span>
          <span>
            MiniMed<small>GROWTH ENGINE</small>
          </span>
        </a>
        <div className="mm-workspace">
          RESEARCH WORKSPACE
          <span>
            MMED <span>NASDAQ</span>
          </span>
        </div>
        <nav aria-label="MiniMed navigation">
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              aria-label={label}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={tab === id ? "active" : ""}
            >
              <Icon size={19} />
              <span>{label}</span>
              {id === "scenarios" && <small>{scenarios.length}</small>}
            </button>
          ))}
        </nav>
        <div className="mm-sidebar-bottom">
          <div>
            <span className="mm-status-dot" />
            LOCAL RESEARCH MODE
          </div>
          <p>{health.storage || "Connecting…"}</p>
          <small>
            Transparent inputs.
            <br />
            Reproducible outcomes.
          </small>
        </div>
      </aside>
      <div className="mm-content">
        <header className="mm-topbar">
          <div>
            Workspace <span>/</span>{" "}
            <strong>{tabs.find((t) => t[0] === tab)[1]}</strong>
          </div>
          <div>
            <span className="mm-ticker">MMED</span>
            <span className="mm-topbar-date">
              {data
                ? `Data collected ${date(data.retrievedAt)}`
                : "Loading sources…"}
            </span>
            <span className="mm-avatar">MK</span>
          </div>
        </header>
        <main>
          {versionWarning && (
            <div className="mm-alert" role="alert"><Info size={18} /><span>{versionWarning}</span></div>
          )}
          {error && (
            <div className="mm-alert" role="alert">
              <Info size={18} />
              <span>{error}</span>
              <button onClick={() => setError("")} aria-label="Dismiss error">
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="mm-notice" role="status">
              <Check size={17} />
              {notice}
              <button onClick={() => setNotice("")} aria-label="Dismiss notice">
                <X size={16} />
              </button>
            </div>
          )}
          {!data ? (
            <div className="mm-empty-state">
              <Database size={32} />
              <h1>
                {error
                  ? "Connect the local server"
                  : "Loading the evidence ledger…"}
              </h1>
              <p>
                {error
                  ? "Run npm run dev:minimed, then reload this page."
                  : "Reading verified public data."}
              </p>
              {error && (
                <button
                  className="mm-primary"
                  onClick={() => location.reload()}
                >
                  Retry
                </button>
              )}
            </div>
          ) : (
            <>
              {tab === "analysis" && (
                <AnalysisDashboard
                  data={data}
                  forecast={forecast}
                  refreshing={refreshing || forecast?.status.running}
                  onRefresh={refresh}
                  onForecast={() => setTab("forecast")}
                  onSource={setSource}
                />
              )}
              {tab === "forecast" && (
                <ForecastBoard
                  data={data}
                  forecast={forecast}
                  onValidation={() => setTab("validation")}
                  refreshing={refreshing || forecast?.status.running}
                  onRefresh={refresh}
                  onSource={setSource}
                  onCustomize={(f) => {
                    setInput(f.input);
                    setTab("simulate");
                    setNotice(
                      "Reference assumptions loaded. Run simulation to explore or save a custom scenario.",
                    );
                  }}
                />
              )}
              {tab === "research" && (
                <ThesisWorkspace
                  data={data}
                  scenarios={scenarios}
                  onSource={setSource}
                  onScenario={(scenario) => setTab(scenario ? "scenarios" : "simulate")}
                />
              )}
              {tab === "simulate" && (
                <>
                  <div className="mm-hero">
                    <div>
                      <p className="mm-eyebrow">
                        <span className="mm-status-dot" /> MINIMED GROUP · {data.baseline.period} BASELINE
                      </p>
                      <h1>
                        Understand the growth.
                        <br />
                        <span>Test the thesis.</span>
                      </h1>
                      <p>
                        Separate durable adoption from monetization and
                        temporary momentum.
                      </p>
                    </div>
                    <div className="mm-hero-note">
                      <GitBranch size={23} />
                      <span>
                        One company.
                        <br />
                        Three connected engines.
                        <br />
                        <strong>Every assumption, traceable.</strong>
                      </span>
                    </div>
                  </div>
                  <div className="mm-kpis">
                    {[
                      [
                        "Organic revenue growth",
                        Number.isFinite(data.baseline.organicGrowth) ? pct(data.baseline.organicGrowth * 100) : "Not reported",
                        data.baseline.extraWeekLow !== undefined ? `Includes ${data.baseline.extraWeekLow * 100}–${data.baseline.extraWeekHigh * 100}pp extra-week benefit` : "Reported organic basis; see source",
                        `${data.baseline.period}:organicGrowth`,
                      ],
                      [
                        "Worldwide new pumps",
                        `~${data.baseline.nps.toLocaleString()}`,
                        Number.isFinite(data.baseline.npsGrowth) ? `${pct(data.baseline.npsGrowth * 100)} YoY · includes renewals` : "Includes renewals; YoY change not verified",
                        `${data.baseline.period}:nps`,
                      ],
                      [
                        "CGM attachment",
                        pct(data.baseline.attachment * 100),
                        "Share of the pump user base",
                        `${data.baseline.period}:attachment`,
                      ],
                      [
                        "Reported revenue",
                        usd(data.baseline.revenue),
                        `Quarter ended ${data.baseline.end}`,
                        `${data.baseline.period}:revenue`,
                      ],
                    ].map(([label, value, note, id]) => (
                      <button
                        className="mm-kpi"
                        onClick={() => setSource(id)}
                        key={id}
                      >
                        <div>
                          {label}
                          <ArrowSquareOut size={13} />
                        </div>
                        <strong>{value}</strong>
                        <span>{note}</span>
                        <Badge />
                      </button>
                    ))}
                  </div>
                  <div className="mm-lab-grid">
                    <section className="mm-assumptions">
                      <div className="mm-panel-head">
                        <div>
                          <p className="mm-eyebrow">01 / SHAPE THE THESIS</p>
                          <h2>Assumptions</h2>
                        </div>
                        <SlidersHorizontal size={20} />
                      </div>
                      <div className="mm-presets">
                        {["Bear", "Base", "Bull"].map((p) => (
                          <button
                            key={p}
                            onClick={() =>
                              setInput((v) => ({
                                ...v,
                                ...(p === "Bull"
                                  ? {
                                      growth: 12,
                                      conversion: 16,
                                      attachment: 83,
                                      arpu: 4,
                                      cost: "fast",
                                    }
                                  : p === "Bear"
                                    ? {
                                        growth: -4,
                                        conversion: 2,
                                        attachment: 69,
                                        arpu: -2,
                                        cost: "slow",
                                      }
                                    : {
                                        growth: 5,
                                        conversion: 8,
                                        attachment: 76,
                                        arpu: 2,
                                        cost: "base",
                                      }),
                              }))
                            }
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                      {["growth", "conversion", "attachment", "arpu"].map(
                        (name) => (
                          <Control
                            key={name}
                            name={name}
                            value={input[name]}
                            onChange={change}
                            onOpen={setSource}
                          />
                        ),
                      )}
                      <div className="mm-cost-control">
                        <label>
                          Cost normalization{" "}
                          <button
                            aria-label="Cost normalization evidence"
                            onClick={() =>
                              setSource({
                                title: "Cost normalization",
                                description:
                                  "Slow / Base / Fast releases the assumed savings over 12 / 8 / 4 quarters. Savings are capped at the disclosed services cost × (1 − assumed replacement cost). The $27m transaction-cost add-back is excluded to prevent double counting.",
                                source: `${data.baseline.period}:transitionCosts`,
                                classification: "Assumed",
                              })
                            }
                          >
                            <Info size={13} />
                          </button>
                        </label>
                        <div className="mm-segmented">
                          {["slow", "base", "fast"].map((c) => (
                            <button
                              key={c}
                              className={input.cost === c ? "active" : ""}
                              onClick={() => change("cost", c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                      <details className="mm-advanced">
                        <summary>
                          Adoption, timing & cost details <Plus size={14} />
                        </summary>
                        {[
                          "renewalShare",
                          "churn",
                          "delay",
                          "deferred",
                          "extraWeek",
                          "fx",
                          "replacementCost",
                        ].map((name) => (
                          <Control
                            key={name}
                            name={name}
                            value={input[name]}
                            onChange={change}
                            onOpen={setSource}
                          />
                        ))}
                      </details>
                      <div className="mm-run-settings">
                        <label>
                          Paths
                          <select
                            value={input.paths}
                            onChange={(e) =>
                              change("paths", Number(e.target.value))
                            }
                          >
                            <option value={5000}>5,000</option>
                            <option value={10000}>10,000</option>
                          </select>
                        </label>
                        <label>
                          Horizon
                          <select
                            value={input.quarters}
                            onChange={(e) =>
                              change("quarters", Number(e.target.value))
                            }
                          >
                            {[4, 5, 6, 7, 8].map((q) => (
                              <option key={q} value={q}>
                                {q} quarters
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Random seed
                          <input
                            type="number"
                            min="0"
                            max="4294967295"
                            value={input.seed}
                            onChange={(e) =>
                              change("seed", Number(e.target.value))
                            }
                          />
                        </label>
                        <label>
                          Revenue hurdle ($m)
                          <input
                            type="number"
                            min="0"
                            max="10000"
                            value={input.hurdle}
                            onChange={(e) =>
                              change("hurdle", Number(e.target.value))
                            }
                          />
                        </label>
                      </div>
                      <button
                        className="mm-primary mm-run"
                        disabled={busy}
                        onClick={run}
                      >
                        <Play size={17} weight="fill" />
                        {busy ? "Running paths…" : "Run simulation"}
                        <ArrowRight size={17} />
                      </button>
                      <p className="mm-fine">
                        Fixed seed. Transparent equations.
                        <br />
                        All controls are scenario assumptions.
                      </p>
                    </section>
                    <div className="mm-results">
                      {result ? (
                        <>
                          <div className="mm-result-status">
                            <span>
                              <span className="mm-status-dot" />
                              {result.input.paths.toLocaleString()} paths ·{" "}
                              {result.input.quarters} quarters · seed{" "}
                              {result.input.seed}
                            </span>
                            {dirty ? (
                              <Badge type="Assumed">
                                Inputs changed · run again
                              </Badge>
                            ) : (
                              <Badge type="Derived">Simulation result</Badge>
                            )}
                          </div>
                          {result.dataVersion !== data.version && (
                            <div className="mm-callout">
                              This result uses saved snapshot{" "}
                              {result.dataVersion}. Current evidence has a
                              different version.
                            </div>
                          )}
                          <div className="mm-result-kpis">
                            <div>
                              <span>Terminal quarterly revenue</span>
                              <strong>{usd(result.revenue.p50)}</strong>
                              <small>
                                90% range {usd(result.revenue.p05)}–
                                {usd(result.revenue.p95)}
                              </small>
                            </div>
                            <div>
                              <span>Adjusted EBITDA margin</span>
                              <strong>{pct(result.margin.p50)}</strong>
                              <small>
                                90% range {pct(result.margin.p05)}–
                                {pct(result.margin.p95)}
                              </small>
                            </div>
                            <div>
                              <span>
                                Revenue below {usd(result.input.hurdle)}
                              </span>
                              <strong className="mm-risk">
                                {pct(result.downside * 100)}
                              </strong>
                              <small>
                                Terminal-quarter downside probability
                              </small>
                            </div>
                          </div>
                          <Panel
                            title="A range of futures, not one forecast."
                            eyebrow="02 / EXPLORE THE DISTRIBUTION"
                            aside={
                              <div className="mm-chart-legend">
                                <i />
                                Median <i />
                                50% <i />
                                90%
                              </div>
                            }
                          >
                            <FanChart result={result} />
                            <p className="mm-chart-caption">
                              Revenue · USD millions per quarter. Bands reflect
                              modeled uncertainty, not validated confidence
                              intervals.
                            </p>
                          </Panel>
                          <div className="mm-two-col">
                            <Panel
                              title="Revenue outcomes"
                              aside={
                                <span className="mm-fine">
                                  Terminal quarter
                                </span>
                              }
                            >
                              <Distribution
                                bins={result.histogram}
                                hurdle={result.input.hurdle}
                              />
                              <p className="mm-chart-caption">
                                Amber bins fall below your revenue hurdle.
                              </p>
                            </Panel>
                            <Panel
                              title="Margin outcomes"
                              aside={
                                <span className="mm-fine">Adjusted EBITDA</span>
                              }
                            >
                              <Distribution
                                bins={result.marginHistogram}
                                unit="percent"
                              />
                              <p className="mm-chart-caption">
                                Discrete cost scenario: {result.input.cost}.
                              </p>
                            </Panel>
                          </div>
                          <Panel
                            title="What is driving the difference?"
                            eyebrow="03 / TRACE THE MECHANISM"
                            aside={
                              <span className="mm-fine">
                                vs. reported {usd(result.baseline.revenue)}
                              </span>
                            }
                          >
                            <Attribution
                              result={result}
                              onSource={(d) =>
                                setSource({ ...d, evidence: result.evidence })
                              }
                            />
                            <div className="mm-attribution-total">
                              <span>Mean terminal revenue change</span>
                              <strong>
                                {result.totalChange >= 0 ? "+" : ""}
                                {usd(result.totalChange, 1)}
                              </strong>
                            </div>
                            <p className="mm-fine">
                              Exact Shapley allocation across three engines.
                              This explains simulated change, not the historical
                              15.8% organic-growth print.
                            </p>
                          </Panel>
                          <Panel
                            title="Why did this move?"
                            aside={<Badge type="Derived">Equation-based</Badge>}
                          >
                            <div className="mm-explanation">
                              {result.explanation.map((e, i) => (
                                <button
                                  key={e.id}
                                  onClick={() =>
                                    setSource({
                                      ...e,
                                      evidence: result.evidence,
                                    })
                                  }
                                >
                                  <span>0{i + 1}</span>
                                  <p>{e.text}</p>
                                  <ArrowSquareOut size={15} />
                                </button>
                              ))}
                            </div>
                            <p className="mm-fine">
                              Cost normalization adds{" "}
                              {usd(result.meanCostSavings, 1)} to terminal
                              quarterly EBITDA. It does not add revenue.
                            </p>
                          </Panel>
                          <div className="mm-save-bar">
                            <div>
                              <strong>Keep this version of your thesis.</strong>
                              <span>
                                Save assumptions, source snapshot and result
                                together.
                              </span>
                            </div>
                            <label
                              className="mm-sr-only"
                              htmlFor="mm-scenario-name"
                            >
                              Scenario name
                            </label>
                            <input
                              id="mm-scenario-name"
                              maxLength={80}
                              value={scenarioName}
                              onChange={(e) => setScenarioName(e.target.value)}
                            />
                            <button
                              className="mm-secondary"
                              onClick={save}
                              disabled={saving || dirty || busy}
                            >
                              {saving ? "Saving…" : "Save scenario"}
                              <Plus size={16} />
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="mm-empty-state">
                          <ChartLineUp size={40} />
                          <h2>
                            {busy
                              ? "Simulating 5,000 possible futures…"
                              : "Ready to test your thesis."}
                          </h2>
                          <p>Change an assumption, then run the model.</p>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mm-bottom-note">
                    <Info size={16} />
                    <p>
                      Research prototype · Public-data snapshot with provisional
                      priors. Reviews remain qualitative. New-vs-renewal mix and
                      cost replacement are assumptions, not disclosed facts.
                    </p>
                    <button onClick={() => setTab("validation")}>
                      View validation <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              )}
              {tab === "evidence" && (
                <Evidence
                  data={data}
                  health={health}
                  onOpen={setSource}
                  onRefresh={refresh}
                  refreshing={refreshing}
                  onAI={ai}
                  annotations={annotations}
                  aiBusy={aiBusy}
                  onApproved={async () => {
                    const [d, f, a] = await Promise.all([request("/data"), request("/forecasts"), request("/audit")]);
                    setData(d); setForecast(f); setAudit(a); setReport(null); setAnnotations(null);
                  }}
                />
              )}
              {tab === "events" && <Timeline data={data} onOpen={setSource} />}
              {tab === "validation" && (
                <Validation
                  data={data}
                  report={report}
                  busy={evaluating}
                  onEvaluate={evaluate}
                  audit={audit}
                />
              )}
              {tab === "scenarios" && (
                <Scenarios
                  scenarios={scenarios}
                  onReplay={replay}
                  onDelete={remove}
                  busy={busy}
                />
              )}
            </>
          )}
        </main>
        <footer className="mm-footer">
          <span>MINIMED / GROWTH ENGINE</span>
          <span>Evidence → Assumptions → Outcomes</span>
          <span>Research prototype · v{health.modelVersion || "1.0.0"}</span>
        </footer>
      </div>
      {source && data && (
        <Provenance
          item={source}
          data={source.evidence || data}
          onClose={() => setSource(null)}
        />
      )}
    </div>
  );
}
