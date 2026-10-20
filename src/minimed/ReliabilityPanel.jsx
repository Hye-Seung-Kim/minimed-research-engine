import { useState } from "react";
import { INTERVAL_EVALUATION } from "../../shared/minimed/interval-policy.js";
const money = (n) =>
  Number.isFinite(n)
    ? `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(1)}m`
    : "Not measured";
const percent = (n) =>
  Number.isFinite(n) ? `${(n * 100).toFixed(1)}%` : "Not measured";
function Section({ title, children }) {
  return (
    <section className="mm-panel">
      <div className="mm-panel-head">
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}
function Gates({ gates }) {
  return (
    <ul className="mm-reliability-gates">
      {gates.map((g) => (
        <li key={g.name}>
          <span className={g.pass ? "mm-good" : "mm-risk"}>
            {g.pass ? "Passed" : "Pending"}
          </span>
          <span>{g.name === "One-quarter interval cases" ? "Historical modeled-range cases (+1Q)" : g.name}</span>
          <strong>
            {g.name.startsWith("Lower")
              ? percent(g.actual)
              : `${g.actual} / ${g.required}`}
          </strong>
        </li>
      ))}
    </ul>
  );
}
function ErrorChart({ rows }) {
  if (!rows.length)
    return (
      <p className="mm-empty">No eligible observations for this selection.</p>
    );
  const W = 760,
    H = 220,
    L = 70,
    R = 25,
    T = 20,
    B = 50;
  const lo =
    Math.floor(
      Math.min(...rows.flatMap((r) => [r.actual, r.prediction.p50])) / 50,
    ) *
      50 -
    20;
  const hi =
    Math.ceil(
      Math.max(...rows.flatMap((r) => [r.actual, r.prediction.p50])) / 50,
    ) *
      50 +
    20;
  const x = (i) => L + ((i + 0.5) / rows.length) * (W - L - R),
    y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  return (
    <svg
      className="mm-chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Historical predicted versus actual quarterly revenue"
    >
      {[0, 0.5, 1].map((v) => (
        <g key={v}>
          <line
            className="mm-gridline"
            x1={L}
            x2={W - R}
            y1={y(lo + (hi - lo) * v)}
            y2={y(lo + (hi - lo) * v)}
          />
          <text x={L - 8} y={y(lo + (hi - lo) * v) + 4} textAnchor="end">
            ${Math.round(lo + (hi - lo) * v)}
          </text>
        </g>
      ))}
      {rows.map((r, i) => (
        <g key={`${r.cutoff}:${r.period}`}>
          <title>
            {r.period}, origin {r.cutoff}: prediction {money(r.prediction.p50)},
            actual {money(r.actual)}
          </title>
          <line
            x1={x(i)}
            x2={x(i)}
            y1={y(r.actual)}
            y2={y(r.prediction.p50)}
            stroke="#b87536"
            strokeWidth="3"
          />
          <circle cx={x(i)} cy={y(r.actual)} r="6" fill="#206347" />
          <rect
            x={x(i) - 5}
            y={y(r.prediction.p50) - 5}
            width="10"
            height="10"
            fill="#b87536"
          />
          <text x={x(i)} y={H - 25} textAnchor="middle">
            {r.period}
          </text>
          <text x={x(i)} y={H - 8} textAnchor="middle">
            +{r.horizon}Q
          </text>
        </g>
      ))}
    </svg>
  );
}
export function ForecastReliabilitySummary({ value, onValidation }) {
  if (!value) return null;
  const reference = value.summaries.find((m) => m.id === "reference");
  return (
    <Section title="Forecast reliability">
      <div className="mm-callout">
        <strong>
          {value.status === "insufficient-evidence"
            ? "Insufficient evidence for an accuracy claim"
            : "Provisional retrospective evidence"}
        </strong>
        <p>
          {reference?.cases || 0} one-quarter reference test(s). The same-origin
          last-quarter benchmark has MAE {money(value.paired.benchmarkMae)}; the
          reference has MAE {money(value.paired.candidateMae)}. These are
          development results.
        </p>
      </div>
      <Gates gates={value.gates} />
      <p className="mm-fine">{INTERVAL_EVALUATION.historical} {INTERVAL_EVALUATION.gate}</p>
      <p className="mm-fine">{value.note}</p>
      <div className="mm-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Horizon</th>
              <th>Reference tests</th>
              <th>MAE</th>
              <th>Historical 90% range inclusion</th>
            </tr>
          </thead>
          <tbody>
            {value.byHorizon.map((h) => (
              <tr key={h.horizon}>
                <td>
                  +{h.horizon} quarter{h.horizon > 1 ? "s" : ""}
                </td>
                <td>{h.cases}</td>
                <td>{money(h.mae)}</td>
                <td>
                  {h.intervalCases
                    ? `${percent(h.coverage90)} (n=${h.intervalCases}; descriptive)`
                    : "Not measured"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="mm-secondary" onClick={onValidation}>
        Open validation details
      </button>
    </Section>
  );
}
export function IntervalSensitivity({ value }) {
  const report = value?.intervalSensitivity;
  if (!report) return null;
  const horizons = report.scenarios[0]?.horizons || [];
  return <Section title="How shock assumptions change the range">
    <p className="mm-description">The main forecast assumes independent Gaussian shocks. This comparison asks what happens if shocks persist, reverse, or occasionally become larger.</p>
    {report.status === "unavailable" ? <p className="mm-callout">There is too little publication-dated history to estimate the shock scale. These alternatives cannot yet be measured; the fan contains parameter uncertainty only.</p> : <div className="mm-table-wrap"><table>
      <thead><tr><th>Future shock assumption</th>{horizons.map((h) => <th key={h.horizon}>+{h.horizon}Q · 90% modeled range</th>)}</tr></thead>
      <tbody>{report.scenarios.map((s) => <tr key={s.id}><td><details><summary>{s.label}</summary><p className="mm-fine" style={{ whiteSpace: "normal", maxWidth: 330 }}>{s.description}</p></details></td>{s.horizons.map((h) => <td key={h.horizon} title={`Median ${money(h.p50)}`}>{money(h.p05)}–{money(h.p95)}</td>)}</tr>)}</tbody>
    </table></div>}
    <p className="mm-fine">{report.note} These are sensitivity ranges, not measured prediction accuracy.</p>
  </Section>;
}

export function StructuralStress({ value }) {
  if (!value) return null;
  return (
    <Section title="Sensitivity to unobserved renewals and churn">
      <p className="mm-description">
        The fan chart holds renewal share and churn fixed. These stress tests
        vary both assumptions and show how much the median can move. The range
        has no assigned probability.
      </p>
      <div className="mm-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Renewal share</th>
              <th>Quarterly churn</th>
              <th>Next quarter</th>
              <th>Terminal quarter</th>
            </tr>
          </thead>
          <tbody>
            {value.stressScenarios.map((s) => (
              <tr key={s.label}>
                <td>{s.label}</td>
                <td>{s.change.renewalShare ?? 55}%</td>
                <td>{s.change.churn ?? 1}%</td>
                <td>{money(s.quarterly[0].median)}</td>
                <td>{money(s.quarterly.at(-1).median)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mm-fine">
        These bounds are explicit research assumptions, not fitted uncertainty
        estimates. Product margins and future currency movements remain
        additional sources of error.
      </p>
    </Section>
  );
}
export function BacktestReport({ report }) {
  const [method, setMethod] = useState("reference"),
    [horizon, setHorizon] = useState("1");
  const r = report.backtest;
  if (!r) return null;
  const rows = r.cases.filter(
    (c) =>
      c.method === method &&
      (horizon === "all" || c.horizon === Number(horizon)),
  );
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `minimed-validation-${report.dataVersion}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <Section title="Validation status">
        <div className="mm-callout">
          <strong>
            {r.status === "insufficient-evidence"
              ? "Insufficient evidence"
              : "Provisional evidence"}
          </strong>
          <p>
            {r.historyCount} reconstructed revenue quarters,{" "}
            {r.contiguousHistory} contiguous quarters. Operating inputs still
            support fewer structural tests.
          </p>
        </div>
        <Gates gates={r.gates} />
        <p className="mm-fine">{INTERVAL_EVALUATION.historical} {INTERVAL_EVALUATION.gate}</p>
        <p className="mm-fine">
          These are minimum review gates, not statistical guarantees. Policy
          changes inspected against these holdouts require independent future
          results.
        </p>
        <button className="mm-secondary" onClick={download}>
          Download validation report
        </button>
        <p className="mm-fine">
          Snapshot {report.dataVersion} · model {report.modelVersion} · policy {report.policyVersion || "unrecorded"} · as of{" "}
          {r.asOf}
        </p>
      </Section>
      <Section title="One-quarter accuracy by method">
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Method</th>
                <th>Cases / origins</th>
                <th>MAE</th>
                <th>RMSE</th>
                <th>MAPE</th>
                <th>Bias</th>
                <th>Historical 90% range inclusion</th>
                <th>Interval score ↓</th>
              </tr>
            </thead>
            <tbody>
              {r.methods.map((m) => (
                <tr key={m.id}>
                  <td>{m.label}</td>
                  <td>
                    {m.cases} / {m.origins}
                  </td>
                  <td>{money(m.mae)}</td>
                  <td>{money(m.rmse)}</td>
                  <td>
                    {Number.isFinite(m.mape)
                      ? `${m.mape.toFixed(2)}%`
                      : "Not measured"}
                  </td>
                  <td>{money(m.bias)}</td>
                  <td>
                    {m.intervalCases
                      ? `${percent(m.coverage90)} (n=${m.intervalCases})`
                      : "Not measured"}
                  </td>
                  <td>{money(m.intervalScore90)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mm-fine">
          MAE: mean absolute error. RMSE gives larger errors more weight. Bias =
          predicted − actual. Lower interval scores reward narrow ranges and
          penalize misses. Different case counts are not directly comparable.
        </p>
        <p className="mm-description">
          On {r.paired.cases} matched one-quarter case(s), reference MAE is{" "}
          {money(r.paired.candidateMae)} and last-quarter MAE is{" "}
          {money(r.paired.benchmarkMae)}. The currency-basis correction changes
          MAE from {money(r.basisComparison.benchmarkMae)} to{" "}
          {money(r.basisComparison.candidateMae)} on {r.basisComparison.cases}{" "}
          paired case(s). This is a development comparison.
        </p>
      </Section>
      <Section title="Predictions and first-release actuals">
        <div className="mm-validation-filters">
          <label>
            Method
            <select value={method} onChange={(e) => setMethod(e.target.value)}>
              {r.methods.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Horizon
            <select
              value={horizon}
              onChange={(e) => setHorizon(e.target.value)}
            >
              <option value="all">All horizons</option>
              {r.byHorizon.map((h) => (
                <option key={h.horizon} value={h.horizon}>
                  +{h.horizon} quarter(s)
                </option>
              ))}
            </select>
          </label>
        </div>
        <ErrorChart rows={rows} />
        <p className="mm-fine">
          Green circle: actual. Amber square: predicted median. No
          later-released training records enter a historical origin.
        </p>
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Training through / cutoff</th>
                <th>Target</th>
                <th>Median</th>
                <th>Actual</th>
                <th>Error</th>
                <th>90% range</th>
                <th>Covered</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={`${c.cutoff}:${c.period}`}>
                  <td>
                    {c.trainThrough}
                    <br />
                    {c.cutoff}
                  </td>
                  <td>
                    {c.period} (+{c.horizon}Q)
                  </td>
                  <td>{money(c.prediction.p50)}</td>
                  <td>
                    <a href={c.actualSource} target="_blank" rel="noreferrer">
                      {money(c.actual)}
                    </a>
                  </td>
                  <td>{money(c.error)}</td>
                  <td>
                    {Number.isFinite(c.prediction.p05)
                      ? `${money(c.prediction.p05)}–${money(c.prediction.p95)}`
                      : "Not estimated"}
                  </td>
                  <td>
                    {c.covered90 === null
                      ? "Not estimated"
                      : c.covered90
                        ? "Yes"
                        : "No"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>Skipped tests ({r.skipped.length})</summary>
          <div className="mm-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Method</th>
                  <th>Cutoff</th>
                  <th>Target</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {r.skipped.map((s) => (
                  <tr key={`${s.method}:${s.cutoff}:${s.period}`}>
                    <td>{s.method}</td>
                    <td>{s.cutoff}</td>
                    <td>{s.period}</td>
                    <td>{s.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Section>
      <Section title="Quarterly revenue evidence">
        <div className="mm-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Fiscal quarter</th>
                <th>Revenue</th>
                <th>Vintage available</th>
                <th>Extraction</th>
              </tr>
            </thead>
            <tbody>
              {r.history.map((h) => (
                <tr key={h.period}>
                  <td>{h.period}</td>
                  <td>{money(h.revenue)}</td>
                  <td>{h.availableAt}</td>
                  <td>
                    <details>
                      <summary>{h.method}</summary>
                      {h.components?.length ? (
                        h.components.map((c, i) => (
                          <p key={i}>
                            <a href={c.url} target="_blank" rel="noreferrer">
                              {c.start} to {c.end}: {money(c.revenue)} · filed{" "}
                              {c.availableAt}
                            </a>
                          </p>
                        ))
                      ) : (
                        <a href={h.url} target="_blank" rel="noreferrer">
                          Source release
                        </a>
                      )}
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mm-fine">
          Cumulative differences are derived from adjacent fiscal durations. The
          availability date is at least the latest operand filing date. A
          historical quarter disclosed later cannot be used earlier.
        </p>
      </Section>
      <Section title="Interpretation and limits">
        <ul>
          {r.limitations.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </Section>
    </>
  );
}
