import { createHash, randomUUID } from "node:crypto";
import {
  forecastSignatureData,
  pendingFilings,
  scoreForecast,
  issuedForecastPerformance,
  forecastOutputIssues,
  FORECAST_POLICY_VERSION,
} from "../../shared/minimed/forecast.js";
import { MODEL_VERSION } from "../../shared/minimed/model.js";
import { INTERVAL_EVALUATION } from "../../shared/minimed/interval-policy.js";

// A revision driven by a model or policy change is a methodology change, not new evidence.
function revisionCause(forecast, prior) {
  if (!prior) return "initial";
  return prior.modelVersion !== forecast.modelVersion ||
    prior.policy?.version !== forecast.policy?.version ||
    prior.outputVersion !== forecast.outputVersion
    ? "methodology"
    : "data";
}

export function createForecastService({
  store,
  getSnapshot,
  run,
  refreshData,
  intervalMs = 0,
  clock = () => new Date(),
}) {
  let forecastJob = null,
    refreshJob = null,
    timer = null,
    stopped = false;
  let state = {
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    nextCheckAt: null,
  };
  async function ensureForecast(reason = "initial") {
    if (forecastJob) {
      await forecastJob;
      return ensureForecast(reason);
    }
    forecastJob = (async () => {
      const snapshot = getSnapshot();
      if (!(await store.get("snapshots", snapshot.version)))
        await store.put("snapshots", snapshot.version, snapshot);
      const signature = createHash("sha256")
        .update(JSON.stringify(forecastSignatureData(snapshot)))
        .digest("hex");
      const existing = await store.get("forecasts", signature);
      // The signature covers model, policy and inputs, not every output field. A cached
      // record that fails the structural checks is kept for diagnosis and recomputed.
      let repaired = null;
      if (existing) {
        // Nonfinancial source refreshes intentionally reuse a frozen forecast. Check
        // it against its original dataset, rather than rewriting its issuance date.
        const original = existing.dataVersion === snapshot.version
          ? snapshot : await store.get("snapshots", existing.dataVersion);
        const issues = original
          ? forecastOutputIssues(existing, original)
          : ["original snapshot unavailable"];
        if (!issues.length) return existing;
        const quarantinedAt = clock().toISOString();
        await store.put("forecast-quarantine", `${signature}:${quarantinedAt}`, {
          ...existing,
          quarantinedAt,
          issues,
        });
        repaired = { quarantinedAt, issues, createdAt: existing.createdAt };
      }
      const result = await run(snapshot);
      const resultIssues = forecastOutputIssues(result, snapshot);
      if (resultIssues.length)
        throw Object.assign(
          new Error(`Forecast calculation returned incomplete output (${resultIssues.join("; ")}). Restart the server so it runs the current code.`),
          { status: 500 },
        );
      const prior = (await store.list("forecasts"))
        .filter((f) => f.id !== signature)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const forecast = {
        ...result,
        id: signature,
        createdAt: clock().toISOString(),
        reason: repaired ? "repair" : reason,
        repaired,
        previousId: prior?.id || null,
        revisionCause: revisionCause(result, prior),
        revisionDelta:
          prior?.baseline.period === result.baseline.period
            ? result.revenue.p50 - prior.revenue.p50
            : null,
      };
      await store.put("forecasts", signature, forecast);
      return forecast;
    })();
    try {
      return await forecastJob;
    } finally {
      forecastJob = null;
    }
  }
  function schedule() {
    clearTimeout(timer);
    if (stopped || !intervalMs) return;
    const last = Date.parse(state.lastAttemptAt || 0);
    const delay = Math.max(
      1000,
      Number.isFinite(last) ? last + intervalMs - clock().getTime() : 1000,
    );
    state.nextCheckAt = new Date(clock().getTime() + delay).toISOString();
    timer = setTimeout(() => refresh("scheduled").catch(() => {}), delay);
    timer.unref?.();
  }
  async function refresh(reason = "manual") {
    if (refreshJob)
      throw Object.assign(new Error("A refresh is already running"), {
        status: 409,
      });
    refreshJob = (async () => {
      state.lastAttemptAt = clock().toISOString();
      state.lastError = null;
      try {
        await refreshData();
        await ensureForecast(reason);
        state.lastSuccessAt = clock().toISOString();
        const stale = [
          ...getSnapshot().sources,
          ...(getSnapshot().market || []),
        ].filter((s) => s.status !== "ok");
        if (stale.length)
          state.lastError = `${stale.length} sources are stale or unavailable; inspect evidence.`;
        return getSnapshot();
      } catch (e) {
        state.lastError = e.message;
        throw e;
      } finally {
        await store.put("monitor", "state", state);
        await store.put("monitor-events", randomUUID(), { ...state, reason });
      }
    })();
    try {
      return await refreshJob;
    } finally {
      refreshJob = null;
      schedule();
    }
  }
  return {
    async start() {
      state = {
        ...state,
        ...(await store.get("monitor", "state")),
        nextCheckAt: null,
      };
      await ensureForecast();
      schedule();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    refresh,
    ensureForecast,
    status() {
      return {
        ...state,
        running: Boolean(refreshJob),
        forecastRunning: Boolean(forecastJob),
        enabled: intervalMs > 0,
        intervalHours: intervalMs / 3600000,
        pendingFilings: pendingFilings(getSnapshot()),
        baselinePeriod: getSnapshot().baseline.period,
        baselinePublishedAt: getSnapshot().baseline.availableAt,
        dataVersion: getSnapshot().version,
      };
    },
    async forecasts() {
      const latest = await ensureForecast();
      const history = (await store.list("forecasts")).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      const byId = new Map(history.map((f) => [f.id, f]));
      return {
        latest: { ...latest, scored: scoreForecast(latest, getSnapshot()) },
        history: history.map((f) => ({
          id: f.id,
          createdAt: f.createdAt,
          reason: f.reason,
          baselinePeriod: f.baseline.period,
          dataVersion: f.dataVersion,
          modelVersion: f.modelVersion,
          policyVersion: f.policy?.version ?? null,
          // Only forecasts from the running model and policy count as current results.
          current:
            f.modelVersion === MODEL_VERSION &&
            f.policy?.version === FORECAST_POLICY_VERSION,
          // Records saved before causes were stored are classified from their predecessor.
          revisionCause:
            f.revisionCause ?? revisionCause(f, byId.get(f.previousId)),
          revenue: f.revenue,
          revisionDelta: f.revisionDelta,
          scored: scoreForecast(f, getSnapshot()),
        })),
        performance: issuedForecastPerformance(history, getSnapshot()),
        // Response metadata only; never mutate an issued forecast to update labels.
        intervalEvaluation: INTERVAL_EVALUATION,
        status: this.status(),
      };
    },
  };
}
