// Export the local demo state (snapshot + stored documents) so a fresh deployed server can start from it.
// Usage: node scripts/export-demo-state.mjs [--out deploy/demo-state.json]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const dir = resolve(process.env.MINIMED_DATA_DIR || ".minimed");
const out = resolve(process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : "deploy/demo-state.json");
// Simulation runs are large, regenerated on demand and only needed to replay saved scenarios.
const skip = new Set(["runs"]);

const db = new DatabaseSync(resolve(dir, "minimed.sqlite"), { readOnly: true });
const documents = db
  .prepare("SELECT bucket, id, value FROM documents ORDER BY bucket, id")
  .all()
  .filter((r) => !skip.has(r.bucket))
  .map((r) => ({ bucket: r.bucket, id: r.id, value: JSON.parse(r.value) }));
db.close();
const snapshot = JSON.parse(await readFile(resolve(dir, "snapshot.json"), "utf8"));

await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ exportedAt: new Date().toISOString(), snapshot, documents }));
console.log(`Wrote ${out}: snapshot ${snapshot.version}, ${documents.length} documents`);
