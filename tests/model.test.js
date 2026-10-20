import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  simulate,
  DEFAULT_INPUT,
  makeBaseline,
  path,
  calibrate,
  validateInput,
} from "../shared/minimed/model.js";
import { evaluate } from "../shared/minimed/evaluate.js";

const snapshot = JSON.parse(
  readFileSync(new URL("../data/minimed/snapshot.json", import.meta.url)),
);
const small = { ...DEFAULT_INPUT, paths: 500 };
const run = (input) =>
  simulate(snapshot, { ...small, ...input }, { internal: true });
const sample = { growth: 0, conversion: 0, attachment: 0.69, arpuFactor: 1 };
const close = (a, b, tolerance = 1e-8) =>
  assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);

test("fixed data, assumptions, model and seed reproduce every output", () => {
  assert.deepEqual(run({}), run({}));
  assert.notDeepEqual(run({ seed: 42 }).quarterly, run({ seed: 43 }).quarterly);
});
test("10,000 paths over eight quarters remain finite, bounded, and fully counted", () => {
  const result = simulate(snapshot, {
    ...DEFAULT_INPUT,
    paths: 10000,
    quarters: 8,
  });
  assert.equal(result.quarterly.length, 8);
  assert.equal(
    result.histogram.reduce((s, b) => s + b.count, 0),
    10000,
  );
  assert.equal(
    result.marginHistogram.reduce((s, b) => s + b.count, 0),
    10000,
  );
  for (const q of result.quarterly) {
    assert.ok(q.revenue.p05 > 0);
    assert.ok(q.revenue.p05 < q.revenue.p50);
    assert.ok(q.revenue.p50 < q.revenue.p95);
    assert.ok(q.attachment.p05 >= 0 && q.attachment.p95 <= 1);
  }
  assert.ok(result.downside >= 0 && result.downside <= 1);
});
test("renewal-only placements cannot create new users", () => {
  const input = { ...DEFAULT_INPUT, renewalShare: 100, churn: 0, deferred: 0 };
  const baseline = makeBaseline(snapshot, input);
  for (const q of path(sample, input, baseline)) {
    close(q.base, baseline.installed);
    close(q.newUsers, 0);
    close(q.nps, q.renewals);
  }
});
test("new-user stock and flow balance, including delayed demand, reconcile", () => {
  const input = {
    ...DEFAULT_INPUT,
    delay: 2,
    deferred: 17,
    quarters: 8,
    fx: 5,
  };
  const b = makeBaseline(snapshot, input);
  let previous = b.installed;
  for (const q of path(sample, input, b)) {
    close(q.base, previous * (1 - input.churn / 100) + q.newUsers);
    close(q.nps, q.newUsers + q.renewals);
    close(q.revenue, q.pump + q.cgm + q.consumables + q.other + q.fxRevenue);
    assert.ok(q.newBacklog >= 0 && q.renewalBacklog >= 0);
    previous = q.base;
  }
  const last = path(sample, input, b).at(-1);
  close(last.newBacklog, 0);
  close(last.renewalBacklog, 0);
});
test("delaying a launch moves purchases into a backlog and conserves new-patient demand", () => {
  const input = {
    ...DEFAULT_INPUT,
    renewalShare: 0,
    churn: 0,
    conversion: 0,
    deferred: 0,
    quarters: 4,
    delay: 2,
  };
  const b = makeBaseline(snapshot, input);
  const delayed = path(sample, input, b),
    immediate = path(sample, { ...input, delay: 0 }, b);
  assert.ok(delayed[0].nps < immediate[0].nps);
  assert.ok(delayed[2].nps > immediate[2].nps);
  close(
    delayed.reduce((s, q) => s + q.newUsers, 0),
    immediate.reduce((s, q) => s + q.newUsers, 0),
  );
  close(delayed.at(-1).base, immediate.at(-1).base);
});
test("actual commercial availability dates gate conversion and release", () => {
  const future = {
    ...snapshot,
    events: snapshot.events.map((e) =>
      e.type === "commercial availability" ? { ...e, date: "2027-01-31" } : e,
    ),
  };
  const b = makeBaseline(future, DEFAULT_INPUT);
  assert.ok(b.launchQuarter >= 2);
  const delayed = path({ ...sample, conversion: 0.2 }, DEFAULT_INPUT, b);
  assert.ok(delayed[0].newBacklog > 0);
});
test("extra-week percentage points use prior organic sales and only the applicable quarter", () => {
  const b = makeBaseline(snapshot, DEFAULT_INPUT);
  close(b.extraWeek, 35.8);
  close(b.normalizedRevenue, 807.2);
  const q4 = snapshot.panel.find((p) => p.period === "Q4 FY26");
  const historical = {
    baseline: {
      ...q4,
      installedBase: 659000,
      bridgeQuarters: 0,
      adjustedGrossProfit: 0,
      adjustedEbitda: 0,
    },
  };
  const h = makeBaseline(historical, DEFAULT_INPUT);
  close(h.extraWeek, 0);
  close(h.normalizedRevenue, 837);
  close(h.installed, 659000);
});
test("attribution conserves revenue change and zero residual is numerical, not empirical", () => {
  for (const input of [{}, { delay: 3, fx: -7, quarters: 8, attachment: 50 }]) {
    const r = run(input);
    close(
      r.attribution.reduce((s, d) => s + d.value, 0),
      r.revenue.mean - r.baseline.revenue,
    );
    close(r.attribution.find((d) => d.id === "residual").value, 0);
  }
});
test("cost timing affects EBITDA only and savings never exceed disclosed cost less replacement", () => {
  const slow = run({ cost: "slow" }),
    fast = run({ cost: "fast" }),
    none = run({ replacementCost: 100 });
  assert.deepEqual(slow.revenue, fast.revenue);
  assert.ok(fast.margin.mean > slow.margin.mean);
  close(fast.meanCostSavings, 95 * 0.1);
  close(none.meanCostSavings, 0);
});
test("reviews do not alter financial predictions", () => {
  assert.deepEqual(
    run({}),
    simulate({ ...snapshot, reviews: [], reviewSummary: null }, small, {
      internal: true,
    }),
  );
});
test("walk-forward priors exclude future releases and do not blend annual with quarterly periods", () => {
  assert.equal(calibrate(snapshot.panel, "2026-06-03").observations, 0);
  assert.equal(calibrate(snapshot.panel, "2026-09-09").observations, 2);
  const altered = {
    ...snapshot,
    baseline: { ...snapshot.baseline, revenue: 9000 },
    panel: snapshot.panel.map((p) =>
      p.period === "Q1 FY27" ? { ...p, revenue: 9000 } : p,
    ),
  };
  assert.deepEqual(
    evaluate(snapshot).holdouts[0].prediction,
    evaluate(altered).holdouts[0].prediction,
  );
});
test("causal shocks have expected direction and the review ablation is zero", () => {
  const r = evaluate(snapshot);
  assert.ok(r.directionality.every((d) => d.pass));
  assert.equal(r.ablations.at(-1).delta, 0);
  assert.equal(r.sampleSize, 1);
});
test("parameter validation rejects non-finite values, excess work and unknown fields", () => {
  for (const input of [
    null,
    [],
    { growth: NaN },
    { growth: "5" },
    { paths: 100000 },
    { paths: 5000.5 },
    { quarters: 3 },
    { seed: -1 },
    { attachment: 101 },
    { cost: "magic" },
    { hurdle: Infinity },
    { constructor: 0 },
    { delay: 1.5 },
  ])
    assert.throws(() => validateInput(input));
});
