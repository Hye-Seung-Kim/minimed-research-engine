# AI filing review — implementation verification

20 October 2026. Model 1.6.0 / reference-1.2 calculation retained.

Implemented the Evidence room's public-filing selection, quarterly structured extraction, cited source blocks, editable review, deterministic validation, explicit approval/rejection and export. Approval records survive collection and restart; CLI evaluation reads the same reviewed data overlay as the API. Full baseline promotion requires reported user-base and cost data. Draft creation and editing do not change forecasts.

Verification:

- Canonical project: **107 tests passed**, lint passed, production build passed.
- Seven additional tests cover real disclosure excerpts, schema/provider failures, citation/unit/value/product checks, stale revisions, approval persistence, synthetic baseline promotion and forecast validity, div/span prose, arbitrary-source rejection, API reopening, and effective CLI snapshots.
- Isolated browser test: manually entered the actual Q1 FY27 revenue/product/NPS/attachment values with source citations. Product sum and SEC cross-check passed; explicit approval created a new isolated dataset and forecast. These were manual inputs, never presented as AI output. No test approval entered the user's database.
- Canonical API: configured AI reported true, 16 discovered financial source options, no persisted test drafts.
- All six stored forecast records remained byte-identical to the pre-application copies, including issuance dates.
- No captured JavaScript errors/warnings in the inspected main screen.

Live provider check:

The user's key successfully authenticated for model listing. Configured `gpt-5.4-mini-2026-03-17`, which the account lists and official model documentation supports for structured outputs. Two actual extraction attempts against the public Q1 filing returned HTTP 429. No recognized quota subtype was returned, so this report does not assert a specific billing or rate-limit cause. Failure metadata is archived alongside this report. No successful extraction output exists to score; extraction quality remains unmeasured. The check can be rerun after API project usage/rate limits and billing are resolved.

No secrets are in this artifact. The real key remains in the ignored server-side .env. No commit or push was performed. Implementation and limitations: [AI filing review](../../../docs/ai-filing-review.md).
