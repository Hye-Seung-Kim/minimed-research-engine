import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { atomicJson } from "../server/minimed/collect.js";
import { readEffectiveSnapshot as readSnapshot } from "../server/minimed/effective-snapshot.js";
import { evaluate } from "../shared/minimed/evaluate.js";
const snapshot = await readSnapshot();
const report = { ...evaluate(snapshot), generatedAt: new Date().toISOString() };
const directory = resolve("output/validation");
await mkdir(directory, { recursive: true });
const path = `${directory}/validation-${snapshot.version}.json`;
await atomicJson(path, report);
console.log(
  JSON.stringify(
    {
      path,
      status: report.backtest.status,
      historyCount: report.backtest.historyCount,
      methods: report.backtest.methods,
      paired: report.backtest.paired,
      gates: report.backtest.gates,
    },
    null,
    2,
  ),
);
