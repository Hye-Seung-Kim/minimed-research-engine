import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { compareBenchmark, validateComparison } from "../../shared/minimed/comparisons.js";
const reviewed = JSON.parse(readFileSync(new URL("../../data/minimed/guidance.json", import.meta.url), "utf8"));
const fail = (status, message) => Object.assign(new Error(message), { status });
export function createComparisonService({ store, getSnapshot, getForecast, clock = () => new Date(), seeds = reviewed }) {
  async function rows() {
    const all = new Map(seeds.map((row) => [row.id, row]));
    for (const row of await store.list("benchmarks")) all.set(row.id, row);
    return [...all.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  }
  let write = Promise.resolve();
  function serialized(action) {
    const result = write.then(action);
    write = result.catch(() => {});
    return result;
  }
  return {
    async list() {
      const snapshot = getSnapshot(), forecast = await getForecast(), entries = await rows();
      const forecastSnapshot = forecast?.dataVersion === snapshot?.version
        ? snapshot
        : forecast?.dataVersion ? await store.get("snapshots", forecast.dataVersion) : null;
      return { rows: entries, comparisons: entries.map((row) => compareBenchmark(row, snapshot, forecast, { today: clock().toISOString().slice(0, 10), forecastSnapshot })), asOf: clock().toISOString(), forecastId: forecast?.id || null, dataVersion: snapshot?.version || null };
    },
    async add(input) {
      return serialized(async () => {
        const value = validateComparison(input, { today: clock().toISOString().slice(0, 10) });
        const duplicate = (await rows()).some((r) => r.status !== "archived" && ["companyId", "kind", "targetPeriod", "metric", "basis", "publisher", "publishedAt"].every((key) => r[key] === value[key]));
        if (duplicate) throw fail(409, "A benchmark from this publisher for this date, period, and basis already exists. Archive it before recording a correction.");
        const row = { ...value, id: randomUUID(), createdAt: clock().toISOString(), verification: "user-entered", status: "active" };
        await store.put("benchmarks", row.id, row);
        return row;
      });
    },
    async archive(id) {
      return serialized(async () => {
        const row = (await rows()).find((r) => r.id === id);
        if (!row) throw fail(404, "Benchmark not found");
        const archived = { ...row, status: "archived", archivedAt: clock().toISOString() };
        await store.put("benchmarks", id, archived);
        return archived;
      });
    },
  };
}
