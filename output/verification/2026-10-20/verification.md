# Issued forecast verification

Checked 2026-10-20T03:13:47.455Z. Model 1.6.0, policy reference-1.2.

## Result

Saved forecast versions: 6. Distinct target quarters across them: 8. Realized target quarters eligible for prospective scoring: 0.

Actual forecast hit rate, MAE, MAPE and interval coverage are not measurable yet. Zero eligible observations is not a 0% hit rate.

The latest first-release actual in the checked source data is Q1 FY27: $843m, published 2026-09-01.

## Frozen next target

Forecast 7402c0a2bba2aa590cae60fa5138f7a3af38455ec420e0e3970fa8acdfca821b, issued 2026-10-20T01:48:47.780Z, targets Q2 FY27. Median $829.06m; modeled 90% range $788.49m–$875.23m. Actual: awaiting publication.

## Historical development diagnostic

2026-06-03 → Q1 FY27: prediction $892.80m, actual $843.00m, absolute error $49.80m (5.91%). Actual inside the 90% interval: no. Matched last-quarter benchmark absolute error: $6.00m.

This is a retrospective development test, not a forecast actually issued before that result. It does not establish the new volatility layer’s coverage. Models and policy versions are reported separately; repeated forecast revisions do not create additional independent actual quarters.

## Evidence and reproduction

SEC Company Facts SHA-256: 7be1e305297a2c2e92ec33499243f0752ae5bb0286f4551d3f56e59731d28794. Input mode: supplied-file.

[SEC Company Facts](https://data.sec.gov/api/xbrl/companyfacts/CIK0002062583.json), [MiniMed FY27 quarterly results](https://investors.minimed.com/2027), [Q1 FY27 release](https://investors.minimed.com/2026-09-01-MiniMed-Delivers-Strong-Start-to-Fiscal-Year-2027-with-U-S-Growth-Acceleration).

The JSON report retains scored/pending decisions, per-version metrics and hashes of frozen forecasts. The CSV is a forecast ledger. Hashes detect changes relative to this local archive; they are not independent timestamp certification. The script reads stored predictions and does not refit them, replace them, or write scoring results back to the live database.

From the project root: node --env-file-if-exists=.env scripts/verify-issued.mjs

For offline reproduction: node scripts/verify-issued.mjs --facts /path/to/sec-companyfacts.json --output /path/to/report-directory

The publication rule conservatively excludes same-UTC-date actuals because source dates have no publication times. Local model versions can change after export; retain the source revision when reproducing old retrospective diagnostics.
