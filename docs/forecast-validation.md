# Forecast validation — 19 October 2026

Model `1.6.0`, reference policy `reference-1.2`, validation `walk-forward-1.0`.

## What changed in 1.6

The reference numerical forecast is unchanged from 1.5.0. An exact comparison at the same snapshot and seed confirms identical quarterly, fiscal-year and cumulative distributions, margins and attribution. The model version and forecast output version (now 2) change to identify the additional diagnostic contract and stronger integrity checks.

**Future-shock sensitivity.** A new panel compares four explicitly assumed future innovation processes using the same 1,000 parameter paths and seed. These are not fitted alternatives or an ensemble; no scenario weights or actual coverage claims are assigned. Historical volatility still comes from the 1.5 independent-Gaussian estimator, so the alternatives are a stress of future behavior rather than a recalibration of historical volatility.

| Future innovations | Assumption | +8Q 90% modeled range ($m) |
|---|---|---:|
| Independent Gaussian | Reference process, 1,000-path control | 761.0–1,073.8 |
| Persistent | Stationary Gaussian AR(1), rho +0.5; same marginal variance | 702.8–1,144.8 |
| Reversing | Stationary Gaussian AR(1), rho -0.3; same marginal variance | 777.0–1,062.5 |
| Occasional large shocks | Independent Gaussian scale mixture: 10% at 2x scale, 90% at sqrt(2/3)x; same marginal variance | 767.0–1,085.0 |

The mixture's event frequency is a stated research assumption. Larger fourth moments do not guarantee a wider central 90% interval at every horizon. The panel compares its own rows; its 1,000-path control can differ from the 5,000-path headline through simulation sampling. Without enough publication-dated history to estimate volatility, the panel reports unavailable rather than implying that alternatives have been tested.

**Stored-result integrity.** Checks now bind the result to the running model, policy, original dataset, baseline identity and recorded inputs. They reject reversed or negative revenue quantiles, quantile/grid disagreement, wrong quarter indices, inconsistent terminal headlines, missing margin or reliability data, and mismatched annual reported-component values. Output version participates in the forecast signature. Invalid records continue to be quarantined before recalculation.

Nonfinancial source refreshes intentionally reuse a frozen forecast. Integrity checks now use its original preserved snapshot, so a review-only refresh does not cause a repair or rewrite the issuance date. The forecast service also preserves snapshots itself when used outside the HTTP app.

Verification: all 96 project tests and all four original independent-audit regressions pass. Lint and the production build pass. The running API returns model 1.6.0, output version 2 and no integrity issues. Browser checks show all four sensitivity rows with no captured JavaScript warnings or errors. Exact reference-equality and test logs are retained under `output/audit/1.6.0/`.

![Future shock sensitivity](minimed-interval-sensitivity.jpg)

The 1.5 volatility calculation and its distributional assumptions remain intact. Real MiniMed coverage is still uncalibrated; the single historical structural case remains insufficient to establish accuracy.

## What changed in 1.5 (response to the independent 1.4.0 audit)

The [independent review of 1.4.0](forecast-1.4-independent-audit.md) found three defects. All three reproduced, and its four regression checks now pass. Equivalent cases are in `tests/gap.test.js` and `tests/forecast.test.js`.

1. **Annual totals after a new actual.** `fiscalYearSpecs` now fixes every reported quarter before assigning simulated quarters. A comparison uses the saved annual distribution only if it fixed exactly the reported quarters shown in its table. Otherwise it is marked `stale` and shows no median or range from it. When a quarter after the reviewed baseline is fixed at its actual, the screen states that the remaining quarters are not conditioned on it. In the audit's synthetic Q2 case, the offset is now $1,843m with Q3–Q4 simulated.
2. **The volatility bound.** The 1.4 description of 2.96% as a 90% confidence upper bound was wrong. The chi-square formula treated six seasonally adjusted changes as independent, after seasonal effects had been fitted on the same seven quarters. In the audit's experiment it covered the true volatility 58% of the time. Model 1.5 instead simulates the exact estimator: the same quarters, unshrunk OLS seasonal fit, differencing and mean removal, under independent Gaussian shocks to log revenue. Unshrunk OLS effects make `R = s/σ` independent of the true trend and seasonality, so its simulated distribution is exact under that assumption.
   - The 90% upper bound is `s / R₀.₁₀`: 1.22% × 4.40 = **5.38%**. The audit's script now gives 90.5% coverage.
   - The fan does not use the upper bound as a fixed size. Each path draws `σ = s / R`, so the predictive pivot `s·√h·Z/R` carries uncertainty about σ itself. Under the stated assumption the shock layer's 90% range covered the realized cumulative shock in 89–90.5% of simulations, across true σ of 1–6%, horizons of 1–8 quarters, and with real seasonality and drift present.
   - This is a property of the estimator under an assumed process. It does not establish MiniMed forecast coverage. Autocorrelated, fat-tailed or regime-changing shocks are not covered, and the status remains `uncalibrated`.
3. **Incomplete cached forecasts.** Forecasts now carry `outputVersion`. `forecastOutputIssues` checks quarterly and annual distributions and their grids, and checks the fiscal-year specifications against the snapshot's reported quarters. An invalid cached record is copied to `forecast-quarantine` and recomputed with reason `repair`. A calculation that itself returns incomplete output is refused and not stored. On the running app, the 1.4.0 record without an output version was quarantined and repaired automatically. Model 1.5.0 then superseded it, because the volatility method changed the numbers.

The audit's smaller corrections are also adopted. The median is not exactly invariant to the shock layer: here it moves by −0.02% to +0.27%. Lever values are labeled approximate, because they are solved on the central path with the simulation adjustment held fixed. "Inside the range" is described as a statement about the simulation, not a probability that guidance is correct.

| | 1.4.0 | 1.5.0 |
|---|---:|---:|
| Shock size | fixed 2.96% | per-path draw; median 2.07%, 90% upper bound 5.38% |
| Q2 FY27 90% range | 789–873 | 789–875 |
| FY27 median (90% range) | 3,395.5 (3,230–3,573) | 3,394.6 (3,225–3,572) |
| Guidance percentile | 63rd | 66th, inside range |

The ranges barely moved: a smaller typical shock with heavier tails replaced a fixed one. What changed is the justification. The retrospective case is unchanged: its origin has too little history for the shock layer.

The current evidence does not support an accuracy claim. The reference model has one eligible one-quarter retrospective test. Last-quarter sales are a much better point prediction on that same case. No two- through eight-quarter reference errors can yet be measured.

## What changed in 1.4 (superseded in part by 1.5)

**Ranges.** Earlier fans contained only parameter draws, so the one-quarter 90% range was about ±1.4%. Historical quarter-on-quarter changes and the one retrospective error were several times larger. Model 1.4 adds an independent quarterly revenue shock that accumulates as a random walk in log revenue. Its size comes from seasonally adjusted, 13-week-basis quarter-on-quarter changes published by the cutoff. Six changes give a sample s.d. of 1.68%. Because six observations understate tail risk, the upper 90% confidence bound is used: `s × √((n−1)/χ²₀.₁₀(n−1)) = 2.96%`. The shock scales revenue only, so margins absorb it, and it preserves the median. With fewer than four adjacent changes no shock is applied, and the fan is labeled parameter-only. No fallback value was chosen after seeing the holdout. The retrospective origin has one adjacent change, so its prediction is unchanged.

| Target | 1.3 90% range | 1.4 90% range | Half-width |
|---|---:|---:|---:|
| Q2 FY27 | 818–841 | 789–873 | ±5.0% |
| Q4 FY27 | 839–914 | 796–961 | ±9.5% |
| Q1 FY29 | 812–1,029 | 756–1,096 | ±18.7% |

These are in-sample volatility estimates. Out-of-sample coverage remains unverified, so the interval status stays `uncalibrated`.

**Annual comparisons.** The forecast now stores simulated totals for each fiscal year covered by reported plus forecast quarters, from the same paths, with a 1st–99th percentile grid. An annual benchmark is compared with that distribution's median and located as a percentile. FY27 is $3,395.5m (90% range $3,230m–$3,573m). The company's ≈$3,430m implied reported revenue sits at the 63rd percentile, inside the range, so the −1.0% gap is not evidence that either view is wrong. Older forecasts without the distribution fall back to the labeled sum of quarterly medians.

**Gap bridge.** `shared/minimed/gap.js` decomposes the model's number with exact Shapley values over five policy groups, using the deterministic central path, plus a Monte Carlo reconciliation term. It also solves for the single-assumption values that would match the benchmark.

| FY27 bridge | $m |
|---|---:|
| Q1 reported + 3 × 13-week run-rate (807.2) | 3,264.6 |
| Installed-base growth (assumed renewal share and churn) | +55.4 |
| New-patient growth | +0.5 |
| CGM attachment trend | +27.0 |
| CGM revenue per attached user | −6.6 |
| Seasonality | +55.6 |
| Monte Carlo median less central path | −1.1 |
| **Model median** | **3,395.5** |
| Company implied reported revenue | 3,430 |

Matching guidance with one assumption alone would need end-of-horizon attachment of 82.2% (policy 74.9%), CGM revenue per attached user of +4.2% a year (policy −1.0%), new-patient growth of 27% a year (policy 0.7%), or a uniform +1.35% on Q2–Q4. The decomposition explains the model's own number, not the company's assumptions.

## What changed in policy reference-1.2

Policy 1.1 held CGM attachment at its latest level and set CGM revenue per attached user growth to zero. Holding a variable flat is not neutral when it has moved steadily: annual attachment rose 52% → 59% → 66%. Policy 1.2 projects reviewed annual product trends public at the cutoff, damped by a fixed 50%. That damping matches the damped year-over-year benchmark and was not chosen from holdout errors.

- Attachment follows half its mean annual logit change, so it saturates: 69.0% → 74.9% after eight quarters.
- In the model, CGM / consumables revenue equals attachment × relative CGM revenue per attached user. That ratio grew 6.3% a year, while attachment alone grew about 12% a year. Per-user CGM revenue is therefore set so the ratio follows half its own trend (+3.1% a year): −1.0% a year after attachment. Extending attachment alone would overstate CGM.
- Consumables revenue per pump user is not identified because there is no installed-base history. It stays flat. Consumables revenue grew 10–12% a year historically, so this remains the largest known source of downward bias.
- With fewer than two annual disclosures public, attachment is held flat and per-user growth is zero.

| Target | Policy 1.1 | Policy 1.2 | YoY under 1.2 |
|---|---:|---:|---:|
| Q2 FY27 | 826.0 | 829.5 | +10.3% |
| Q3 FY27 | 841.4 | 848.5 | +7.4% |
| Q4 FY27 | 863.6 | 874.4 | +4.5% |
| Q1 FY29 | 880.1 | 908.9 | — |

The retrospective case is unchanged. On 3 June 2026 no annual product disclosure was public; the FY26 10-K arrived on 29 June. Issued performance is separated by policy version, so 1.1 and 1.2 forecasts are never pooled.

## What changed in 1.3

`shared/minimed/seasonality.js` estimates fiscal-quarter effects from total revenue published by the forecast's own cutoff. The 14-week Q1 FY27 is first put on a 13-week basis, using the disclosed bridge for the baseline quarter. The fit is `log(revenue₁₃) = a + b·t + s_q` with `Σ s_q = 0`. Each effect is shrunk by `n_q / (n_q + 1)` toward zero and recentred. Seasonality is applied only when all four fiscal quarters are observed and at least two residual degrees of freedom remain. Otherwise it is withheld and reported as unavailable.

With seven quarters (Q2 seen once, the others twice) the applied effects are Q1 −1.7%, Q2 −0.4%, Q3 +0.3% and Q4 +1.8%. The unshrunk estimates are −2.5%, −0.7%, +0.5% and +2.7%. Seasonality scales revenue relative to the baseline quarter's season. Effective operating cost is not scaled, so margins carry the seasonal swing. Its estimation error is not part of the fan.

| Target | 1.2 median | 1.3 median |
|---|---:|---:|
| Q2 FY27 | 815.6 | 826.0 |
| Q3 FY27 | 825.0 | 841.4 |
| Q4 FY27 | 834.4 | 863.6 |
| Q1 FY28 | 843.7 | 843.7 |

The retrospective case is unchanged. On 3 June 2026 only Q3 FY25, Q3 FY26 and Q4 FY26 were public, so seasonality is unavailable at that origin. Using later-published quarters to estimate it would leak future information. The accuracy effect of seasonality is therefore unmeasured. It will first be tested by forecasts issued under model 1.3.

## What changed in 1.2

Model 1.1 removed the disclosed extra week from a 14-week baseline but never added it to a 14-week target. The fiscal year ends on the last Friday of April; FY24–FY26 year ends and the 14-week Q1 FY27 confirm this, and a 53-week year carries its extra week in Q1. Model 1.2 adds the selected extra-week ppt to modelled 13-week revenue and effective operating cost in a 14-week target quarter. That approximates ppt × prior-year organic revenue. Pump placement timing is not re-dated.

The next 53-week year is FY32, so the current eight-quarter forecast is unchanged. The one retrospective case targets the 14-week Q1 FY27, so its result changes. The 1.1 result looked accurate because the missing extra week (about +$42m) offset an over-prediction of similar size. That remaining over-prediction comes from projecting a seasonally strong Q4 into a seasonally weak Q1. Model 1.3 adds seasonality, but it cannot be estimated at that origin.

## What changed in 1.1

The old baseline deducted the historical year-over-year FX bridge before forecasting future reported USD sales. With zero assumed future currency movement, that mixed an organic-growth comparison basis with a nominal-dollar target. Model 1.1 retains the current reported currency basis, removes only the disclosed extra-week effect, and applies any explicit future FX scenario separately. The Q1 FY27 starting revenue is now `843 − 716 × 0.05 = $807.2m`. Previously it was $793.2m.

Historical structural tests now use the same reference policy as production forecasts. The earlier validation routine used the custom-scenario defaults, including assumed ARPU growth. Those results are not presented as production-policy validation.

Unobserved renewal share and churn remain structural assumptions. Six explicit stress scenarios vary renewals from 35% to 75% and quarterly churn from 0.5% to 1.5%. Their medians are shown separately from the Monte Carlo fan. These stresses have no assigned probabilities.

## Revenue evidence

SEC Company Facts for CIK 2062583 were retrieved on 19 October 2026. Filing dates and accessions are preserved in the bundled snapshot; the same extraction runs during normal source refreshes.

| Fiscal quarter | Revenue ($m) | Method | Earliest availability used here |
|---|---:|---|---|
| Q3 FY25 | 687 | Standalone quarter | 17 Apr 2026 |
| Q4 FY25 | 724 | Annual less nine months | 29 Jun 2026 |
| Q1 FY26 | 723 | Standalone comparative | 8 Sep 2026 |
| Q2 FY26 | 752 | Nine months less Q3 less Q1 | 8 Sep 2026 |
| Q3 FY26 | 790 | Standalone quarter | 17 Apr 2026 |
| Q4 FY26 | 837 | Reviewed earnings release | 3 Jun 2026 |
| Q1 FY27 | 843 | Reviewed earnings release | 1 Sep 2026 |

A quarter reported retrospectively does not become available at its period end. Q2 FY26 is reconstructed only after the Q1 comparator is public on 8 September. The two comparatives are not counted as earlier forecasting origins. Every difference carries its component periods, values, filing dates and source links.

Product-level operating history still has only two reviewed quarters. Seven revenue observations do not provide seven structural backtests.

## Measured results

The shared structural case predicts Q1 FY27 from the Q4 FY26 release on 3 June 2026. The actual was first released on 1 September. All revenue is reported USD millions.

| Method on the same case | Predicted median | Actual | Absolute error |
|---|---:|---:|---:|
| Reference 1.2–1.3, reported currency basis | 892.8 | 843.00 | 49.8 |
| Reference 1.2–1.3, previous FX deduction (diagnostic) | 839.5 | 843.00 | 3.5 |
| Reference 1.1, reported currency basis (superseded) | 850.29 | 843.00 | 7.29 |
| Reference 1.0, previous FX deduction (superseded) | 799.49 | 843.00 | 43.51 |
| Last reported quarter | 837.00 | 843.00 | 6.00 |

The model 1.2–1.3 reference 90% range does not contain the actual. The FX-deduction diagnostic now happens to land closer, as the 1.1 basis did before. Neither basis is chosen on that evidence. With one case, which variant "wins" depends on errors that partly offset, not on which specification is correct. Holding current exchange rates for a nominal-dollar target remains the reasoned choice. Every change here was inspected against this holdout, so results are development diagnostics and need confirmation on future issued forecasts.

Why the reference case misses (`node scripts/diagnose-backtest.mjs`): at the 3 June cutoff only Q3 FY25, Q3 FY26 and Q4 FY26 were public. Seasonality needs every fiscal quarter observed and the revenue-shock layer needs four adjacent changes, so both were unavailable. The model added the 5% extra week for the 14-week Q1 FY27 correctly but carried Q4's run-rate into Q1 with +1.6% underlying 13-week growth. Net of the disclosed extra week, the actual fell 4.1%. Today's estimate puts the Q4→Q1 seasonal step at −3.4%; with that hindsight factor the median would be $862.5m, so roughly $30m of the $49.8m miss is missing seasonality and the rest is underlying growth. The $881m–$906m fan was parameter uncertainty only. It remains one failed historical modeled-range observation (0 of 1 included), with its interval score retained. It is not a test of the current revenue-shock calibration or prospective issued-forecast accuracy. The same inclusion rule applies to hits and misses. The last-quarter benchmark's small error comes from the seasonal drop and the extra week roughly cancelling. The issued Q2 FY27 forecast has seven public quarters, provisional seasonality and an estimated shock layer.

The last-quarter benchmark also has an earlier one-quarter case, Q3 FY26 to Q4 FY26, with a $47m error. Its $26.5m MAE across two cases must not be compared directly with the reference model's $49.8m across one case. The UI reports matched-case comparisons explicitly.

Seasonal-naive and damped YoY candidates have no eligible one-quarter cases under the publication-date restriction. They are shown as unmeasured. No results are imputed for missing quarters or unavailable operating inputs. EBITDA is not backtested because comparable, publication-dated cost inputs are insufficient.

## Review gates

The report checks at least eight contiguous revenue quarters, eight distinct one-quarter reference origins, twenty interval cases, and lower paired MAE than the last-quarter benchmark. These are minimum engineering review gates, not a statistical guarantee. The present dataset fails all four gates.

Each report includes MAE, RMSE, MAPE, signed bias, observed interval coverage and the 90% interval score. Metrics are grouped by horizon. Coverage and interval scores are absent for methods that produce point predictions only. The 90% interval score is width plus a `2 / 0.1` penalty times the distance outside the interval; lower scores are better.

Published forecasts are assessed separately when a later SEC revenue fact or reviewed release arrives. Existing forecasts remain frozen. Results are separated by model, policy and horizon, and distinct actual quarters are counted because multiple forecast revisions can share the same target.

## Reproduce

```sh
npm run data:history
npm run validate
node scripts/diagnose-backtest.mjs
node scripts/verify-issued.mjs
npm test
npm run lint
npm run build
```

`data:history` updates the local SEC history without promoting the product-level baseline. Use `-- --bundle` only to update the repository's bundled snapshot. For a downloaded SEC response use `-- --file /path/to/companyfacts.json`. Restart a running server after CLI collection. The app's normal refresh applies new facts immediately.

`validate` writes a versioned JSON report under `output/validation/`. The app saves full validation runs in its configured store. `GET /api/minimed/validation/export` exports the last saved report and its original snapshot. Forecast reliability summaries refresh when reviewed financial inputs or SEC revenue facts change.

The next evidence needed is earlier publication-dated operating data: pump placements, new-versus-renewal share, users, attachment and adjusted costs. Parent-company diabetes segment totals have a different reporting perimeter and are not silently merged into the standalone MiniMed series.

## References

- [SEC Company Facts, MiniMed](https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json)
- [SEC API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
- [Q4 FY26 earnings release](https://www.sec.gov/Archives/edgar/data/2062583/000162828026040036/exhibit991-fy26q4earningsr.htm)
- [Q1 FY27 earnings release](https://www.sec.gov/Archives/edgar/data/2062583/000162828026059699/exhibit991-fy27q1earningsr.htm)
- [Forecasting: Principles and Practice — benchmarks, forecast errors, interval scores and time-series cross-validation](https://otexts.com/fpp3/toolbox.html)


## Completion fixes — 20 October 2026

Model 1.6.0 and reference policy 1.2 remain unchanged. These changes repair comparison input selection and clarify evaluation labels; they do not reissue frozen predictions.

Guidance decomposition now loads the forecast's original snapshot. It is available after nonfinancial refreshes only when the full financial forecast signature remains equal. Current actuals still determine reconciliation. Changed reported-quarter composition, different financial inputs or a missing original snapshot blocks decomposition. Annual checks compare individual reported values and forecast-quarter indices, not just their total.

Historical 90% range inclusion retains all finite modeled ranges, including parameter-only ranges, regardless of outcome. The current development case remains 0/1 with the same $49.8m point error and interval score. It does not establish current shock-layer calibration. Prospective performance remains a separate, publication-dated population with zero realized targets. The JSON reports and forecast-response metadata carry the same evaluation definition as the UI. Saved predictions are not mutated to update explanatory metadata. Reports lacking that definition must be rerun before being displayed as current.
