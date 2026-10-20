import {
  collect,
  readSnapshot,
  atomicJson,
  bundledSnapshotPath,
} from "../server/minimed/collect.js";
let previous;
try {
  previous = await readSnapshot();
} catch {
  /* First collection has no fallback. */
}
try {
  const snapshot = await collect({
    fromDownloaded: process.argv.includes("--from-downloaded"),
    previous,
  });
  if (process.argv.includes("--bundle"))
    await atomicJson(bundledSnapshotPath, snapshot);
  console.log(
    JSON.stringify(
      {
        version: snapshot.version,
        metrics: snapshot.metrics.length,
        reviews: snapshot.reviews.length,
        sources: snapshot.sources.map((s) => ({ id: s.id, status: s.status })),
        reconciliation: snapshot.reconciliation,
      },
      null,
      2,
    ),
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
