import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { companyIdentityMatches, secCompanyFactsUrl } from "../shared/minimed/companies.js";
import {
  readSnapshot,
  atomicJson,
  bundledSnapshotPath,
} from "../server/minimed/collect.js";
import {
  HISTORY_VERSION,
  extractRevenueFacts,
  quarterlyHistory,
} from "../shared/minimed/history.js";
const url = secCompanyFactsUrl("minimed");
try {
  let raw;
  const index = process.argv.indexOf("--file");
  if (index >= 0) {
    if (!process.argv[index + 1])
      throw new Error("--file requires a downloaded SEC JSON path");
    raw = await readFile(resolve(process.argv[index + 1]), "utf8");
  } else {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      headers: {
        "User-Agent":
          process.env.SEC_USER_AGENT || "MiniMedResearchPrototype/0.2",
      },
    });
    if (!response.ok) throw new Error(`SEC HTTP ${response.status}`);
    raw = await response.text();
  }
  if (raw.length > 12000000) throw new Error("SEC response exceeds 12 MB");
  const facts = JSON.parse(raw);
  if (
    !companyIdentityMatches("minimed", facts)
  )
    throw new Error("SEC company identity mismatch");
  const snapshot = await readSnapshot(),
    now = new Date().toISOString();
  const revenueFacts = extractRevenueFacts(facts, now.slice(0, 10));
  if (!revenueFacts.length)
    throw new Error("No supported revenue facts; previous snapshot retained");
  const hash = createHash("sha256").update(raw).digest("hex");
  const directory = resolve(process.env.MINIMED_DATA_DIR || ".minimed");
  await mkdir(`${directory}/raw`, { recursive: true });
  const rawFile = `raw/facts-${hash.slice(0, 16)}.json`;
  const { writeFile } = await import("node:fs/promises");
  await writeFile(`${directory}/${rawFile}`, raw);
  const changed =
    JSON.stringify(snapshot.revenueFacts) !== JSON.stringify(revenueFacts);
  snapshot.revenueFacts = revenueFacts;
  snapshot.schemaVersion = 2;
  snapshot.retrievedAt = now;
  snapshot.historyRevision = {
    version: HISTORY_VERSION,
    hash,
    url,
    checkedAt: now,
  };
  snapshot.sources = snapshot.sources.map((s) =>
    s.id === "facts"
      ? { ...s, status: "ok", hash, rawFile, retrievedAt: now, error: null }
      : s,
  );
  snapshot.quarterlyRevenueHistory = quarterlyHistory(snapshot);
  if (changed)
    snapshot.version = createHash("sha256")
      .update(
        JSON.stringify({
          previous: snapshot.version,
          revenueFacts,
          historyVersion: HISTORY_VERSION,
        }),
      )
      .digest("hex")
      .slice(0, 16);
  await atomicJson(`${directory}/snapshot.json`, snapshot);
  if (process.argv.includes("--bundle"))
    await atomicJson(bundledSnapshotPath, snapshot);
  console.log(
    JSON.stringify(
      {
        version: snapshot.version,
        changed,
        quarters: snapshot.quarterlyRevenueHistory.map(
          ({ period, revenue, availableAt, method }) => ({
            period,
            revenue,
            availableAt,
            method,
          }),
        ),
        baseline: snapshot.baseline.period,
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
