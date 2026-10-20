# Independent review of model 1.4.0

Reviewed on 19 October 2026 local time (20 October UTC). Model `1.4.0`, policy `reference-1.2`, active snapshot `d7a8a920610cd029`.

The current screen reproduces the reported numbers, and the existing test suite passes. The work is not ready to be described as fully checked: independent tests reproduce an annual-aggregation defect after the next actual arrives, acceptance of incomplete cached output, and a failure of the claimed volatility confidence-bound interpretation.

## Checks that passed

| Check | Result |
|---|---|
| Existing automated suite | 82 passed, 0 failed |
| Lint and production build | Passed |
| Validation report generation | Completed; still `insufficient-evidence` |
| Running API versus source | Both model 1.4.0 / policy reference-1.2 |
| Frozen forecast versus fresh calculation | Quarterly distributions and fiscal-year distributions match |
| Current FY27 annual distribution | Median $3,395.4609m; p05 $3,230.4368m; p95 $3,573.3770m |
| Company implied revenue | $3,430m; approximately 63.29th percentile in this simulated distribution |
| Five-group bridge | Anchor + Shapley contributions + simulation reconciliation equals the displayed model median |
| Browser | Annual distribution, bridge amounts and lever values visible; no captured warnings/errors |

The annual sum uses common simulation paths on the current dataset. That is a meaningful improvement over summing marginal medians. The current calculation alone does not establish correct behavior after future data refreshes.

## Findings

### P1 — A newly reported quarter remains simulated inside the annual total

Location: `shared/minimed/forecast.js`, `fiscalYearSpecs`, lines 46–57; `shared/minimed/comparisons.js`, lines 79–87.

`fiscalYearSpecs` treats every quarter after the pinned operating baseline as forecast, even when a new SEC revenue actual is already public. The comparison's component table independently prefers actuals, but its headline and interval use the precomputed annual distribution. The table and annual distribution can therefore contain different actual-versus-forecast components. The gap bridge also receives the table's revised components, so its reconciliation can hide this mismatch as a simulation adjustment.

A synthetic next-release fixture adds Q2 FY27 revenue of $1,000m through `revenueFacts`, published on 1 December 2026, while the reviewed product baseline remains Q1. This is test data, not an actual disclosure; it was never stored in the running application.

- Required annual definition: Q1 actual $843m + Q2 actual $1,000m + simulated Q3 and Q4.
- Current definition: Q1 actual $843m + simulated Q2, Q3 and Q4.
- Fixed actual offset: expected $1,843m, observed $843m.
- Current annual median in the fixture: $3,451.36m. Using the correct actual offset and remaining quarters on the same model paths gives $3,581.84m, a $130.48m difference.

Two independent assertions fail for this one defect: the fiscal-year specification and the agreement between the displayed actual components and the distribution offset. Fix by selecting actuals before assigning simulated quarters and checking the saved distribution's component specification before comparison. The remaining future paths would still be conditional on the older operating baseline until that baseline is reviewed; that separate limitation should remain explicit.

### P1 — The 2.96% calculation is not established as a 90% confidence upper bound

Location: `shared/minimed/seasonality.js`, lines 67–95 and 98 onward.

The arithmetic reproduces a sample log-change standard deviation of 1.6782% and a multiplier giving 2.9577%. The problem is its statistical interpretation. Seasonal effects are estimated from the same seven revenue observations, using a trend and three seasonal coefficients in addition to an intercept. Only two regression residual degrees of freedom remain. The six adjusted changes are then treated as an ordinary sample with five degrees of freedom in a chi-square formula. Neither those degrees of freedom nor independent innovations are established by this procedure.

An independent simulation checks the entire estimator rather than repeating its formula. It generates 10,000 seven-quarter log random walks with independent Gaussian quarterly shocks of known standard deviation 3%, zero true seasonality, and 2% log drift. Each run fits the production seasonal adjustment and computes the production upper bound.

| Estimator in this synthetic experiment | Fraction of upper bounds containing the true volatility |
|---|---:|
| Production seasonal fit followed by the claimed bound | 57.99% |
| Control: no estimated seasonal adjustment | 89.84% |
| Claimed nominal upper-bound coverage | 90% |

Seed: `918273`; 10,000 trials; Monte Carlo uncertainty is about half a percentage point in standard-error terms for the production result. This is a counterexample to the confidence-bound claim under a simple, relevant data-generating process. It is **not** MiniMed forecast hit rate, and it does not determine MiniMed's true volatility.

For now the number can be described as a data-informed, model-dependent shock scale with an adjustment motivated by a chi-square formula. It should not be described as a validated conservative 90% confidence upper bound. A replacement estimator must account for seasonal fitting and dependence; simply substituting a smaller degrees-of-freedom number is not a sufficient derivation. Future interval calibration needs publication-safe forecast errors and observed coverage. The retained `uncalibrated` status is appropriate.

The [NIST upper one-sided standard-deviation interval](https://www.itl.nist.gov/div898/handbook/prc/section2/prc231.htm) describes the reference formula. [Forecasting: Principles and Practice](https://otexts.com/fpp3/toolbox.html) distinguishes residual diagnostics and notes that its multi-step interval calculations assume uncorrelated residuals. Applying a familiar formula after estimating seasonal effects on the same tiny sample requires an additional justification.

### P2 — Incomplete saved forecasts are still accepted under the current version

Location: `server/minimed/forecast-service.js`, lines 43–49; `shared/minimed/forecast.js`, `forecastSignatureData`.

The service returns any stored object with the current signature. It does not check output schema or required fiscal-year distributions. In an isolated memory store, a model-1.4 record with `periodSums` removed was returned without invoking the calculation function. This reproduces the mechanism described in the prior handoff; deleting one previous record resolves that instance but does not prevent recurrence.

Introduce an explicit forecast-output schema/algorithm identity and validate required fields against the expected period specifications. Recompute invalid output while preserving the invalid record for diagnosis. Numeric algorithm changes still need model/version discipline; an output-schema version alone cannot detect every numerical change within a model version.

The active cached forecast is complete and matches a fresh calculation. This finding concerns recovery/prevention, not an assertion that the current active row remains corrupt.

## Smaller interpretation corrections

- The shock's conditional median multiplier is one. That does not guarantee an unchanged median of the full mixture of parameter paths or annual totals. With the current seed, next-quarter median moves from $829.5082m to $829.7240m, and the eight-quarter-ahead median from $908.8965m to $908.0057m. These movements are small, but the test allows a 1% movement rather than proving invariance.
- Single-lever values solve a deterministic central path with a fixed simulation reconciliation, not a full re-estimated Monte Carlo median. Re-running the current attachment, ARPU and growth solutions produces FY27 medians about $0.12–$0.14m below guidance. They are useful approximations and should be labeled accordingly.
- A benchmark inside an uncalibrated model range is a statement about that simulation. It does not validate management guidance, establish a probability that guidance is correct, or establish that an investment view is realistic.

## Updated office-hours completion checks

| Criterion | Current assessment | Remaining boundary |
|---|---|---|
| Public data and provenance | Implemented | Product-level baseline still needs review before promotion |
| Reproducible analysis | Largely implemented | Incomplete-cache validation and schema identity are missing |
| Business drivers linked to forecasts | Partial | Renewals, churn, costs and seasonal/noise assumptions lack sufficient external validation |
| Hypothesis-led research workflow | Implemented | Theses, supporting/counter/context links, falsification, tasks, triggers, scenario links and revision control are present; analyst judgment is still required |
| Guidance/consensus divergence | Company guidance implemented; consensus manual | Annual refresh defect must be fixed; no connected consensus feed |
| Competitive/industry evidence | Partial | Peer evidence and coverage/product events can be linked to theses; independent payer, distributor and channel outcome evidence remains limited |
| Reuse across companies | Partial | Shared identities/SEC endpoints and peer collection exist; product parsers and structural forecast are MiniMed-specific |
| Evidence dependence | Analyst review supported | Shared-source/manual dependency groups do not estimate independence or evidence weights; Shapley explains model outputs only |
| Predictive accuracy / interval calibration | Not established | One eligible structural one-quarter backtest; no eligible two- to eight-quarter structural tests |

The sole matched structural case still has MAE $49.7997m versus $6.0000m for last-quarter revenue, with the actual outside the modeled 90% interval. That historical origin cannot estimate the added volatility layer, so its unchanged result neither validates nor disproves the new layer's future coverage.

## Reproduction artifacts

Artifacts are stored under `output/audit/1.4.0/`:

- `existing-tests.log`: 82 existing tests pass.
- `regressions.test.mjs` and `regressions.log`: one control passes; three assertions fail, representing two software defects.
- `statistical-check.mjs` and `statistical-results.json`: full-estimator coverage experiment.
- `live-audit.json`: running API versions and fresh-versus-cached comparison.
- `numeric-probe.json`: medians, bridge and lever checks.
- `lint.log` and `build.log`: successful code checks.

Run `node --test output/audit/1.4.0/regressions.test.mjs` and `node output/audit/1.4.0/statistical-check.mjs` from the project. These supplemental checks are kept outside the existing test glob to distinguish the submitted suite from newly discovered failures. They use synthetic or in-memory data and do not modify the live database. The review did not change model source or replace issued forecasts.
