# Research workflow

This update follows the Longaeva investment research office hours on 8 October and technical/data office hours on 29 September 2026. The aim is to make a research question, its evidence and the conditions for revisiting it visible in one place. It does not change the model's accuracy status.

## Working through a thesis

Open **Research workspace** and start a blank thesis or use a suggested draft. The drafts cover CGM attachment, insurance access and new patients, and transition costs. They are starting questions, not accepted investment conclusions.

1. Write the claim and the business driver it depends on. Define what would disprove it before marking it active.
2. Attach supporting, countering or contextual evidence. Each item retains its original source, publication date, period and unit. Peer-company revenue is industry context; it is not MiniMed market share.
3. Put claims that depend on the same underlying information in an analyst-defined dependency group. Shared sources are also shown for review. Neither grouping produces a probability or automatically halves the weight of a source: one document can support independent claims.
4. Record the remaining investigation as tasks. Set a review date and, where useful, an observed-metric threshold. A threshold is evaluated on a reported KPI in the selected units and frequency. It does not turn a modeled value into an observation.
5. Link a saved scenario to show the numerical consequences of the assumptions. The link does not change the reference forecast or the saved scenario.
6. Save the thesis. Review alerts identify due dates, new or changed relevant evidence and observed threshold breaches. A human still decides whether the thesis stands.

Edits have revision numbers. If two windows edit the same thesis, the older write is rejected rather than silently replacing the newer one. Evidence review has an explicit acknowledgement: saving a wording change does not silently mark new evidence as reviewed. Archiving stops alerts and retains the record. The JSON export includes revision and source context.

## Guidance and consensus

The **Forecast** screen compares the model with dated company guidance and any benchmarks entered by an analyst. Each benchmark records its publisher, source URL, publication date, fiscal period, range and measurement basis.

The reviewed 1 September 2026 MiniMed materials include two different FY27 figures:

- Approximately **10.5% organic revenue growth** in the [earnings release](https://investors.minimed.com/2026-09-01-MiniMed-Delivers-Strong-Start-to-Fiscal-Year-2027-with-U-S-Growth-Acceleration).
- Approximately **$3.43 billion implied reported revenue**, including a roughly 30 basis point currency tailwind, in slide 15 of the [earnings presentation](https://mmx.prnewswire.com/media/MS1979079/Earnings-Presentation-FY27Q1-FINAL.pdf?id=OA2922048&p=original).

The model targets reported USD revenue. The organic-growth figure therefore has no numerical model comparison. For an annual reported-revenue comparison, all four fiscal quarters must be covered by reported actuals or forecast quarters. The result is labeled **actuals plus sum of quarterly medians**; summing marginal medians does not establish the median or interval of a joint annual distribution.

A benchmark published after the forecast was issued is not presented as information available to that forecast. Incompatible periods, currencies or bases are explained as unavailable comparisons. User-entered consensus remains labeled as user-entered. There is no connected consensus feed, and the app never relabels its own reference forecast as market consensus.

## Model and data versions

The browser compares its expected model and policy with the API and saved forecast. A mismatch appears as an alert. Calculation workers also reject a different version from the server that started them. Development mode restarts the API after imported source changes; production mode still requires a restart after deployment. Saved validation must match the current data, model and policy before it is restored to the screen.

Model **1.5.0** (revenue-shock ranges with a simulation-calibrated volatility estimate, and annual distributions; see forecast validation) and policy **reference-1.2** are in place. Their publication-safe seasonality and product-trend rules are documented in [forecast validation](forecast-validation.md). This workflow update neither tunes those rules against the single holdout nor assigns new confidence percentages.

## Reuse and remaining work

Company identity, SEC endpoints, reporting scope and fiscal-calendar metadata are centralized for MiniMed, Insulet and Dexcom. This provides a reusable collection boundary. Product-level document extraction and the stock-flow model still require company-specific review; registering another company does not make it a supported forecasting target.

The largest remaining evidence gap is historical operating data: new-versus-renewal placements, installed users, churn and comparable adjusted costs. Revenue history alone cannot identify these quantities. The structural reference model still has only one eligible retrospective one-quarter case and does not beat the last-quarter benchmark on that case. Prospective issued forecasts remain the appropriate next test.

## Meeting references

- [Investment research office hours](https://app.fireflies.ai/view/Longaeva-Hackathon-Office-Hours-Investment-Research::01M49EKGH62NXKX92QF0FZSVXW): 22:31–25:14 for the analyst-led hypothesis and monitoring workflow; 33:04–38:25 for correlated evidence.
- [Technical/data office hours](https://app.fireflies.ai/view/Longaeva-Hackathon-Office-Hours-Technical-Data::01M3MXCAEK6044W5SGKRQ67H21): 48:49 for company-specific data relevance; 52:55–53:33 for repeatability, extensibility and usefulness in an investment workflow.

The meetings supply design context. Participant examples are not treated as universal requirements, and the app's validation gates are internal review criteria rather than official competition rules.


## Verification

The integrated change passes 76 automated tests, lint and a production build. Tests cover publication and unit restrictions, annual reconciliation, invalid source links, duplicate benchmarks, archived records, SQLite reopening, stale-revision conflicts and newly discovered filing alerts. Browser checks confirmed saving a suggested CGM thesis as a draft, restoring it after reload, protecting unsaved edits and displaying the reviewed guidance comparison. The browser recorded no warnings or errors during these checks.

The running app uses model `1.5.0`, policy `reference-1.2` and snapshot `d7a8a920610cd029`. Its FY27 comparison is the median of simulated annual totals, $3,394.6m (90% range $3,225m–$3,572m), versus approximate company implied revenue of $3,430m: about −1.0%, with guidance at the 66th percentile, inside the range. The gap bridge attributes the model total to installed-base growth (+$55.4m), seasonality (+$55.6m), attachment (+$27.0m), CGM revenue per user (−$6.6m) and new-patient growth (+$0.5m) from a $3,264.6m run-rate anchor. This is a difference in expectations, not measured forecasting performance. No new full public-source collection was required for this workflow check; current collection scheduling and publication-safe forecast behavior are preserved.

![Research workspace](minimed-research-workspace.jpg)

![Guidance comparison](minimed-guidance-comparison.jpg)
