import { collectMarket } from "./market.js";
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { SOURCES } from "./sources.js";
import { normalize } from "./normalize.js";

const cache = resolve(process.env.MINIMED_DATA_DIR || ".minimed");
export const bundledSnapshotPath = resolve("data/minimed/snapshot.json");
export async function readSnapshot() {
  try {
    return JSON.parse(await readFile(`${cache}/snapshot.json`, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return JSON.parse(await readFile(bundledSnapshotPath, "utf8"));
  }
}

export async function atomicJson(path, value) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2));
  await rename(tmp, path);
}

// Fixed source allowlist; callers cannot turn refresh into an arbitrary URL fetch.
export async function collect({
  fromDownloaded = false,
  fetcher = fetch,
  previous = null,
  directory = cache,
} = {}) {
  await mkdir(`${directory}/raw`, { recursive: true });
  const raw = {},
    states = {};
  for (const source of SOURCES) {
    try {
      let text;
      if (fromDownloaded)
        text = await readFile(
          `${directory}/raw/${source.id}.${source.format}`,
          "utf8",
        );
      else {
        const response = await fetcher(source.url, {
          signal: AbortSignal.timeout(20000),
          headers: {
            "User-Agent":
              process.env.SEC_USER_AGENT || "MiniMedResearchPrototype/0.1",
            Accept: source.format === "json" ? "application/json" : "text/html",
          },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        text = await response.text();
        if (text.length > 12_000_000)
          throw new Error("Response exceeds 12 MB limit");
        if (source.format === "json") JSON.parse(text);
      }
      const hash = createHash("sha256").update(text).digest("hex");
      const rawFile = `raw/${source.id}-${hash.slice(0, 16)}.${source.format}`;
      await writeFile(`${directory}/${rawFile}`, text);
      raw[source.id] = text;
      states[source.id] = {
        status: "ok",
        retrievedAt: new Date().toISOString(),
        hash,
        rawFile,
        error: null,
      };
    } catch (e) {
      // Failed collectors never fabricate rows or replace the last successful snapshot.
      const old = previous?.sources.find((s) => s.id === source.id);
      if (!old?.rawFile)
        throw new Error(
          `${source.name}: ${e.message}. Last reviewed snapshot retained.`,
        );
      raw[source.id] = await readFile(`${directory}/${old.rawFile}`, "utf8");
      states[source.id] = {
        ...old,
        status: "stale",
        error: e.message,
        attemptedAt: new Date().toISOString(),
      };
    }
  }
  const snapshot = normalize(raw, states);
  if (snapshot.reconciliation.some((r) => r.status === "mismatch"))
    throw new Error("SEC XBRL reconciliation failed. Snapshot not promoted.");
  snapshot.market = await collectMarket({
    previous: previous?.market,
    fetcher,
    directory,
    fromDownloaded,
  });
  snapshot.version = createHash("sha256")
    .update(
      JSON.stringify({
        core: snapshot.version,
        history: snapshot.revenueHistory,
        revenueFacts: snapshot.revenueFacts,
        market: snapshot.market.map((p) => p.hash || p.status),
      }),
    )
    .digest("hex")
    .slice(0, 16);
  await atomicJson(`${directory}/snapshot.json`, snapshot);
  return snapshot;
}
