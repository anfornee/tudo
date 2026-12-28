# Finance verification

## Automated checks

Deterministic automated tests decide whether financial logic meets its rules.
Keep calculations deterministic and include tests for each affected rule, boundary
and error path. Add regression tests for confirmed defects wherever practical.
Run `npm test`, relevant feature suites, `npx tsc --noEmit`, `npm run lint` and
`git diff --check`. Use `npm run test:rules` for persistence changes.

## Shared synthetic fixtures

Reuse and extend `lib/finance/fixtures/money.ts` for parser cases. For new domains
such as Spending Tracker, share a typed suite between tests and the preview.
The suite supplies shared rules, description and domain. Add typed inputs and
expected results or exact validation errors with stable IDs and readable titles.
For dated cases include referenceDate and timeZone. Derive expectations by hand
from the rules. For example, 2 dollars and 50 cents owed gives -250 cents.
The parser rejects extra decimals. Its upper bound is (2^53 − 1) cents.
Run node --experimental-strip-types --test lib/finance/money.test.mjs.

## Development previews

Run `npm run dev` and open `/finance` → **Dev · Money scenarios**. Select a case to
compare actual and expected values. Close and reopen to reset. The preview only
passes synthetic strings to the pure parser. Keep future Spending Tracker previews
behind the same development guard. Import a typed suite into its tests and preview,
render the feature view with in-memory state scoped to the modal and discard it
on close. Keep store, network, export and authenticated mutation handlers outside
the preview. Check production bundles for unique preview labels after npm run build.
Check narrow and wide layouts, touch and keyboard interactions, calculation results
and reset behavior. Never seed a preview from real records or write cases to user data.

Open **Dev · Spending scenarios** on the development Finance page. Select
**Single expense**, add $10.01, edit it to $20 and record a $21 refund. Net spending
should move from $12.50 to $22.51, $32.50 and $11.50. Delete the $20 expense
to see -$8.50. Reset restores $12.50 and the initial filters. Switching cases
or exiting discards changes. Check both phone and desktop widths. Run
`node --experimental-strip-types --test lib/finance/spending.test.mjs`.

## Optional local model experiments

Invoke `finance-qa` only when explicitly requested. Availability, latency and verdicts
never block completion. Independently reproduce findings before changing code.

### Benchmark findings

With thinking disabled and a 4,096-token context, each model reviewed the current
parser and a copy using 10 cents per dollar three times each. All 12 responses
parsed as JSON. Five contradicted their own verdicts and one hit the token limit.
Only three reports per model cleared the server checks. Calls took 5.7–65.2 seconds
for the finance profile and 6.9–17.0 seconds for stock. An earlier stock run with
thinking enabled took over seven minutes and raised three false alarms.

Valid JSON and complete fixture IDs establish response structure. Even a report
with a normal stop can be factually wrong. The profile repeatedly counted three
decimal places in `.92` and failed to reliably identify the injected defect.
Check predicted values and errors against the rules and executable tests.

### Manual invocation

From the repository root run `ollama create tudo-finance:9b -f tools/finance-qa/Modelfile`
with `qwen3.5:9b` installed. Pass `model: "tudo-finance:9b"` explicitly to
`evaluate_finance_scenario` for the parser and serialized moneySuite. The
4096-token context is intended for small inputs. Use the default for larger reviews.
Reject empty or truncated responses and independently check boundary claims.

Generate the `test_scenarios` string with

    node --experimental-strip-types --input-type=module -e "import {moneySuite} from './lib/finance/fixtures/money.ts'; console.log(JSON.stringify(moneySuite))"

For focused reviews filter the suite's scenarios by affected rule, retaining normal
and boundary cases and the suite metadata. In Codex explicitly request
`finance-qa/evaluate_finance_scenario` with `code_or_schema` containing sanitized
source including relevant helpers and contracts, `test_scenarios` containing the
JSON text above and optionally `model` (default `qwen3.5:9b`). Use synthetic data
only. Exclude identifiers, real records, credentials, environment values and exports.

Parse the returned string. Check the boolean `passed`, string arrays `bugs_found`,
`edge_cases_tested` and `recommended_fixes`, and each submitted scenario ID.
Inspect `generation.done_reason`, `duration_ns` and `output_tokens` when available.
Record truncated or contradictory output as an unsuccessful experiment.

### Production Spending walkthrough

Use a demo emulator user with no household data. At 375px and desktop width,
open Finance ? Spending. Check loading, empty history and keyboard focus.
Add a category, change the icon and color, move it up and save. Add a $10.01
expense there with a merchant and optional account. Reload, edit to $20, then
post a $21 refund. Verify a negative $1 net. Search by merchant, filter by
category and apply dates covering only the refund. The net should be -$21.
Archive the category. Verify history is readable and new assignments are blocked.
Delete the refund, restore the category and check $20 after reload. Use Enter
and tap separately. Check that extra fractional digits block submission.
Open two tabs, change a row in one and save a stale edit in the other to verify
conflict handling. Use offline mode and Retry to check recovery. Export a
snapshot for the same period and check the spending totals and private fields.
Run the scenario walkthrough separately and confirm the export stays identical
apart from generated metadata.
