import { useEffect, useState } from "react";
import { ArrowSquareOut, Plus, Archive, ArrowClockwise } from "@phosphor-icons/react";
import { COMPARISON_BASES } from "../../shared/minimed/comparisons.js";
import "./comparison.css";
const API = "/api/minimed/comparisons";
const money = (n) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 1 })}m`;
const number = (n, basis) => basis === "reported-usd-m" ? money(n) : `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
async function request(path = "", options = {}) {
  const response = await fetch(API + path, options);
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || "Could not update benchmarks");
  return value;
}
const signed = (n) => `${n >= 0 ? "+" : "−"}${money(Math.abs(n))}`;
const ordinal = (n) => { const r = Math.round(n), s = r % 100 >= 11 && r % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][r % 10] || "th"; return `${r}${s}`; };
function RangePosition({ comparison }) {
  const { interval, benchmarkMidpoint: mid, benchmarkPercentile: pct } = comparison;
  const lo = Math.min(interval.p05, mid), hi = Math.max(interval.p95, mid), x = (v) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  return <div className={`mm-range-position ${comparison.judgment}`}>
    <div className="mm-range-track" aria-hidden="true">
      <span className="mm-range-band" style={{ left: x(interval.p05), width: `calc(${x(interval.p95)} - ${x(interval.p05)})` }} />
      <span className="mm-range-iqr" style={{ left: x(interval.p25), width: `calc(${x(interval.p75)} - ${x(interval.p25)})` }} />
      <span className="mm-range-mark model" style={{ left: x(comparison.modelValue) }} />
      <span className="mm-range-mark benchmark" style={{ left: x(mid) }} />
    </div>
    <p><strong>{comparison.judgment === "inside-range" ? "Inside the model's 90% range" : "Outside the model's 90% range"}</strong> · benchmark at the {ordinal(pct)} percentile of simulated outcomes. 90% range {money(interval.p05)}–{money(interval.p95)}.</p>
    <p>{comparison.judgmentNote}</p>
  </div>;
}
function GapBridge({ explanation: e }) {
  const unit = (lever, v) => `${v.toFixed(lever.id === "attachment" ? 1 : 2)}${lever.unit === "%" ? "%" : "% / yr"}`;
  return <details className="mm-gap-bridge" open>
    <summary>What drives the gap</summary>
    <table>
      <tbody>
        <tr><td>Starting point<small>{e.anchorNote}</small></td><td>{money(e.anchor)}</td></tr>
        {e.contributions.map((c) => <tr key={c.id}><td>{c.label}<small>{c.detail}</small></td><td>{signed(c.value)}</td></tr>)}
        <tr><td>Simulation adjustment<small>Monte Carlo median less the deterministic central path.</small></td><td>{signed(e.monteCarlo)}</td></tr>
        <tr className="mm-gap-total"><td>Model median</td><td>{money(e.modelMedian)}</td></tr>
        <tr><td>Benchmark midpoint</td><td>{money(e.benchmark)}</td></tr>
        <tr className="mm-gap-total"><td>Gap</td><td>{signed(e.gap)}</td></tr>
      </tbody>
    </table>
    <h4>To match the benchmark, one assumption alone would need to be (approximate)</h4>
    <ul>
      {e.levers.map((l) => <li key={l.id}><span>{l.label}</span><strong>{l.reachable ? unit(l, l.required) : `Not reachable within ${l.range[0]}–${l.range[1]}`}</strong><small>Reference policy: {unit(l, l.policyValue)}</small></li>)}
      {e.uniformUplift !== null && <li><span>Uniform uplift on forecast quarters</span><strong>{e.uniformUplift >= 0 ? "+" : ""}{(e.uniformUplift * 100).toFixed(2)}%</strong><small>Any unmodelled driver, such as consumables pricing</small></li>}
    </ul>
    <p className="mm-fine">{e.note}</p>
  </details>;
}
export function GuidanceComparison({ forecast, data }) {
  const [result, setResult] = useState(null), [error, setError] = useState("");
  const [open, setOpen] = useState(false), [saving, setSaving] = useState(false);
  const [basis, setBasis] = useState("reported-usd-m"), [showArchived, setShowArchived] = useState(false);
  const forecastId = forecast?.id, dataVersion = data?.version;
  useEffect(() => {
    const controller = new AbortController();
    request("", { signal: controller.signal }).then((value) => { setResult(value); setError(""); }).catch((e) => { if (e.name !== "AbortError") setError(e.message); });
    return () => controller.abort();
  }, [forecastId, dataVersion]);
  async function reload() {
    try { setResult(await request()); setError(""); } catch (e) { setError(e.message); }
  }
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget, fields = Object.fromEntries(new FormData(form));
    setSaving(true); setError("");
    try {
      await request("", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...fields, companyId: "minimed", metric: "revenue", low: Number(fields.low), high: Number(fields.high), approximate: fields.approximate === "on" }) });
      await reload(); setOpen(false); form.reset();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  async function archive(id) {
    setSaving(true);
    try { await request(`/${encodeURIComponent(id)}`, { method: "DELETE" }); await reload(); }
    catch (e) { setError(e.message); } finally { setSaving(false); }
  }
  const rows = (result?.rows || []).filter((row) => showArchived || row.status !== "archived");
  const consensusCount = result?.rows.filter((row) => row.kind === "consensus" && row.status !== "archived").length || 0;
  return (
    <section className="mm-panel mm-comparison" aria-labelledby="guidance-comparison-title">
      <div className="mm-panel-head">
        <div><p className="mm-eyebrow">OUTSIDE EXPECTATIONS</p><h2 id="guidance-comparison-title">Guidance & consensus</h2></div>
        <button className="mm-secondary" onClick={() => setOpen(!open)} aria-expanded={open}><Plus size={15} />{open ? "Close entry" : "Add benchmark"}</button>
      </div>
      <p className="mm-comparison-intro">Compare the same fiscal period, revenue definition, and currency. Company guidance is distinct from analyst consensus; each entry keeps its source and publication date.</p>
      {consensusCount === 0 && <p className="mm-comparison-note">No analyst consensus has been entered. Add a dated consensus source to measure your view against it.</p>}
      {error && <div role="alert" className="mm-comparison-error">{error}<button onClick={reload}><ArrowClockwise size={14} />Retry</button></div>}
      {open && <form className="mm-comparison-form" onSubmit={submit}>
        <h3>Record an external expectation</h3>
        <p>Enter the values published by the source. These entries are marked as user-entered and do not train or tune the forecast.</p>
        <div className="mm-comparison-fields">
          <label>Benchmark type<select name="kind" defaultValue="consensus"><option value="consensus">Analyst consensus</option><option value="guidance">Company guidance</option></select></label>
          <label>Target fiscal period<input name="targetPeriod" required placeholder="FY27 or Q2 FY27" pattern="(Q[1-4] )?FY[0-9]{2}" defaultValue={data?.baseline?.period?.match(/FY\d+/)?.[0] || "FY27"} /></label>
          <label>Measurement basis<select name="basis" value={basis} onChange={(e) => setBasis(e.target.value)}>{Object.entries(COMPARISON_BASES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Published date<input name="publishedAt" type="date" required max={new Date().toISOString().slice(0, 10)} /></label>
          <label>Low {basis === "reported-usd-m" ? "(USD million)" : "(%)"}<input name="low" type="number" step="any" required min={basis === "reported-usd-m" ? "0.000001" : "-100"} /></label>
          <label>High {basis === "reported-usd-m" ? "(USD million)" : "(%)"}<input name="high" type="number" step="any" required min={basis === "reported-usd-m" ? "0.000001" : "-100"} /></label>
          <label className="mm-comparison-wide">Publisher<input name="publisher" required maxLength={200} placeholder="Company, broker, or consensus provider" /></label>
          <label className="mm-comparison-wide">Source link<input name="url" type="url" required maxLength={2000} placeholder="https://…" /></label>
          <label className="mm-comparison-wide">Supporting excerpt<textarea name="excerpt" required maxLength={2000} rows={2} placeholder="Short excerpt showing the period, value, and definition" /></label>
          <label className="mm-comparison-wide">Notes<textarea name="note" maxLength={2000} rows={2} placeholder="Relevant currency assumptions, scope, or source limitations" /></label>
        </div>
        <label className="mm-comparison-check"><input type="checkbox" name="approximate" />Source describes these values as approximate</label>
        <p className="mm-fine">For a point estimate, enter the same low and high. Organic guidance is stored for context but requires a currency and adjustment bridge before a numerical comparison.</p>
        <button className="mm-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save benchmark"}</button>
      </form>}
      {!result && !error && <p role="status">Loading sourced benchmarks…</p>}
      <div className="mm-comparison-cards">
        {rows.map((row) => {
          const comparison = result.comparisons.find((c) => c.benchmarkId === row.id);
          const comparable = comparison?.status === "comparable";
          return <article className="mm-comparison-card" key={row.id}>
            <header><span className="mm-eyebrow">{row.kind === "guidance" ? "COMPANY GUIDANCE" : "ANALYST CONSENSUS"} · {row.targetPeriod}</span><span className="mm-comparison-tag">{row.status === "archived" ? "Archived" : row.verification === "reviewed-primary-source" ? "Primary source reviewed" : "User-entered"}</span></header>
            <h3>{row.publisher}</h3>
            <div className="mm-comparison-values">
              <div><span>{row.basis === "reported-usd-m" && row.verification === "reviewed-primary-source" ? "Company implied revenue" : COMPARISON_BASES[row.basis]}</span><strong>{row.approximate ? "≈ " : ""}{number(row.low, row.basis)}{row.low !== row.high ? ` – ${number(row.high, row.basis)}` : ""}</strong></div>
              {comparable && <div><span>Model comparison</span><strong>{money(comparison.modelValue)}</strong></div>}
            </div>
            {comparable ? <div className="mm-comparison-outcome"><strong>{Math.abs(comparison.deltaPercent).toFixed(1)}% {comparison.position === "within" ? "from midpoint · within range" : `${comparison.delta >= 0 ? "above" : "below"} midpoint`}</strong><p>{comparison.aggregation}</p><p>{comparison.caveat}</p></div> : <p className="mm-comparison-blocked">{comparison?.reasons.map((r) => r.message).join(" ") || "Comparison unavailable"}</p>}
            {comparable && comparison.distributionNote && <p className={comparison.distributionStatus === "stale" ? "mm-comparison-blocked" : "mm-fine"}>{comparison.distributionNote}</p>}
            {comparable && comparison.interval && <RangePosition comparison={comparison} />}
            {comparable && comparison.explanation?.status === "explained" && <GapBridge explanation={comparison.explanation} />}
            {comparable && comparison.explanation?.status === "unavailable" && <p className="mm-fine">Gap decomposition unavailable: {comparison.explanation.reason}</p>}
            {comparable && <details><summary>Period reconciliation</summary><ul className="mm-comparison-components">{comparison.components.map((part) => <li key={part.period}><span>{part.period} · {part.type === "actual" ? "reported" : "forecast median"}</span><strong>{money(part.value)}</strong>{part.url && <a href={part.url} target="_blank" rel="noreferrer">Source</a>}</li>)}</ul></details>}
            <footer><a href={row.url} target="_blank" rel="noreferrer">Source · {row.publishedAt} <ArrowSquareOut size={12} /></a>{row.status !== "archived" && <button disabled={saving} onClick={() => archive(row.id)} aria-label={`Archive ${row.publisher} ${row.targetPeriod} ${row.basis}`}><Archive size={13} />Archive</button>}</footer>
            <details><summary>Evidence & assumptions</summary><blockquote>{row.excerpt}</blockquote><p>{row.note}</p>{row.verifiedAt && <p className="mm-fine">Primary source checked {row.verifiedAt}. This date is not the publication date.</p>}</details>
          </article>;
        })}
      </div>
      {result && !rows.length && <p className="mm-empty">No active benchmarks. Add a published expectation to begin.</p>}
      {(result?.rows || []).some((r) => r.status === "archived") && <label className="mm-comparison-check"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />Show archived entries</label>}
    </section>
  );
}
