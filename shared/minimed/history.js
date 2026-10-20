// Preserve SEC filing vintages: a later comparative is not evidence available earlier.
export const HISTORY_VERSION = "sec-vintages-1.0";
const DAY = 86400000;
const days = (a, b) => (Date.parse(a) - Date.parse(b)) / DAY;
const isoDate = (s) =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s;
const tags = [
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "SalesRevenueNet",
  "Revenues",
];
export function extractRevenueFacts(facts, asOf) {
  return tags.flatMap((tag) =>
    (facts.facts?.["us-gaap"]?.[tag]?.units?.USD || [])
      .filter(
        (f) =>
          isoDate(f.start) &&
          isoDate(f.end) &&
          isoDate(f.filed) &&
          f.filed <= asOf &&
          f.end <= f.filed &&
          days(f.end, f.start) >= 70 &&
          days(f.end, f.start) <= 380 &&
          Number.isFinite(f.val) &&
          f.val >= 0 &&
          ["10-Q", "10-K", "10-Q/A", "10-K/A"].includes(f.form) &&
          /^\d{10}-\d{2}-\d{6}$/.test(f.accn),
      )
      .map((f) => ({
        start: f.start,
        end: f.end,
        revenue: f.val / 1e6,
        availableAt: f.filed,
        accession: f.accn,
        tag,
        form: f.form,
        url: `https://www.sec.gov/Archives/edgar/data/${Number(facts.cik)}/${f.accn.replaceAll("-", "")}/${f.accn}-index.html`,
      })),
  );
}
export function fiscalPeriod(end, anchor) {
  const m = anchor?.period?.match(/^Q([1-4]) FY(\d+)$/);
  if (!m || !isoDate(end) || !isoDate(anchor.end)) return null;
  const offset = Math.round(days(end, anchor.end) / 91.3125);
  if (Math.abs(days(end, anchor.end) - offset * 91.3125) > 20) return null;
  const index = Number(m[2]) * 4 + Number(m[1]) - 1 + offset;
  return `Q${(((index % 4) + 4) % 4) + 1} FY${Math.floor(index / 4)}`;
}
// Reconstruct only adjacent fiscal durations. Nine months are never treated as a quarter.
function secQuarters(facts, cutoff) {
  const chosen = new Map();
  for (const f of [...facts]
    .filter((f) => f.availableAt <= cutoff)
    .sort((a, b) => a.availableAt.localeCompare(b.availableAt))) {
    const key = `${f.tag}:${f.start}:${f.end}`;
    chosen.set(key, {
      ...f,
      method: "SEC standalone quarter",
      components: [f],
    });
  }
  const periods = [...chosen.values()];
  // 9m − Q3 yields 6m; that 6m − Q1 can yield Q2 once Q1 is actually public.
  for (const f of periods.slice()) {
    for (const q of periods.filter(
      (r) =>
        r.tag === f.tag &&
        r.end === f.end &&
        days(r.end, r.start) >= 70 &&
        days(r.end, r.start) <= 110,
    )) {
      const span = days(q.start, f.start);
      if (span < 150 || span > 210 || f.revenue < q.revenue) continue;
      periods.push({
        ...f,
        end: new Date(Date.parse(q.start) - DAY).toISOString().slice(0, 10),
        revenue: f.revenue - q.revenue,
        availableAt: [f.availableAt, q.availableAt].sort().at(-1),
        method: "SEC cumulative difference",
        components: [...f.components, ...q.components],
      });
    }
  }
  const result = periods.filter(
    (f) => days(f.end, f.start) >= 70 && days(f.end, f.start) <= 110,
  );
  for (const full of periods)
    for (const part of periods) {
      if (
        full.tag !== part.tag ||
        full.start !== part.start ||
        full.end <= part.end ||
        days(full.end, part.end) < 70 ||
        days(full.end, part.end) > 110 ||
        full.revenue < part.revenue
      )
        continue;
      result.push({
        ...full,
        start: new Date(Date.parse(part.end) + DAY).toISOString().slice(0, 10),
        revenue: full.revenue - part.revenue,
        availableAt: [full.availableAt, part.availableAt].sort().at(-1),
        method: "SEC cumulative difference",
        components: [...full.components, ...part.components],
      });
    }
  return result;
}
export function quarterlyHistory(
  snapshot,
  asOf = snapshot.retrievedAt.slice(0, 10),
) {
  const facts = snapshot.revenueFacts || [];
  const rows = [
    ...secQuarters(facts, asOf),
    ...(snapshot.revenueHistory || [])
      .filter((r) => !facts.length && r.filed <= asOf)
      .map((r) => ({
        ...r,
        availableAt: r.filed,
        method: "SEC standalone quarter",
        components: [],
      })),
    ...snapshot.panel
      .filter((p) => p.frequency === "quarterly" && p.availableAt <= asOf)
      .map((p) => ({
        ...p,
        method: "Reviewed earnings release",
        url: snapshot.sources?.find((s) => s.id === p.sourceId)?.url,
        components: [],
        priority: 1,
      })),
  ];
  const byEnd = new Map();
  for (const r of rows) {
    if (
      !isoDate(r.end) ||
      !isoDate(r.availableAt) ||
      r.end > asOf ||
      !Number.isFinite(r.revenue) ||
      r.revenue <= 0
    )
      continue;
    const period = r.period || fiscalPeriod(r.end, snapshot.baseline);
    if (!period) continue;
    const old = byEnd.get(r.end);
    // Prefer newer vintages; direct observations beat differences on the same day.
    const rank = (v) =>
      v.priority || (v.method === "SEC standalone quarter" ? 0 : -1);
    if (
      !old ||
      r.availableAt > old.availableAt ||
      (r.availableAt === old.availableAt && rank(r) > rank(old))
    )
      byEnd.set(r.end, { ...r, period });
  }
  return [...byEnd.values()].sort((a, b) => a.end.localeCompare(b.end));
}
export function firstReleaseHistory(snapshot) {
  const cutoff = snapshot.retrievedAt.slice(0, 10);
  const dates = [
    ...new Set([
      ...(snapshot.revenueFacts || []).map((r) => r.availableAt),
      ...(snapshot.revenueHistory || []).map((r) => r.filed),
      ...snapshot.panel
        .filter((p) => p.frequency === "quarterly")
        .map((p) => p.availableAt),
    ]),
  ]
    .filter((d) => d <= cutoff)
    .sort();
  const first = new Map();
  for (const date of dates)
    for (const row of quarterlyHistory(snapshot, date)) {
      if (!first.has(row.end)) first.set(row.end, row);
    }
  return [...first.values()].sort((a, b) => a.end.localeCompare(b.end));
}
export function forecastPeriod(baselinePeriod, offset) {
  const match = baselinePeriod.match(/^Q([1-4]) FY(\d+)$/);
  if (!match) throw new Error("Unknown baseline fiscal period");
  const q = Number(match[1]) - 1 + offset;
  return `Q${(q % 4) + 1} FY${Number(match[2]) + Math.floor(q / 4)}`;
}
// The fiscal year ends on the last Friday of April. The FY24–FY26 year ends and the
// 14-week Q1 FY27 in SEC data confirm this; a 53-week year carries its extra week in Q1.
export function fiscalYearEnd(year) {
  const d = new Date(Date.UTC(year, 3, 30));
  d.setUTCDate(30 - ((d.getUTCDay() + 2) % 7));
  return d.toISOString().slice(0, 10);
}
export function quarterWeeks(period) {
  const m = period?.match(/^Q([1-4]) FY(\d+)$/);
  if (!m) return null;
  if (m[1] !== "1") return 13;
  const year = 2000 + Number(m[2]);
  return days(fiscalYearEnd(year), fiscalYearEnd(year - 1)) / 7 - 39;
}
export function quarterDistance(from, to) {
  const a = from?.match(/^Q([1-4]) FY(\d+)$/),
    b = to?.match(/^Q([1-4]) FY(\d+)$/);
  return a && b
    ? (Number(b[2]) - Number(a[2])) * 4 + Number(b[1]) - Number(a[1])
    : null;
}
