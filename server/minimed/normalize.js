import {
  extractRevenueFacts,
  quarterlyHistory,
} from "../../shared/minimed/history.js";
import { revenueHistory } from "./market.js";
import { load } from "cheerio";
import { createHash } from "node:crypto";
import { SOURCES } from "./sources.js";
import { classifyReview, reviewSummary } from "../../shared/minimed/reviews.js";
import { companyAdapter, companyIdentityMatches } from "../../shared/minimed/companies.js";

export function parseDocument(html) {
  const $ = load(html);
  $("script,style,ix\\:header").remove();
  const text = $("body").text().replace(/\s+/g, " ").trim();
  const rows = $("tr")
    .map((_, tr) => [
      $(tr)
        .children("td,th")
        .map((_, td) => $(td).text().replace(/\s+/g, " ").trim())
        .get()
        .filter(Boolean),
    ])
    .get();
  return { text, rows };
}

export function numericCells(row) {
  return row
    .slice(1)
    .filter((x) => /^\(?-?[\d,.]+\)?$/.test(x) || x === "—")
    .map((x) =>
      x === "—"
        ? 0
        : Number(x.replace(/[,()]/g, "")) * (x.startsWith("(") ? -1 : 1),
    );
}

function rowValue(doc, pattern, index = 0) {
  const row = doc.rows.find((r) => pattern.test(r[0]));
  const value = row && numericCells(row)[index];
  if (!Number.isFinite(value))
    throw new Error(`Required table row missing: ${pattern}`);
  return { value, excerpt: row.join(" ") };
}

function matched(doc, pattern, group = 1) {
  const m = doc.text.match(pattern);
  if (!m) throw new Error(`Required disclosure missing: ${pattern}`);
  return { value: Number(m[group].replaceAll(",", "")), excerpt: m[0] };
}

export function normalize(raw, sourceStates, now = new Date().toISOString()) {
  const docs = Object.fromEntries(
    ["annual", "quarterly", "q1", "q4", "launch", "coverage", "instinct"].map(
      (id) => [id, parseDocument(raw[id])],
    ),
  );
  const metrics = [];
  function add(
    sourceId,
    period,
    key,
    label,
    result,
    unit = "USD million",
    opts = {},
  ) {
    const source = SOURCES.find((s) => s.id === sourceId);
    const metric = {
      id: `${period}:${key}`,
      period,
      key,
      label,
      value: result.value,
      unit,
      geography: "Worldwide",
      classification: "Observed",
      sourceId,
      url: source.url,
      documentDate: source.date,
      excerpt: result.excerpt,
      extraction: "deterministic table/phrase parser",
      confidence: 1,
      ...opts,
    };
    metrics.push(metric);
    return metric.value;
  }
  const panel = [];
  for (const [sourceId, period, end, idx] of [
    ["annual", "FY24", "2024-04-26", 2],
    ["annual", "FY25", "2025-04-25", 1],
    ["annual", "FY26", "2026-04-24", 0],
    ["q4", "Q4 FY26", "2026-04-24", 0],
    ["q1", "Q1 FY27", "2026-07-31", 0],
  ]) {
    const doc = docs[sourceId];
    const entry = {
      period,
      end,
      frequency: sourceId === "annual" ? "annual" : "quarterly",
      sourceId,
      availableAt: SOURCES.find((s) => s.id === sourceId).date,
    };
    entry.revenue = add(
      sourceId,
      period,
      "revenue",
      "Net revenue",
      rowValue(doc, /^Net sales$/i, idx),
    );
    // The three-year product table has exactly three numeric entries. Avoid the change/percent table.
    const productDoc =
      sourceId === "annual"
        ? { rows: doc.rows.filter((r) => numericCells(r).length === 3) }
        : doc;
    for (const [key, pattern] of [
      ["pumpRevenue", /^Pumps$/],
      ["consumablesRevenue", /^Consumables$/],
      ["cgmRevenue", /^CGM$/],
      ["otherRevenue", /^Other\s*\(/],
    ]) {
      entry[key] = add(
        sourceId,
        period,
        key,
        key.replace("Revenue", " revenue"),
        rowValue(productDoc, pattern, idx),
      );
    }
    if (sourceId === "annual") {
      entry.nps =
        add(
          sourceId,
          period,
          "nps",
          "New pumps sold (includes renewals)",
          rowValue(doc, /^New Pumps Sold/, idx),
          "thousand pumps",
        ) * 1000;
      entry.attachment =
        add(
          sourceId,
          period,
          "attachment",
          "CGM attachment",
          rowValue(doc, /^Global CGM Attachment/, idx),
          "%",
        ) / 100;
    } else {
      entry.nps = add(
        sourceId,
        period,
        "nps",
        "New pumps sold (includes renewals)",
        matched(doc, /Worldwide NPS of ~([\d,]+)/),
        "pumps",
        { approximate: true },
      );
      entry.attachment =
        add(
          sourceId,
          period,
          "attachment",
          "CGM attachment",
          matched(doc, /Worldwide CGM Attachment Rate of (\d+)%/),
          "%",
        ) / 100;
      entry.organicGrowth =
        add(
          sourceId,
          period,
          "organicGrowth",
          "Organic revenue growth",
          matched(
            doc,
            /Worldwide net sales of \$\d+ million grew [\d.]+% as reported and ([\d.]+)% organic/,
          ),
          "%",
        ) / 100;
      const bridge = doc.rows.find(
        (r) => r[0] === "Total" && numericCells(r).length === 8,
      );
      if (!bridge) throw new Error("Organic revenue bridge missing");
      const n = numericCells(bridge);
      entry.fxAdjustment = add(
        sourceId,
        period,
        "fxAdjustment",
        "Current revenue bridge to organic basis",
        { value: n[3], excerpt: bridge.join(" ") },
      );
      entry.priorOrganicRevenue = add(
        sourceId,
        period,
        "priorOrganicRevenue",
        "Prior-year organic revenue",
        { value: n[6], excerpt: bridge.join(" ") },
      );
    }
    panel.push(entry);
  }
  const latest = panel.at(-1);
  latest.adjustedGrossProfit = add(
    "quarterly",
    latest.period,
    "adjustedGrossProfit",
    "Adjusted gross profit",
    rowValue(docs.quarterly, /^Adjusted Gross Profit \(1\)/),
  );
  latest.adjustedEbitda = add(
    "quarterly",
    latest.period,
    "adjustedEbitda",
    "Adjusted EBITDA",
    rowValue(docs.quarterly, /^Adjusted EBITDA \(1\)/),
  );
  latest.transitionCosts = add(
    "quarterly",
    latest.period,
    "transitionCosts",
    "Services provided by Medtronic",
    matched(
      docs.quarterly,
      /recognized costs of \$(\d+) million for services provided by Medtronic/,
    ),
  );
  const installedBase = add(
    "q4",
    "Q4 FY26",
    "installedBase",
    "Reported pump user base",
    matched(
      docs.q4,
      /Ended FY26 with worldwide pump users of ~([0-9]{1,3}(?:,[0-9]{3})+)/,
    ),
    "users",
    { approximate: true },
  );
  if (installedBase < 100000 || installedBase > 2000000)
    throw new Error("Pump user base outside reviewed range");
  latest.extraWeekLow =
    add(
      "q1",
      latest.period,
      "extraWeekLow",
      "Extra-week benefit (low)",
      matched(docs.q1, /approximate (\d+)-(\d+)% benefit from extra week/, 1),
      "percentage points",
    ) / 100;
  latest.extraWeekHigh =
    add(
      "q1",
      latest.period,
      "extraWeekHigh",
      "Extra-week benefit (high)",
      matched(docs.q1, /approximate (\d+)-(\d+)% benefit from extra week/, 2),
      "percentage points",
    ) / 100;
  latest.npsGrowth =
    add(
      "q1",
      latest.period,
      "npsGrowth",
      "Worldwide NPS growth YoY",
      matched(
        docs.q1,
        /Worldwide NPS of ~[\d,]+, an increase of ([\d.]+)% year over year/,
      ),
      "%",
    ) / 100;
  latest.usGrowth =
    add(
      "q1",
      latest.period,
      "usGrowth",
      "US revenue growth YoY",
      matched(docs.q1, /U\.S\. net sales of \$\d+ million grew ([\d.]+)%/),
      "%",
      { geography: "US" },
    ) / 100;

  const fda = JSON.parse(raw.fda).results.find((r) => r.k_number === "K253743");
  if (!fda || !fda.decision_date)
    throw new Error("FDA clearance record missing");
  const event = (
    id,
    date,
    label,
    type,
    sourceId,
    excerpt,
    classification = "Observed",
  ) => ({
    id,
    date,
    label,
    type,
    sourceId,
    excerpt,
    classification,
    url: SOURCES.find((s) => s.id === sourceId).url,
  });
  const events = [
    event(
      "clearance",
      fda.decision_date,
      fda.device_name,
      "clearance",
      "fda",
      `${fda.k_number}: ${fda.decision_description}`,
    ),
    event(
      "preorders",
      "2026-06-03",
      "Flex pre-orders announced",
      "announcement",
      "q4",
      matchedText(docs.q4.text, /MiniMed Flex.{0,20}pre-orders.{0,140}/),
    ),
    event(
      "launch",
      "2026-06-17",
      "Flex + Simplera commercial launch",
      "commercial availability",
      "launch",
      matchedText(
        docs.launch.text,
        /today announced its first commercial launch.{0,100}United States/,
      ),
    ),
    event(
      "coverage",
      "2026-07-22",
      "Medicare and Medicare Advantage access",
      "coverage",
      "coverage",
      matchedText(
        docs.coverage.text,
        /Medicare and Medicare Advantage beneficiaries now have access.{0,100}sensor portfolio/,
      ),
    ),
    event(
      "instinct",
      "2026-08-17",
      "Flex + Instinct US shipments",
      "sensor compatibility",
      "instinct",
      matchedText(
        docs.instinct.text,
        /MiniMed Flex.{0,100}commercially shipping.{0,100}Abbott/,
      ),
    ),
  ];
  for (const [id, pattern] of [
    ["launch", /June 17, 2026/],
    ["coverage", /July 22, 2026/],
    ["instinct", /Aug\. 17, 2026/],
  ])
    if (!pattern.test(docs[id].text))
      throw new Error(`Product-event date not verified: ${id}`);
  const entries = JSON.parse(raw.reviews).feed?.entry || [];
  const reviews = [
    ...new Map(
      entries
        .filter((r) => r["im:rating"])
        .map((r) => {
          const review = classifyReview({
            id: r.id.label,
            appId: "6759810829",
            country: "US",
            date: r.updated.label,
            rating: Number(r["im:rating"].label),
            version: r["im:version"]?.label,
            title: r.title.label,
            text: r.content.label,
            url: "https://apps.apple.com/us/app/minimed/id6759810829",
            sourceId: "reviews",
          });
          return [review.id, review];
        }),
    ).values(),
  ].filter((r) => Date.parse(r.date) <= Date.parse(now));
  const facts = JSON.parse(raw.facts);
  if (
    !companyIdentityMatches("minimed", facts)
  )
    throw new Error("SEC company identity mismatch");
  const factRows =
    facts.facts?.["us-gaap"]
      ?.RevenueFromContractWithCustomerExcludingAssessedTax?.units?.USD || [];
  const reconciliation = panel.map((p) => {
    const expectedDuration = p.frequency === "annual" ? [330, 380] : [70, 110];
    const matches = factRows.filter(
      (f) =>
        f.end === p.end &&
        f.start &&
        (Date.parse(f.end) - Date.parse(f.start)) / 86400000 >=
          expectedDuration[0] &&
        (Date.parse(f.end) - Date.parse(f.start)) / 86400000 <=
          expectedDuration[1],
    );
    const best = matches.sort((a, b) => b.filed.localeCompare(a.filed))[0];
    return {
      period: p.period,
      panel: p.revenue,
      xbrl: best ? best.val / 1e6 : null,
      filed: best?.filed || null,
      status: !best
        ? "unavailable"
        : Math.abs(best.val / 1e6 - p.revenue) <= 1
          ? "matched"
          : "mismatch",
    };
  });
  const submissions = JSON.parse(raw.submissions).filings.recent;
  const filings = submissions.form
    .map((form, i) => ({
      form,
      date: submissions.filingDate[i],
      accession: submissions.accessionNumber[i],
      url: `https://www.sec.gov/Archives/edgar/data/${Number(companyAdapter("minimed").cik)}/${submissions.accessionNumber[i].replaceAll("-", "")}/${submissions.primaryDocument[i]}`,
    }))
    .filter((f) =>
      ["10-K", "10-Q", "10-K/A", "10-Q/A", "8-K"].includes(f.form),
    );
  const sources = SOURCES.map((s) => ({ ...s, ...sourceStates[s.id] }));
  const baseline = {
    ...latest,
    installedBase,
    installedBasePeriod: "Q4 FY26",
    sourceIds: ["q1", "quarterly", "q4"],
    classification: "Derived",
    note: "Latest revenue is Q1 FY27; pump base is carried from Q4 FY26 and rolled one quarter using assumed churn and new-patient mix.",
  };
  const version = createHash("sha256")
    .update(
      JSON.stringify({
        metrics,
        events,
        reviews,
        sources: sources.map((s) => s.hash),
      }),
    )
    .digest("hex")
    .slice(0, 16);
  return {
    schemaVersion: 2,
    revenueFacts: extractRevenueFacts(facts, now.slice(0, 10)),
    version,
    retrievedAt: now,
    sources,
    metrics,
    panel,
    baseline,
    events,
    reviews,
    reviewSummary: reviewSummary(reviews, now),
    reconciliation,
    revenueHistory: revenueHistory(facts, now.slice(0, 10)),
    quarterlyRevenueHistory: quarterlyHistory({
      revenueFacts: extractRevenueFacts(facts, now.slice(0, 10)),
      panel,
      baseline,
      sources,
      retrievedAt: now,
    }),
    filings,
    limitations: [
      "New-to-company versus renewal share is not numerically verified; the split is Assumed.",
      "Quarterly history is sparse. Priors are provisional; simulation intervals are not validated confidence intervals.",
      "Product-level timing allocation and a steady-state renewal hazard are modeling assumptions.",
      "TSA savings apply only to the disclosed $95m services line. $27m transaction costs already excluded from adjusted EBITDA are not added back again.",
      "The model baseline is pinned to reviewed Q1 FY27 data. Newly discovered filings require a reviewed parser/mapping before promotion.",
    ],
  };
}

function matchedText(text, pattern) {
  const match = text.match(pattern);
  if (!match) throw new Error(`Event evidence missing: ${pattern}`);
  return match[0];
}
