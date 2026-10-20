import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { COMPANY_ADAPTERS, companyIdentityMatches, secCompanyFactsUrl } from "../../shared/minimed/companies.js";

export const PEERS = COMPANY_ADAPTERS.filter((company) => company.role === "peer");

// Only standalone quarters: never mistake six/nine-month cumulative facts for quarters.
export function revenueHistory(
  facts,
  asOf = new Date().toISOString().slice(0, 10),
) {
  const gaap = facts.facts?.["us-gaap"] || {};
  const tags = [
    "RevenueFromContractWithCustomerExcludingAssessedTax",
    "SalesRevenueNet",
    "Revenues",
  ];
  const rows = new Map();
  for (const tag of tags) {
    for (const f of gaap[tag]?.units?.USD || []) {
      const days = (Date.parse(f.end) - Date.parse(f.start)) / 86400000;
      if (
        days < 70 ||
        days > 110 ||
        !Number.isFinite(days) ||
        !Number.isFinite(f.val) ||
        f.val < 0 ||
        !f.filed ||
        f.filed > asOf ||
        !["10-Q", "10-K", "10-Q/A", "10-K/A"].includes(f.form)
      )
        continue;
      const old = rows.get(f.end);
      if (!old || (old.tag === tag && f.filed > old.filed))
        rows.set(f.end, {
          start: f.start,
          end: f.end,
          revenue: f.val / 1e6,
          filed: f.filed,
          accession: f.accn,
          tag,
          url: `https://www.sec.gov/Archives/edgar/data/${Number(facts.cik)}/${f.accn.replaceAll("-", "")}/${f.accn}-index.html`,
        });
    }
  }
  return [...rows.values()]
    .sort((a, b) => a.end.localeCompare(b.end))
    .map((row, _, all) => {
      const previous = all.find(
        (p) =>
          Math.abs((Date.parse(row.end) - Date.parse(p.end)) / 86400000 - 365) <
          10,
      );
      return {
        ...row,
        yoy:
          previous?.revenue > 0
            ? (row.revenue / previous.revenue - 1) * 100
            : null,
      };
    });
}

export async function collectMarket({
  previous = [],
  fetcher = fetch,
  directory,
  fromDownloaded = false,
} = {}) {
  const results = [];
  for (const peer of PEERS) {
    const old = previous.find(
      (p) =>
        p.id === peer.id &&
        companyIdentityMatches(peer.id, p),
    );
    if (fromDownloaded) {
      if (old) results.push(old);
      continue;
    }
    const url = secCompanyFactsUrl(peer.id);
    try {
      const response = await fetcher(url, {
        signal: AbortSignal.timeout(20000),
        headers: {
          "User-Agent":
            process.env.SEC_USER_AGENT || "MiniMedResearchPrototype/0.1",
        },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw = await response.text();
      if (raw.length > 12000000) throw new Error("Response too large");
      const facts = JSON.parse(raw);
      if (
        !companyIdentityMatches(peer.id, facts)
      )
        throw new Error("Company identity mismatch");
      const quarters = revenueHistory(facts).slice(-16);
      if (!quarters.length) throw new Error("No comparable quarterly facts");
      const hash = createHash("sha256").update(raw).digest("hex");
      if (directory) {
        await mkdir(`${directory}/raw`, { recursive: true });
        await writeFile(
          `${directory}/raw/${peer.id}-${hash.slice(0, 16)}.json`,
          raw,
        );
      }
      results.push({
        ...peer,
        url,
        entityName: facts.entityName,
        status: "ok",
        retrievedAt: new Date().toISOString(),
        hash,
        quarters,
      });
    } catch (e) {
      results.push({
        ...peer,
        ...old,
        url,
        status: old ? "stale" : "unavailable",
        error: e.message,
        attemptedAt: new Date().toISOString(),
        quarters: old?.quarters || [],
      });
    }
  }
  return results;
}
