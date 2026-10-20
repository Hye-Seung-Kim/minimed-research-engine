# Filing extraction and analyst review

The Evidence room now includes a quarterly filing review workflow. An AI provider (Anthropic Claude by default, or OpenAI) drafts structured values and citations; deterministic checks and an explicit analyst approval control entry into the research dataset. This feature does not train or automatically improve the forecast model.

## Workflow

1. Select a known MiniMed SEC document and a completed fiscal quarter, such as Q1 FY27.
2. Choose **Extract with AI**. The server supplies source blocks to the Responses API with a strict schema, `store: false`, a 60-second timeout and an 8,000 output-token cap. At most 120,000 source characters are supplied. Truncation is disclosed. A source excerpt is public data; no API key is sent to the browser.
3. Inspect each value, its status, unit, exact quote and source block. Inspect the full source to confirm period, column, worldwide scope and adjusted versus GAAP definitions. Missing or ambiguous fields remain null.
4. Edit values/citations as necessary, add a review note, and choose **Save edits & recheck**. Older revisions cannot overwrite newer edits.
5. Check the source-review acknowledgement and approve. Draft generation, editing and rejection do not change the dataset.

Without credentials, **Open manual review** opens the same source and validation workflow with empty fields. It never presents deterministic or mocked output as an AI response.

## Supported fields and checks

The schema covers total and product revenues, new pumps sold (including renewals), CGM attachment, pump users, adjusted gross profit, adjusted EBITDA, services costs, extra-week bounds, prior organic revenue and organic growth. Monetary values use USD millions; placements and users use counts; attachment/growth use percent and extra-week effects use percentage points.

Approval requires total revenue, four product categories, NPS and attachment. Quotes must appear in a server-preserved source block and contain the proposed value (or a supported explicit scale). Product revenues must reconcile within a 2m rounding tolerance. Where available, SEC quarterly revenue is checked within 1m. Missing SEC data is disclosed and requires analyst review; no agreement is fabricated.

These checks do not prove semantic correctness. A row can contain several columns or a similar number for another period. Human review is mandatory. This is especially relevant to annual and year-to-date tables. There is no inferred residual revenue, installed base, renewal share or missing cost value.

## History approval versus baseline approval

**Approve operating history** adds the reviewed quarterly row and cited metrics. Existing current-baseline values cannot be changed through this path; corrections need explicit baseline approval.

**Use this quarter as the forecast operating baseline** additionally requires reported pump users, adjusted gross profit, adjusted EBITDA and services costs. A 14-week quarter also requires both extra-week bounds and prior-year organic revenue. Historical quarters cannot move the baseline backwards. The baseline uses the reported user count, with zero bridge quarters. Forecasts retain the existing model/policy calculation and are recomputed from the newly approved snapshot.

The default source menu contains the known financial filings and earnings releases plus discovered 8-K/10-Q/10-K documents. An 8-K may contain no operating data; its primary document is not automatically expanded into attached earnings exhibits. Review will stay blocked when required values are absent. There is no arbitrary URL-fetch endpoint.

## Persistence and failure behavior

Approval writes an immutable record to `reviewed-imports`, preserving the exact source blocks/hash, reviewed fields, review note, generation metadata and draft revision. `extraction-drafts` and `extraction-revisions` retain the proposal and editing history. Dataset writes and collection are serialized. The original source snapshot and every issued forecast remain available.

Approved imports are replayed in approval order after source collection and on startup. Validation and verification CLI reports read the same effective snapshot as the API. Refreshing sources does not silently undo an approved import. A later source correction needs another reviewed decision; automated conflict resolution and approval rollback are not implemented.

If forecast recalculation fails after approval, approval remains saved and the response reports that the forecast is pending. Reopening the forecast retries the calculation. An API refusal, timeout, missing credentials or invalid response does not change model inputs.

## Configuration and actual-call verification

Set `ANTHROPIC_API_KEY` (model defaults to `claude-sonnet-5-5`; override with `ANTHROPIC_MODEL`) or `OPENAI_API_KEY` and `OPENAI_MODEL` in the project's ignored `.env`, then restart the local server. `AI_PROVIDER=anthropic|openai` selects explicitly; otherwise the first provider with a key is used, Anthropic first. Both go through `server/minimed/llm.js`: Claude receives the JSON schema through `output_config.format` (structured outputs), OpenAI as a strict Structured Outputs format. Claude's document-citation feature is not used because it cannot be combined with a schema-constrained response; the deterministic quote-in-block check applies to both providers instead. Do not put a key in chat, source control or a client-side `VITE_` variable.

To make a real provider call and compare against the existing reviewed source-specific Q1 metrics:

```sh
node --env-file-if-exists=.env scripts/check-ai-extraction.mjs --source q1 --period 'Q1 FY27' --provider anthropic
node --env-file-if-exists=.env scripts/check-ai-extraction.mjs --source q1 --period 'Q1 FY27' --provider openai
```

This writes a provider result, citation validation and per-field comparison under `output/ai-check/`. It never approves data. The reference consists of previously reviewed development examples, not an independent holdout. Report correct/missing/incorrect fields separately; a successful HTTP call or schema match is not extraction accuracy. API usage is recorded in tokens where the provider returns it; no unsupported monetary cost estimate is displayed. There is no automatic retry or background AI loop.

**Live Claude check (20 October 2026, `claude-sonnet-5-5`, [report](../output/ai-check/anthropic-q1-fy27/report.json)):** one real extraction of the Q1 FY27 earnings release (Exhibit 99.1; 7,500 input and 1,685 output tokens). The first attempt failed with HTTP 400 because the model does not accept a forced `tool_choice`; the provider layer now uses structured outputs and the failure record is kept beside the report.

| Outcome over 15 metrics | Count |
|---|---:|
| Value, unit and quote correct against the reviewed reference | 9 of 11 reference metrics |
| Correct value (4 and 6) but unit returned as `%` instead of `percentage points` (extra-week bounds) | 2 — blocked by the unit check |
| Returned `not-reported`; confirmed absent from this document (installed base, adjusted gross profit, adjusted EBITDA, Medtronic services; they are in the 10-Q) | 4 |
| Fabricated or wrong values | 0 |

Product revenues reconciled to total (difference 0.00) and revenue matched the SEC fact. Because of the two unit errors the draft could not be approved without correction, which is the intended behavior. This is one document whose reference values were seen during development, so it is a smoke test, not an accuracy estimate.

**Follow-up after one prompt rule (same day):** the instructions now state that a written "4-6% benefit" is 4 and 6 percentage points. This rule was written after seeing the Q1 result.

| Run | Reference metrics exact | Fabricated values | Checks | Can approve |
|---|---:|---:|---|---|
| Q4 FY26 release, first run with the rule ([report](../output/ai-check/anthropic-q4-fy26/report.json)) | 10 of 10 | 0 | reconciliation and SEC pass | yes |
| Q1 FY27 release, rerun ([report](../output/ai-check/anthropic-q1-fy27-unit-rule/report.json)) | 11 of 11 | 0 | reconciliation and SEC pass | yes |

In Q4 FY26 the model took the quarterly column rather than the adjacent year-to-date column (pumps $146m, not $546m), reported installed base (~659,000), and left the FY27 extra-week guidance and the EBITDA-margin guidance unreported for Q4 itself. The five fields it left empty are absent from that release. Q4 FY26 was not used to write any instruction, but its reference values were entered manually earlier in the project; the Q1 rerun only confirms the unit fix on the case it was written for. Two documents are still a smoke test, not an accuracy estimate.

**OpenAI status:** authentication succeeded with `gpt-5.4-mini-2026-03-17`, but two real Q1 extraction attempts returned HTTP 429 with no recognized quota subtype. No OpenAI extraction accuracy is claimed. Tests use labelled test doubles and official-disclosure excerpts. A separate manual browser test using actual Q1 disclosures completed source editing, product/SEC reconciliation and approval into an isolated test database. No test approval was applied to the user dataset.

## API

- `GET /api/minimed/ai/extractions` — sources, drafts and validation states
- `POST /api/minimed/ai/extractions` — `{sourceId, period, mode: "ai" | "manual"}`
- `GET /api/minimed/ai/extractions/:id` — saved draft and current validation
- `PUT /api/minimed/ai/extractions/:id` — reviewed fields, promotion choice, note and expected revision
- `POST /api/minimed/ai/extractions/:id/approve` — revision, expected data version and source-review acknowledgement
- `POST /api/minimed/ai/extractions/:id/reject` — revision
- `GET /api/minimed/ai/extractions/export` — draft, revision and approval history

The existing optional evidence-annotation endpoint remains available. It does not feed forecasts. Challenger-model proposals, guidance narrative generation and automatic event interpretation remain follow-up work.

Structured output is a formatting constraint, not a guarantee of factual correctness: [Anthropic structured outputs](https://docs.anthropic.com/en/docs/build-with-claude/structured-outputs), [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
