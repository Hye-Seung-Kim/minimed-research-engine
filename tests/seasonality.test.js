import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  estimateSeasonality,
  SEASONALITY_RULES,
} from "../shared/minimed/seasonality.js";
import { makeBaseline, path, DEFAULT_INPUT } from "../shared/minimed/model.js";
import { historicalSnapshot } from "../shared/minimed/backtest.js";
import { firstReleaseHistory } from "../shared/minimed/history.js";
import { buildForecast } from "../shared/minimed/forecast.js";

const snapshot = JSON.parse(
  readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)),
);
const close = (a, b, tolerance = 1e-9) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test("seasonal effects are shrunk, sum to zero and use the 13-week basis", () => {
  const s = makeBaseline(snapshot, DEFAULT_INPUT).seasonality;
  assert.equal(s.status, "provisional");
  assert.equal(s.observations, 7);
  assert.deepEqual(s.counts, { 1: 2, 2: 1, 3: 2, 4: 2 });
  assert.equal(s.residualDof, SEASONALITY_RULES.minimumResidualDof);
  close(s.effects[1] + s.effects[2] + s.effects[3] + s.effects[4], 0);
  for (const q of [1, 2, 3, 4])
    assert.ok(Math.abs(s.effects[q]) < Math.abs(s.rawEffects[q]));
  // Q4 is the strong quarter and Q1 the weak one once Q1 FY27's 14th week is removed.
  assert.ok(s.effects[4] > 0 && s.effects[1] < 0);
  // Without the 13-week adjustment, Q1 FY27's extra week would mask Q1 weakness.
  const unadjusted = estimateSeasonality(snapshot, 0, 0);
  assert.ok(unadjusted.rawEffects[1] > s.rawEffects[1]);
});

test("seasonality is withheld without every quarter or enough residual degrees of freedom", () => {
  // Q2 FY26 exists only as a reconstruction from FY26 cumulative facts; remove them.
  const noQ2 = {
    ...snapshot,
    revenueFacts: snapshot.revenueFacts.filter(
      (f) => !(f.start === "2025-04-26" && f.end >= "2025-10-24"),
    ),
  };
  const missing = estimateSeasonality(noQ2, 5);
  assert.equal(missing.status, "unavailable");
  assert.ok(Object.values(missing.effects).every((x) => x === 0));
  assert.equal(estimateSeasonality({}, 5).status, "unavailable");
});

test("historical origins estimate seasonality only from revenue public at the cutoff", () => {
  const origin = firstReleaseHistory(snapshot).find(
    (r) => r.period === "Q4 FY26",
  );
  const past = historicalSnapshot(snapshot, origin);
  assert.ok(past.revenueFacts.every((f) => f.availableAt <= origin.availableAt));
  const s = makeBaseline(past, DEFAULT_INPUT).seasonality;
  // On 3 June 2026 only Q3 FY25, Q3 FY26 and Q4 FY26 were public.
  assert.equal(s.status, "unavailable");
  assert.equal(s.observations, 3);
});

test("seasonality moves revenue relative to the baseline season and leaves operating cost unchanged", () => {
  const input = { ...DEFAULT_INPUT, deferred: 0, fx: 0, quarters: 8 };
  const b = makeBaseline(snapshot, input);
  // Q1 FY28 and Q1 FY29 share the Q1 FY27 baseline season.
  close(b.seasonalUplift[3], 0);
  close(b.seasonalUplift[7], 0);
  close(
    b.seasonalUplift[2],
    Math.exp(b.seasonality.effects[4] - b.seasonality.effects[1]) - 1,
  );
  const sample = { growth: 0, conversion: 0, attachment: 0.69, arpuFactor: 1 };
  const seasonal = path(sample, input, b, 7),
    flat = path(sample, input, b, 3);
  close(seasonal[2].revenue / flat[2].revenue, 1 + b.seasonalUplift[2]);
  close(
    seasonal[2].ebitda - flat[2].ebitda,
    (seasonal[2].revenue - flat[2].revenue) * b.grossMargin,
    1e-6,
  );
});

test("reference forecast reports the seasonal assumption and keeps attribution conserved", () => {
  const f = buildForecast(snapshot);
  const a = f.policy.assumptions.find((x) => x.label.includes("seasonality"));
  assert.equal(a.classification, "Derived");
  assert.match(a.value, /^Q1 -\d/);
  close(f.attribution.find((x) => x.id === "residual").value, 0, 1e-6);
  // The Q4 FY27 median sits above the Q3 FY27 median by more than the trend alone.
  const [q2, q3, q4] = f.quarterly.slice(0, 3).map((r) => r.revenue.p50);
  assert.ok(q4 - q3 > q3 - q2);
});
