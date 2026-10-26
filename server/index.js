import { createForecastService } from "./minimed/forecast-service.js";
import { createComparisonService } from "./minimed/comparison-service.js";
import { createResearchService } from "./minimed/research-service.js";
import { FORECAST_POLICY_VERSION } from "../shared/minimed/policy.js";
import { createServer } from "node:http";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import { createStore } from "./minimed/store.js";
import { readSnapshot, collect } from "./minimed/collect.js";
import {
  calibrate,
  validateInput,
  MODEL_VERSION,
} from "../shared/minimed/model.js";
import { createExtractionService } from "./minimed/extraction-service.js";
import { applyReviewedImports } from "./minimed/reviewed-imports.js";
import { annotateEvidence } from "./minimed/ai.js";
import { aiConfig } from "./minimed/llm.js";

function work(type, snapshot, input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./minimed/worker.js", import.meta.url), {
      workerData: { type, snapshot, input, expectedVersions: { modelVersion: MODEL_VERSION, policyVersion: FORECAST_POLICY_VERSION } },
    });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error("Simulation timed out"));
    }, 30000);
    // `node --watch` (npm run dev) also posts {"watch:import": [...]} from workers; wait for the real reply.
    worker.on("message", (m) => {
      if (!m || !("result" in m || "error" in m)) return;
      clearTimeout(timer);
      if (m.error) reject(new Error(m.error));
      else resolve(m.result);
    });
    worker.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      if (code) reject(new Error("Simulation worker exited"));
    });
  });
}
async function body(req) {
  // Decode once after concatenation so multibyte characters split across chunks survive.
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100_000)
      throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}
const fail = (status, message) => Object.assign(new Error(message), { status });
const csv = (value) =>
  new Set((value || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
// Public deployments name their hosts and origins explicitly; everything else stays local-only.
const allowedHosts = csv(
  [process.env.MINIMED_ALLOWED_HOSTS, process.env.RENDER_EXTERNAL_HOSTNAME].join(","),
);
const allowedOrigins = csv(process.env.MINIMED_ALLOWED_ORIGINS);
// Read-only mode still allows computation that does not change shared research data.
const readOnly = process.env.MINIMED_READ_ONLY === "1";
const readOnlyAllowed = (route) =>
  route === "/simulate" ||
  route === "/evaluate" ||
  /^\/scenarios\/[a-f0-9-]+\/replay$/.test(route);

// Load an exported demo state into an empty store (see scripts/export-demo-state.mjs).
async function seedDemoState(store, file) {
  if ((await store.list("forecasts")).length) return false;
  const { snapshot, documents } = JSON.parse(await readFile(file, "utf8"));
  const dir = resolve(process.env.MINIMED_DATA_DIR || ".minimed");
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, "snapshot.json"), JSON.stringify(snapshot, null, 2));
  for (const d of documents) await store.put(d.bucket, d.id, d.value);
  return true;
}

export async function createApp({
  store: providedStore,
  snapshot: providedSnapshot,
  collector = collect,
  monitorIntervalMs = 0,
  extractionOptions = {},
} = {}) {
  const store = providedStore || (await createStore());
  let snapshot = providedSnapshot || (await readSnapshot()),
    refreshing = false,
    activeJobs = 0;
  snapshot = applyReviewedImports(snapshot, await store.list("reviewed-imports"));
  let snapshotWrites = Promise.resolve();
  const withSnapshotWrite = (action) => {
    const result = snapshotWrites.then(action);
    snapshotWrites = result.catch(() => {});
    return result;
  };
  async function preserveSnapshot(value) {
    if (!(await store.get("snapshots", value.version)))
      await store.put("snapshots", value.version, value);
  }
  await preserveSnapshot(snapshot);
  const forecastService = createForecastService({
    store,
    getSnapshot: () => snapshot,
    intervalMs: monitorIntervalMs,
    run: async (captured) => {
      if (activeJobs >= 2)
        throw fail(429, "Two jobs are running; try again shortly");
      activeJobs++;
      try {
        return await work("forecast", captured);
      } finally {
        activeJobs--;
      }
    },
    refreshData: () => withSnapshotWrite(async () => {
      refreshing = true;
      try {
        const previous = snapshot;
        let next;
        try {
          next = await collector({ previous: snapshot });
        } catch (e) {
          throw fail(
            502,
            `Public-source refresh failed. Previous dataset retained. ${e.message}`,
          );
        }
        next = applyReviewedImports(next, await store.list("reviewed-imports"));
        await preserveSnapshot(next);
        const before = calibrate(
            previous.panel,
            previous.retrievedAt.slice(0, 10),
          ),
          after = calibrate(next.panel, next.retrievedAt.slice(0, 10));
        const audit = {
          id: randomUUID(),
          createdAt: new Date().toISOString(),
          type: "source-refresh",
          from: previous.version,
          to: next.version,
          priorBefore: before,
          priorAfter: after,
          growthDelta: after.growthCenter - before.growthCenter,
          triggerSources: next.sources
            .filter(
              (s) =>
                s.hash !== previous.sources.find((p) => p.id === s.id)?.hash,
            )
            .map((s) => ({ id: s.id, url: s.url })),
          note: "Refit uses only reviewed annual NPS observations. Newly discovered filings do not silently enter the baseline.",
        };
        await store.put("audit", audit.id, audit);
        snapshot = next;
      } finally {
        refreshing = false;
      }
    }),
  });
  const extractionService = createExtractionService({
    ...extractionOptions, store, getSnapshot: () => snapshot, withSnapshotWrite,
    commitSnapshot: (next) => { snapshot = next; },
    afterApproval: () => forecastService.ensureForecast("reviewed-import"),
  });
  const researchService = createResearchService({ store, getSnapshot: () => snapshot });
  await forecastService.start();
  const comparisonService = createComparisonService({
    store,
    getSnapshot: () => snapshot,
    getForecast: () => forecastService.ensureForecast(),
  });
  const server = createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(data));
    };
    try {
      const host = req.headers.host || "";
      if (
        !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) &&
        !allowedHosts.has(host.toLowerCase())
      )
        throw fail(403, "Local access only");
      if (
        req.headers.origin &&
        !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(
          req.headers.origin,
        ) &&
        !allowedOrigins.has(req.headers.origin.toLowerCase())
      )
        throw fail(403, "Cross-origin request rejected");
      const url = new URL(req.url, `http://${host}`),
        pathname = url.pathname;
      if (!pathname.startsWith("/api/minimed")) {
        if (req.method !== "GET") throw fail(405, "Method not allowed");
        const root = resolve("dist");
        let file = resolve(root, `.${decodeURIComponent(pathname)}`);
        if (!file.startsWith(root + sep) && file !== root)
          throw fail(403, "Invalid path");
        try {
          if (!(await stat(file)).isFile()) file = resolve(root, "index.html");
        } catch {
          file = resolve(root, "index.html");
        }
        const content = await readFile(file);
        const mime = {
          ".html": "text/html",
          ".js": "text/javascript",
          ".css": "text/css",
          ".json": "application/json",
          ".svg": "image/svg+xml",
          ".ttf": "font/ttf",
          ".csv": "text/csv",
        };
        res.writeHead(200, {
          "Content-Type": mime[extname(file)] || "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        res.end(content);
        return;
      }
      const route = pathname.replace("/api/minimed", ""),
        method = req.method;
      if (readOnly && method !== "GET" && !readOnlyAllowed(route))
        throw fail(403, "This public demo is read-only. Run the app locally to edit or use AI extraction.");
      if (method === "GET" && route === "/ai/extractions")
        return json(200, await extractionService.list());
      if (method === "GET" && route === "/ai/extractions/export")
        return json(200, await extractionService.export());
      if (method === "POST" && route === "/ai/extractions")
        return json(201, await extractionService.create(await body(req)));
      const extractionMatch = route.match(/^\/ai\/extractions\/([a-f0-9-]+)(?:\/(approve|reject))?$/);
      if (extractionMatch) {
        const [, id, action] = extractionMatch;
        if (method === "GET" && !action) return json(200, await extractionService.get(id));
        if (method === "PUT" && !action) return json(200, await extractionService.update(id, await body(req)));
        if (method === "POST" && action === "approve") return json(200, await extractionService.approve(id, await body(req)));
        if (method === "POST" && action === "reject") return json(200, await extractionService.reject(id, await body(req)));
      }
      if (method === "GET" && route === "/comparisons")
        return json(200, await comparisonService.list());
      if (method === "POST" && route === "/comparisons")
        return json(201, await comparisonService.add(await body(req)));
      const benchmarkMatch = route.match(/^\/comparisons\/([a-zA-Z0-9-]+)$/);
      if (method === "DELETE" && benchmarkMatch)
        return json(200, await comparisonService.archive(benchmarkMatch[1]));
      if (method === "GET" && route === "/health") {
        let ai;
        try { ai = aiConfig(); } catch { ai = { configured: false, label: null, model: null, missing: "AI_PROVIDER" }; }
        return json(200, {
          status: "ok",
          storage: store.mode,
          modelVersion: MODEL_VERSION,
          policyVersion: FORECAST_POLICY_VERSION,
          dataVersion: snapshot.version,
          aiConfigured: ai.configured,
          aiProvider: ai.configured ? { name: ai.label, model: ai.model } : null,
          aiMissing: ai.configured ? null : ai.missing,
          refreshing,
        });
      }
      if (method === "GET" && route === "/research")
        return json(200, await researchService.list());
      if (method === "GET" && route === "/research/export")
        return json(200, await researchService.export());
      if (method === "POST" && route === "/research/theses")
        return json(201, await researchService.create(await body(req)));
      const thesisMatch = route.match(/^\/research\/theses\/([a-f0-9-]+)$/);
      if (method === "PUT" && thesisMatch)
        return json(200, await researchService.update(thesisMatch[1], await body(req)));
      if (method === "GET" && route === "/data") return json(200, snapshot);
      if (method === "GET" && route === "/audit")
        return json(
          200,
          (await store.list("audit")).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
          ),
        );
      if (
        method === "GET" &&
        ["/validation", "/validation/export"].includes(route)
      ) {
        const latest =
          (await store.list("validation")).sort((a, b) =>
            b.generatedAt.localeCompare(a.generatedAt),
          )[0] || null;
        return json(
          200,
          route.endsWith("/export") && latest
            ? {
                report: latest,
                snapshot: await store.get("snapshots", latest.dataVersion),
              }
            : latest,
        );
      }
      if (method === "GET" && route === "/monitor")
        return json(200, forecastService.status());
      if (method === "GET" && route === "/forecasts")
        return json(200, await forecastService.forecasts());
      if (method === "GET" && route === "/forecasts/export") {
        const forecasts = await forecastService.forecasts();
        const snapshots = await Promise.all(
          [...new Set(forecasts.history.map((f) => f.dataVersion))].map((v) =>
            store.get("snapshots", v),
          ),
        );
        return json(200, { ...forecasts, snapshots });
      }
      if (method === "POST" && route === "/refresh")
        return json(200, await forecastService.refresh());
      if (
        method === "POST" &&
        (route === "/simulate" || route === "/evaluate")
      ) {
        if (activeJobs >= 2)
          throw fail(429, "Two jobs are running; try again shortly");
        let input;
        if (route === "/simulate") {
          try {
            input = validateInput(await body(req));
          } catch (e) {
            throw fail(400, e.message);
          }
        }
        const captured = snapshot;
        activeJobs++;
        try {
          const result = await work(
            route === "/evaluate" ? "evaluate" : "simulate",
            captured,
            input,
          );
          if (route === "/evaluate") {
            const report = {
              ...result,
              id: randomUUID(),
              generatedAt: new Date().toISOString(),
            };
            await store.put("validation", report.id, report);
            return json(200, report);
          }
          const run = {
            id: randomUUID(),
            createdAt: new Date().toISOString(),
            ...result,
            evidence: { metrics: captured.metrics, sources: captured.sources },
          };
          await store.put("runs", run.id, run);
          return json(200, run);
        } finally {
          activeJobs--;
        }
      }
      if (method === "POST" && route === "/ai/annotate") {
        const result = await annotateEvidence(snapshot);
        await store.put("annotations", snapshot.version, result);
        return json(200, result);
      }
      if (method === "GET" && route === "/ai/annotations")
        return json(200, await store.get("annotations", snapshot.version));
      if (method === "GET" && route === "/scenarios")
        return json(
          200,
          (await store.list("scenarios")).sort((a, b) =>
            b.createdAt.localeCompare(a.createdAt),
          ),
        );
      if (method === "POST" && route === "/scenarios") {
        const { name, runId } = await body(req);
        if (
          typeof name !== "string" ||
          !name.trim() ||
          name.length > 80 ||
          typeof runId !== "string"
        )
          throw fail(
            400,
            "Provide a scenario name (1–80 characters) and run ID",
          );
        const run = await store.get("runs", runId);
        if (!run) throw fail(404, "Run not found");
        const scenario = {
          id: randomUUID(),
          name: name.trim(),
          runId,
          dataVersion: run.dataVersion,
          modelVersion: run.modelVersion,
          input: run.input,
          revenue: run.revenue,
          margin: run.margin,
          downside: run.downside,
          createdAt: new Date().toISOString(),
        };
        await store.put("scenarios", scenario.id, scenario);
        return json(201, scenario);
      }
      const match = route.match(
        /^\/scenarios\/([a-f0-9-]+)(?:\/(replay|export))?$/,
      );
      if (match) {
        const scenario = await store.get("scenarios", match[1]);
        if (!scenario) throw fail(404, "Scenario not found");
        if (method === "DELETE" && !match[2]) {
          await store.remove("scenarios", scenario.id);
          return json(200, { deleted: true });
        }
        const frozen = await store.get("snapshots", scenario.dataVersion);
        if (!frozen) throw fail(409, "Original data snapshot is unavailable");
        const savedRun = await store.get("runs", scenario.runId);
        if (method === "GET" && match[2] === "export")
          return json(200, { scenario, snapshot: frozen, result: savedRun });
        if (method === "POST" && match[2] === "replay") {
          if (scenario.modelVersion !== MODEL_VERSION)
            throw fail(409, "This scenario requires a different model version");
          if (activeJobs >= 2)
            throw fail(429, "Two jobs are running; try again shortly");
          activeJobs++;
          try {
            const result = await work("simulate", frozen, scenario.input);
            const run = {
              id: randomUUID(),
              createdAt: new Date().toISOString(),
              ...result,
              evidence: { metrics: frozen.metrics, sources: frozen.sources },
            };
            await store.put("runs", run.id, run);
            return json(200, {
              ...run,
              reproduced:
                JSON.stringify(savedRun?.quarterly) ===
                JSON.stringify(result.quarterly),
            });
          } finally {
            activeJobs--;
          }
        }
      }
      throw fail(404, "Endpoint not found");
    } catch (e) {
      json(e.status || 500, {
        error: e.status ? e.message : "Operation failed. See the server log.",
      });
      if (!e.status) console.error(e.message);
    }
  });
  server.on("close", () => forecastService.stop());
  return { server, store, forecastService, researchService };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const hours = Number(process.env.MINIMED_REFRESH_HOURS ?? 6);
  if (!Number.isFinite(hours) || (hours !== 0 && (hours < 1 || hours > 168)))
    throw new Error("MINIMED_REFRESH_HOURS must be 0 or 1–168");
  const store = await createStore();
  if (process.env.MINIMED_SEED_FILE && (await seedDemoState(store, process.env.MINIMED_SEED_FILE)))
    console.log(`Seeded demo state from ${process.env.MINIMED_SEED_FILE}`);
  const { server } = await createApp({
    store,
    monitorIntervalMs: hours * 3600000,
  });
  const port = Number(process.env.PORT || 4100);
  const listenHost = process.env.HOST || "127.0.0.1";
  server.listen(port, listenHost, () =>
    console.log(`MiniMed API: http://${listenHost}:${port} · ${store.mode}${readOnly ? " · read-only" : ""}`),
  );
  const shutdown = () =>
    server.close(() => store.close().then(() => process.exit(0)));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
