import {
  ForecastReliabilitySummary,
  StructuralStress,
  IntervalSensitivity,
} from "./ReliabilityPanel.jsx";
import { useState } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  ArrowSquareOut,
  DownloadSimple,
} from "@phosphor-icons/react";
import { FanChart, Attribution } from "./charts.jsx";
import { GuidanceComparison } from "./GuidanceComparison.jsx";
const money = (n) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 1 })}m`;
const percent = (n) => `${n.toFixed(1)}%`;
const time = (s) =>
  s ? new Date(s).toLocaleString() : "Not checked in this session";
function Card({ title, eyebrow, children }) {
  return (
    <section className="mm-panel">
      <div className="mm-panel-head">
        <div>
          <p className="mm-eyebrow">{eyebrow}</p>
          <h2>{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}
function Header({ title, description, refreshing, onRefresh }) {
  return (
    <div className="mm-section-intro">
      <div>
        <p className="mm-eyebrow">CONNECTED RESEARCH</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <button className="mm-primary" onClick={onRefresh} disabled={refreshing}>
        <ArrowClockwise size={17} />
        {refreshing ? "Collecting & forecasting…" : "Refresh data & forecast"}
      </button>
    </div>
  );
}
export function MonitorStrip({ state, data }) {
  if (!state) return null;
  const stale = data.sources.filter((s) => s.status !== "ok");
  return (
    <div className="mm-monitor">
      <div>
        <span className={`mm-status-dot ${state.lastError ? "warning" : ""}`} />
        <strong>
          {state.running
            ? "Updating public sources"
            : state.enabled
              ? `Checks every ${state.intervalHours} hours`
              : "Scheduled checks off"}
        </strong>
        <span>While the local server is running</span>
      </div>
      <div>
        <span>Last successful check</span>
        <strong>{time(state.lastSuccessAt)}</strong>
      </div>
      <div>
        <span>Next check</span>
        <strong>
          {state.nextCheckAt
            ? time(state.nextCheckAt)
            : "Manual refresh available"}
        </strong>
      </div>
      {(state.lastError || stale.length > 0) && (
        <p role="status">
          {state.lastError ||
            `${stale.length} sources are stale. Last good values are retained.`}
        </p>
      )}
      {state.pendingFilings.length > 0 && (
        <div className="mm-callout">
          <strong>
            {state.pendingFilings.length} new SEC filing(s) need review.
          </strong>{" "}
          Forecast remains based on {state.baselinePeriod}; it has not absorbed
          these filings.
          <ul>
            {state.pendingFilings.slice(0, 4).map((f) => (
              <li key={f.accession}>
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.form} · {f.date} <ArrowSquareOut size={12} />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
function HistoryChart({ rows }) {
  const max = Math.max(...rows.map((p) => p.revenue), 1);
  return (
    <div className="mm-history-bars" aria-label="Observed revenue history">
      {rows.map((p) => (
        <div key={p.period || p.end}>
          <span>{p.period || p.end}</span>
          <div>
            <i style={{ width: `${(p.revenue / max) * 100}%` }} />
          </div>
          <strong>{money(p.revenue)}</strong>
        </div>
      ))}
    </div>
  );
}
export function AnalysisDashboard({
  data,
  forecast,
  refreshing,
  onRefresh,
  onForecast,
  onSource,
}) {
  const [frequency, setFrequency] = useState("quarterly");
  const rows = data.panel.filter((p) => p.frequency === frequency);
  const b = data.baseline;
  const q4 = data.panel.filter((p) => p.frequency === "quarterly" && p.end < b.end).sort((a, b) => b.end.localeCompare(a.end))[0] || b;
  const change = b.revenue - q4.revenue;
  const categories = [
    ["pumpRevenue", "Pump hardware"],
    ["consumablesRevenue", "Consumables"],
    ["cgmRevenue", "CGM"],
    ["otherRevenue", "Other"],
  ];
  const productRows = categories.map(([key, label]) => ({
    key,
    label,
    value: b[key],
    prior: q4[key],
  }));
  return (
    <div className="mm-page-stack">
      <Header
        title="Analysis dashboard"
        description="Reported performance, growth composition and industry context. Observations stay separate from forecasts."
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
      <MonitorStrip state={forecast?.status} data={data} />
      <div className="mm-kpis">
        {[
          [
            "Reported revenue",
            money(b.revenue),
            `${b.period} · published ${b.availableAt}`,
            "revenue",
          ],
          [
            "Quarter-on-quarter change",
            `${change >= 0 ? "+" : ""}${money(change)}`,
            `${percent((change / q4.revenue) * 100)} vs ${q4.period}; not seasonally adjusted`,
            "revenue",
          ],
          [
            "CGM share of revenue",
            percent((b.cgmRevenue / b.revenue) * 100),
            "Derived from reported product revenue",
            "cgmRevenue",
          ],
          [
            "CGM attachment",
            percent(b.attachment * 100),
            `${((b.attachment - q4.attachment) * 100).toFixed(1)}pp vs ${q4.period}`,
            "attachment",
          ],
        ].map(([label, value, note, key]) => (
          <button
            className="mm-kpi"
            key={label}
            onClick={() => onSource(`${b.period}:${key}`)}
          >
            <div>
              {label}
              <ArrowSquareOut size={13} />
            </div>
            <strong>{value}</strong>
            <span>{note}</span>
            <small>
              {label === "Reported revenue" || label === "CGM attachment"
                ? "Observed"
                : "Derived"}
            </small>
          </button>
        ))}
      </div>
      <div className="mm-two-col">
        <Card title="Revenue history" eyebrow="01 / OBSERVED">
          <div className="mm-presets">
            {["quarterly", "annual"].map((f) => (
              <button
                className={frequency === f ? "selected" : ""}
                aria-pressed={frequency === f}
                onClick={() => setFrequency(f)}
                key={f}
              >
                {f === "quarterly" ? "Quarterly" : "Annual"}
              </button>
            ))}
          </div>
          <HistoryChart rows={rows} />
          <p className="mm-fine">
            {frequency === "quarterly"
              ? `Reviewed product-level history has ${data.panel.filter((p) => p.frequency === "quarterly").length} quarters. Quarter-on-quarter differences include seasonality, FX and calendar effects.`
              : "Annual totals are shown separately and are never treated as quarterly observations."}
          </p>
          {(data.quarterlyRevenueHistory || data.revenueHistory)?.length >
            0 && (
            <details>
              <summary>
                Additional SEC quarterly revenue (
                {(data.quarterlyRevenueHistory || data.revenueHistory).length})
              </summary>
              <div className="mm-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Period ended</th>
                      <th>Revenue</th>
                      <th>Published</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.quarterlyRevenueHistory || data.revenueHistory).map(
                      (p) => (
                        <tr key={p.end}>
                          <td>
                            <a href={p.url} target="_blank" rel="noreferrer">
                              {p.end}
                            </a>
                          </td>
                          <td>{money(p.revenue)}</td>
                          <td>{p.availableAt || p.filed}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mm-fine">
                Standalone quarters and adjacent cumulative differences, with
                publication dates and operand provenance. Latest vintages may
                include restatements. Revenue history does not automatically
                promote product-level operating inputs.
              </p>
            </details>
          )}
        </Card>
        <Card
          title="What changed in the revenue mix?"
          eyebrow="02 / QUARTER-ON-QUARTER"
        >
          <div className="mm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>{q4.period}</th>
                  <th>{b.period}</th>
                  <th>Change</th>
                </tr>
              </thead>
              <tbody>
                {productRows.map((p) => (
                  <tr key={p.key}>
                    <td>
                      <button
                        className="mm-source-link"
                        onClick={() => onSource(`${b.period}:${p.key}`)}
                      >
                        {p.label}
                      </button>
                    </td>
                    <td>{money(p.prior)}</td>
                    <td>{money(p.value)}</td>
                    <td>
                      {p.value - p.prior >= 0 ? "+" : ""}
                      {money(p.value - p.prior)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mm-fine">
            Reported accounting bridge, not a causal explanation. CGM grew{" "}
            {money(b.cgmRevenue - q4.cgmRevenue)}; other revenue changed{" "}
            {money(b.otherRevenue - q4.otherRevenue)}.
          </p>
        </Card>
      </div>
      <Card
        title="Reported growth ≠ normalized growth"
        eyebrow="03 / QUALITY OF GROWTH"
      >
        <div className="mm-result-kpis">
          <div>
            <span>Reported organic growth</span>
            <strong>{percent(b.organicGrowth * 100)}</strong>
            <small>Company reported</small>
          </div>
          <div>
            <span>Extra-week benefit</span>
            <strong>4–6pp</strong>
            <small>Company disclosed range</small>
          </div>
          <div>
            <span>Organic growth less extra week</span>
            <strong>
              {percent(b.organicGrowth * 100 - 6)}–
              {percent(b.organicGrowth * 100 - 4)}
            </strong>
            <small>Derived subtraction; not fully normalized growth</small>
          </div>
        </div>
        <p className="mm-fine">
          The forecast keeps the current currency basis and removes the
          extra-week bridge, adding it back only in a 53-week fiscal Q1.
          Deferred purchases, renewals and competitive
          conversion are not identified by this accounting subtraction.
        </p>
      </Card>
      <Card title="Industry context" eyebrow="04 / ADDITIONAL PUBLIC DATA">
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Company / scope</th>
                <th>Quarter ended</th>
                <th>Revenue</th>
                <th>Reported YoY</th>
                <th>Source status</th>
              </tr>
            </thead>
            <tbody>
              {(data.market || []).map((p) => {
                const q = p.quarters.at(-1);
                return (
                  <tr key={p.id}>
                    <td>
                      <a
                        href={q?.url || p.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {p.name} <ArrowSquareOut size={12} />
                      </a>
                      <small className="mm-block">{p.scope}</small>
                    </td>
                    <td>{q?.end || "Unavailable"}</td>
                    <td>{q ? money(q.revenue) : "—"}</td>
                    <td>{q?.yoy != null ? percent(q.yoy) : "—"}</td>
                    <td>
                      {p.status}
                      <small className="mm-block">
                        {p.error || time(p.retrievedAt)}
                      </small>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!data.market?.length && (
          <p>
            Refresh public data to load Insulet and Dexcom company facts from
            SEC.
          </p>
        )}
        <p className="mm-fine">
          Different fiscal calendars, product scope and FX exposure. Company
          revenue is not pump market share; competitor growth does not
          automatically change MiniMed forecasts.
        </p>
      </Card>
      <Card title="Data to strengthen the analysis" eyebrow="RESEARCH BACKLOG">
        <div className="mm-research-grid">
          {[
            [
              "Quarterly product history",
              "Highest priority",
              "Extend NPS, renewals, installed base, attachment and margins to 8–12 quarters; needed for seasonality and credible out-of-sample testing.",
              "https://investors.minimed.com/sec-filings",
            ],
            [
              "Coverage and reimbursement",
              "Adoption constraints",
              "CMS coverage rules and company coverage announcements; eligibility alone is not adoption or revenue.",
              "https://www.cms.gov/medicare-coverage-database/",
            ],
            [
              "Device recalls and adverse events",
              "Product risk context",
              "FDA reports can flag issues for review. Counts cannot estimate incidence without exposure and reporting adjustments.",
              "https://open.fda.gov/apis/device/event/",
            ],
            [
              "Diabetes population",
              "Long-term market context",
              "CDC prevalence helps define the population; insulin use, eligibility and access are needed before estimating the addressable pump market.",
              "https://www.cdc.gov/diabetes/php/data-research/",
            ],
          ].map(([title, priority, detail, url]) => (
            <article key={title}>
              <small>{priority}</small>
              <h3>{title}</h3>
              <p>{detail}</p>
              <a href={url} target="_blank" rel="noreferrer">
                Official source <ArrowSquareOut size={12} />
              </a>
            </article>
          ))}
        </div>
      </Card>
      <button className="mm-primary" onClick={onForecast}>
        Open the forecast board <ArrowRight size={17} />
      </button>
    </div>
  );
}
export function ForecastBoard({
  data,
  forecast,
  refreshing,
  onRefresh,
  onSource,
  onCustomize,
  onValidation,
}) {
  if (!forecast)
    return (
      <div className="mm-empty-state">
        <h1>Preparing the reference forecast…</h1>
        <p>
          The server creates a reproducible forecast from reviewed financial
          inputs.
        </p>
      </div>
    );
  const f = forecast.latest,
    first = f.quarterly[0];
  return (
    <div className="mm-page-stack">
      <Header
        title="Forecast board"
        description="A saved, data-informed reference forecast. Refreshing sources recalculates it when reviewed model inputs change."
        refreshing={refreshing}
        onRefresh={onRefresh}
      />
      <MonitorStrip state={forecast.status} data={data} />
      <div className="mm-forecast-context">
        <span>
          Baseline <strong>{f.baseline.period}</strong>
        </span>
        <span>
          Forecast issued <strong>{time(f.createdAt)}</strong>
        </span>
        <span>
          Model <strong>{f.modelVersion}</strong>
        </span>
        <span>
          Policy <strong>{f.policy.version}</strong>
        </span>
        <a
          href="/api/minimed/forecasts/export"
          download="minimed-forecasts.json"
        >
          <DownloadSimple size={16} /> Export forecast history
        </a>
      </div>
      <div className="mm-callout">
        Reference forecast, not a validated statistical prediction. Structural
        assumptions remain necessary. New reviews or changed web-page HTML alone
        do not create a new revenue forecast. Financial statements update
        quarterly; this is not a real-time sales feed.
      </div>
      <div className="mm-result-kpis">
        <div>
          <span>{first.period} revenue · median</span>
          <strong>{money(first.revenue.p50)}</strong>
          <small>
            90% modeled range {money(first.revenue.p05)}–
            {money(first.revenue.p95)}
          </small>
        </div>
        <div>
          <span>Next {f.input.quarters} quarters · total</span>
          <strong>{money(f.cumulativeRevenue.p50)}</strong>
          <small>Distribution of path totals</small>
        </div>
        <div>
          <span>{f.quarterly.at(-1).period} EBITDA margin</span>
          <strong>{percent(f.margin.p50)}</strong>
          <small>
            90% range {percent(f.margin.p05)}–{percent(f.margin.p95)}
          </small>
        </div>
      </div>
      <ForecastReliabilitySummary
        value={f.reliability}
        onValidation={onValidation}
      />
      <GuidanceComparison forecast={f} data={data} />
      <Card
        title="Where the current evidence leads"
        eyebrow="01 / EIGHT-QUARTER OUTLOOK"
      >
        <FanChart result={f} />
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fiscal quarter</th>
                <th>Revenue median</th>
                <th>90% modeled range</th>
                <th>EBITDA margin</th>
                <th>Actual revenue</th>
                <th>Forecast error</th>
              </tr>
            </thead>
            <tbody>
              {f.scored.map((q) => (
                <tr key={q.period}>
                  <td>{q.period}</td>
                  <td>{money(q.revenue.p50)}</td>
                  <td>
                    {money(q.revenue.p05)}–{money(q.revenue.p95)}
                  </td>
                  <td>{percent(q.margin.p50)}</td>
                  <td>
                    {q.knownActual !== null && q.knownActual !== undefined
                      ? money(q.knownActual)
                      : "Awaiting release"}
                  </td>
                  <td>
                    {q.scoreStatus === "known-at-issuance"
                      ? "Known at issuance · unscored"
                      : q.error === null
                        ? "—"
                        : money(q.error)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mm-fine">
          Fiscal labels follow the reviewed baseline. Error = predicted median −
          actual. Only first-release actuals published after issuance can score
          a forecast, including SEC revenue facts awaiting product-level
          mapping. Medians include provisional, shrunk fiscal-quarter
          seasonality; ranges omit its estimation error and future currency
          moves.
        </p>
      </Card>
      <StructuralStress value={f.reliability} />
      <IntervalSensitivity value={f.reliability} />
      {forecast.performance && (
        <Card
          title="Issued forecast performance"
          eyebrow="ACTUALS RELEASED AFTER ISSUANCE"
        >
          <p className="mm-description">
            Separate from development backtests. Model{" "}
            {forecast.performance.modelVersion}, policy{" "}
            {forecast.performance.policyVersion}. Forecast revisions can share
            an actual quarter; MAE and coverage count each actual quarter once,
            using the latest revision issued before its release.
          </p>
          <div className="mm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th>Scored forecasts</th>
                  <th>Distinct actual quarters</th>
                  <th>MAE</th>
                  <th>90% coverage</th>
                </tr>
              </thead>
              <tbody>
                {forecast.performance.byHorizon.map((h) => (
                  <tr key={h.horizon}>
                    <td>+{h.horizon}Q</td>
                    <td>{h.cases}</td>
                    <td>{h.targetPeriods}</td>
                    <td>
                      {h.mae === null ? "Awaiting actuals" : money(h.mae)}
                    </td>
                    <td>
                      {h.coverage90 === null
                        ? "Not measured"
                        : percent(h.coverage90 * 100)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="mm-two-col">
        <Card
          title="Drivers of the reference forecast"
          eyebrow="02 / EXPLAINABILITY"
        >
          <Attribution result={f} onSource={onSource} />
          <p className="mm-fine">
            Mean terminal revenue change vs reported baseline; exact model
            attribution, not proof of causation.
          </p>
        </Card>
        <Card
          title="Automatic policy & explicit assumptions"
          eyebrow="03 / NO HIDDEN SLIDERS"
        >
          <div className="mm-policy-list">
            {f.policy.assumptions.map((a) => (
              <article key={a.label}>
                <div>
                  <strong>{a.label}</strong>
                  <span
                    className={`mm-badge ${a.classification.toLowerCase()}`}
                  >
                    {a.classification}
                  </span>
                </div>
                <b>{a.value}</b>
                <p>{a.reason}</p>
              </article>
            ))}
          </div>
          <button className="mm-secondary" onClick={() => onCustomize(f)}>
            Explore these assumptions in Scenario lab <ArrowRight size={14} />
          </button>
        </Card>
      </div>
      <Card
        title="Forecast revisions & outcomes"
        eyebrow="04 / PERSISTENT HISTORY"
      >
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Issued</th>
                <th>Model / policy</th>
                <th>Baseline</th>
                <th>Terminal median</th>
                <th>Revision ($m)</th>
                <th>Scored quarters</th>
                <th>Data version</th>
              </tr>
            </thead>
            <tbody>
              {forecast.history.map((h) => (
                <tr key={h.id} className={h.current ? undefined : "mm-superseded"}>
                  <td>{time(h.createdAt)}</td>
                  <td>
                    {h.modelVersion} / {h.policyVersion || "—"}{" "}
                    <span className={h.current ? "mm-badge" : "mm-badge assumed"}>
                      {h.current ? "Current" : "Superseded"}
                    </span>
                  </td>
                  <td>{h.baselinePeriod}</td>
                  <td>{money(h.revenue.p50)}</td>
                  <td>
                    {h.revisionDelta === null ? "—" : money(h.revisionDelta)}
                    {h.revisionCause === "methodology" && (
                      <small className="mm-revision-cause">
                        Methodology change, not new evidence
                      </small>
                    )}
                    {h.revisionCause === "data" && (
                      <small className="mm-revision-cause">New data</small>
                    )}
                  </td>
                  <td>
                    {h.scored.filter((q) => q.actual !== null).length} /{" "}
                    {h.scored.length}
                  </td>
                  <td>
                    <code>{h.dataVersion}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mm-fine">
          A revision is saved only when financial inputs, model events, policy
          or model version change. Same-baseline revision deltas are comparable;
          different forecast horizons are not subtracted. A methodology change
          moves the forecast without new evidence. Superseded forecasts remain
          frozen and are excluded from current performance.
        </p>
      </Card>
    </div>
  );
}
