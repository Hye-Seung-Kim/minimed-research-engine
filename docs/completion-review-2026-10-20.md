# MiniMed completion review

Reviewed 20 October 2026. Source revision: `52357c4`. Model: `1.6.0`; policy: `reference-1.2`; forecast output: `2`.

## Decision

The local research MVP is close to completion. Close the two findings below before signing off the current feature set. It can then be delivered as an evidence-linked research and scenario tool with an explicitly unvalidated reference forecast. It is not a validated prediction service or an unattended production deployment.

This review did not change model code, assumptions, frozen forecasts or their issue dates. The local development server was started and a fresh model-validation report was generated through the UI. Existing research records were left unchanged.

## Verification performed

| Area | Result and scope |
|---|---|
| Automated tests | 96/96 passed, including API, SQLite reopening, frozen scenario replay, research revision conflicts, source failure handling, look-ahead exclusion and forecast-output validation. The initial restricted run could not open local ports; the authorized rerun passed. |
| Lint and production build | Passed. |
| Built app and API | Isolated temporary SQLite and local port: root HTML, JavaScript/CSS assets, `/minimed`, health, forecast export and research export returned 200. |
| Live runtime | Browser and API show model 1.6.0 / reference-1.2. SQLite is active. |
| Public-source collection | Latest successful check 2026-10-20 09:43:36 America/New_York. Eleven core and two peer sources report OK. Six-hour checking enabled; next check 15:43:33 local. This verifies the current run, not every future upstream response. |
| Browser | All eight main screens opened. Research draft and source links loaded; forecast, guidance and scenario controls rendered. No captured console errors or warnings during inspection. Persistence and replay mutations were exercised in isolated integration tests rather than by adding user-facing sample records. |
| Validation | Recomputed through the live UI for snapshot `88b57db1c8bf2010`, model 1.6.0. The previous stored 1.1.0 report was correctly withheld by the UI. |
| Issued results | Zero realized eligible target quarters in the current live dataset. MAE and coverage remain null, not 0%. |
| Historical development case | One paired case: model absolute error $49.8m (5.91%); last-quarter benchmark $6.0m. This is insufficient to support an accuracy claim. |
| Optional integrations | MongoDB Atlas and AI calls were not tested; credentials are not configured. These are not required for the local SQLite workflow. |

## Findings to close

### 1. P2 — Nonfinancial refresh disables guidance-gap decomposition

**Observed:** The FY27 guidance card still displays the annual median and range, but replaces the decomposition with “Gap decomposition unavailable” and an instruction to refresh. The frozen forecast uses `d7a8a920610cd029`; the current snapshot is `88b57db1c8bf2010`.

**Reproduction:** Financial forecast signatures are identical for those two snapshots. Calling the comparison with the original snapshot returns `explanation.status = explained`; with the current snapshot it returns `unavailable`. The original forecast issue time remains 2026-10-20T01:48:47.780Z.

**Cause:** `shared/minimed/gap.js:44` requires exact dataset-version equality. `server/minimed/forecast-service.js` intentionally reuses the frozen forecast after a nonfinancial refresh, while `server/minimed/comparison-service.js:19` passes the current snapshot to the comparison. Refreshing unchanged financial inputs therefore cannot satisfy the message's suggested remedy.

**Correction:** Resolve decomposition inputs from the forecast's preserved snapshot and verify their compatibility with the period reconciliation. Keep current-actual checks intact: if reported-quarter composition or financial inputs changed, do not explain a mixed-vintage total. Do not merely remove the equality guard or regenerate the forecast to conceal the mismatch.

**Acceptance:** Add a service/API regression covering nonfinancial refresh → unchanged forecast ID and issue time → available decomposition → contributions reconcile to the displayed annual median. A genuinely incompatible actual-quarter composition must remain blocked.

### 2. P2 — Interval-evaluation policy differs between documentation and the app

**Observed:** `README.md:129`, the verification script's prose and `docs/forecast-validation.md` say the parameter-only historical interval is not counted as a coverage observation. Both the live forecast panel and freshly recomputed validation show one interval case, 0% descriptive coverage, and progress of 1/20.

**Cause:** `shared/minimed/backtest.js:44` counts any non-null coverage observation; the review gate at line 294 uses all reference cases. The new prose did not change or clearly separate this metric.

**Correction:** Define the intended metrics consistently: retain the historical interval miss as an exploratory result, and distinguish it from validation of the current revenue-shock interval and from prospective issued-forecast performance. If a separate eligibility gate is desired, encode the rule explicitly and apply it identically to wins and misses. Do not exclude a result simply because it missed or because an interval is labelled uncalibrated; empirical evaluation is how such claims are tested.

**Acceptance:** The UI, JSON, verification report and README agree on case counts and labels. Regression cases cover both parameter-only and shock-enabled intervals. No change to the frozen predictions or historical point errors is needed.

### 3. P3 — Runbook version is stale

`docs/minimed-runbook.md:100` still calls 1.5.0 the current model. The application and README say 1.6.0. Update the handoff document and describe the 1.6 sensitivity/validation changes. This is a documentation correction, not a reason to change the forecast.

## Improvements after local MVP sign-off

1. **Reviewed quarterly baseline promotion.** New SEC revenue can be discovered and scored, but the product-level operating baseline remains pinned to Q1 FY27. Add an explicit review/import flow with source dates, units, reconciliation, before/after comparison, approval record and rollback. Test a Q2 release end to end. Do not automatically promote unreviewed operating data.
2. **Backup and recovery.** The runbook describes stopped-server SQLite backup, but there is no demonstrated whole-workspace recovery procedure in this review. Restore a copy containing the database, snapshots and raw-source cache into a separate directory, then verify thesis history and exact scenario replay. The existing SQLite-reopen tests are not a backup recovery test.
3. **Prospective scoring protocol.** Preserve issued forecasts and score first-release actuals when available. Keep model/policy versions, target periods and forecast lead times visible. Revisions must not inflate sample size. Realized results and operating history are the next evidence gap; additional Monte Carlo paths cannot fill it.
4. **Longer operating history and sourced expectations.** Prioritize installed base, new versus renewal placements, churn and comparable product-cost history. Analyst consensus remains a dated manual-input feature; the current cards contain company guidance only.
5. **Always-on deployment only if required.** The current loopback service stops collecting while the computer sleeps or the server is off. An externally available service would need authentication, HTTPS, persistent storage, scheduled collection, health/failure monitoring and recovery testing. This is outside the completed local deployment scope.

## Completion boundary

After findings 1–2 and the runbook correction, local MVP sign-off is reasonable with the existing limitations prominently retained. Do not describe actual forecast accuracy or 90% coverage as established. Future quarters, more operating evidence and independent prospective evaluation are required for that separate claim.

## Resolution — 20 October 2026

The three findings above are now closed for the local MVP. The original findings are retained as the review record.

- **Guidance bridge:** The comparison service reads the original forecast snapshot. Decomposition remains available after nonfinancial refreshes when the financial signatures match. Current reported-quarter reconciliation still takes precedence; changed financial inputs, changed actual/forecast composition and missing original snapshots block the bridge. The annual comparison additionally checks each reported value and the exact forecast-quarter indices.
- **Evaluation wording:** All historical intervals with finite bounds remain in descriptive evaluation, including parameter-only intervals and both hits and misses. The historical case remains 0 of 1 included, MAE $49.8m. The UI, README, runbook, validation JSON and verification generator distinguish this from the current shock model's calibration and prospective results. Prospective results remain unmeasured with zero eligible actuals. Forecast-response metadata carries the shared evaluation policy without rewriting stored forecasts. Old validation reports must be rerun before appearing as current.
- **Runbook:** Updated to model 1.6.0 and documented comparison and interval-evaluation behavior.

Verification: **100/100 tests**, lint and production build passed in an isolated copy of the final source. The production build also passed after application to the working project. Four new regression tests cover nonfinancial refresh with unchanged issuance, missing/changed input rejection, new actual-quarter reconciliation, and symmetric interval accounting. The existing runtime test now rejects reports lacking the current evaluation definition.

Live verification confirmed the restored FY27 bridge reconciles to **$3,394.614368m**. The forecast uses original snapshot `d7a8a920610cd029`; current source snapshot is `88b57db1c8bf2010`. All six stored forecast records were compared byte-for-byte with their pre-change copies and are unchanged, including IDs and issuance dates. Model and policy remain **1.6.0 / reference-1.2** because the prediction calculation did not change. No commit or push was performed.

The live validation report was regenerated and the browser showed the corrected historical-evaluation labels and restored bridge without captured JavaScript warnings or errors. The verification script was also run against the archived SEC facts, producing consistent definitions and zero prospective cases; this offline reproduction is not a new external-source check.

Evidence: [live assertions](../output/audit/completion-2026-10-20/fixes/live-verification.json), [restored guidance bridge](../output/audit/completion-2026-10-20/fixes/guidance-restored.png), and [regression tests](../tests/completion-fixes.test.js).

**Sign-off:** The local evidence-linked research MVP can be marked complete within its documented scope. Actual forecast accuracy, unattended public deployment, quarterly operating-baseline promotion and whole-workspace backup recovery remain separate follow-up work. This sign-off does not establish investment or forecasting performance.
