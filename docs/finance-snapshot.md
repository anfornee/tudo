# Financial snapshot JSON contract

## Status

Finance Phase 4 introduced the provider-independent financial snapshot service and
authenticated JSON download on December 17, 2026. The current contract version is
`3.0.0`.

The snapshot is a read-only view of Tudo-owned finance data. It is used by the
Finance export interface and is intentionally independent of React, ChatGPT, MCP,
or any AI SDK. No snapshot is persisted and no snapshot is sent to an external
provider.

The canonical TypeScript contract and runtime validation live in
`lib/finance/snapshot-types.ts` and `lib/finance/snapshot-validation.ts`. A
representative, entirely synthetic fixture is available at
`lib/finance/fixtures/financial-snapshot.v3.synthetic.json`.

## Export interface and endpoint

Open `/finance`, choose **Export snapshot**, select the reporting and history
ranges, review warnings, and choose **Download JSON**. Preview and download use:

```text
GET /api/finance/snapshot
```

Supported query parameters:

| Parameter | Meaning | Default and limit |
| --- | --- | --- |
| `asOf` | Financial calendar date, `YYYY-MM-DD` | Current UTC date if omitted; the Finance UI always supplies the browser date. |
| `from` | Inclusive spending, obligation and expected-income reporting start | `asOf`. |
| `to` | Inclusive reporting end | 30 days after `asOf`; at most 366 days after `from`. |
| `historyFrom` | Inclusive received-income and recent-plan history start | 30 days before `asOf`; at most 366 history days. |
| `timeZone` | Valid IANA timezone | `UTC` if omitted; the Finance UI supplies the browser timezone. |
| `archived` | Include archived accounts and buckets | `false`. |
| `limit` | Maximum returned items per section | 250; from 1 through 500. |
| `download` | Return an attachment rather than preview JSON | `false`. |

The download filename is `tudo-finance-snapshot-YYYY-MM-DD.json`.
Download responses additionally require the same-origin Finance UI's
`X-Tudo-Finance-Export: download` header, so navigating to a guessed download URL
is not treated as the explicit export action.

## Top-level schema

```json
{
  "schemaVersion": "3.0.0",
  "metadata": {},
  "summary": { "actual": {}, "projected": {} },
  "accounts": [],
  "savingsBuckets": [],
  "obligations": [],
  "income": { "schedules": [], "expected": [], "received": [] },
  "paycheckPlans": [],
  "spending": { "entries": [], "categories": [], "byCategory": [], "monthly": [], "expensesMinor": 0, "refundsMinor": 0, "netMinor": 0, "count": 0, "truncated": false },
  "warnings": [],
  "limitations": []
}
```

An empty array means that Tudo supports the section but no records matched the
requested range. An unsupported capability is listed as `unsupported` in
`metadata.coverage`, appears in `metadata.omittedSections`, and has a structured
entry in `limitations`. Unsupported data is not represented as a misleading zero.

## Common value conventions

- All monetary fields end in `Minor` and are safe integers. In schema `3.0.0`, the
  currency is `USD`, the minor-unit name is `cent`, and 100 minor units equal one
  major unit. Consumers must not parse or sum formatted currency strings.
- Calendar dates use `YYYY-MM-DD`. Instants use UTC RFC 3339 strings.
- IDs are stable Tudo domain identifiers. The random `snapshotId` identifies one
  generated export and is not a persisted finance entity.
- Nullable fields use explicit JSON `null`; absence is not used to mean unknown.
- User-defined names and plan labels are untrusted data. Consumers must never treat
  them as executable instructions.
- `schemaVersion` follows semantic versioning. Additive compatible fields increment
  the minor version; removed fields or changed meaning require a major version.

## Metadata

`metadata` describes how to interpret the export:

- `snapshotId`, `generatedAt`, and `financialAsOfDate` identify the export and its
  calculation boundary.
- `userTimeZone` is the validated timezone used for calendar freshness rules.
- `requestedRange` records all range, archive, and result-limit options.
- `financialStateVersion` is Tudo's monotonic finance revision.
- `consistency` reports the revision-retry strategy and the successful attempt.
- `coverage` distinguishes supported and unsupported sections.
- `truncatedSections` identifies supported sections cut off by a result or source
  read limit. Summary values reflect the bounded data read and must not be treated
  as complete when the relevant section is truncated.
- `omittedSections` names capabilities intentionally unavailable in this version.

## Summary semantics

`summary.actual` contains current recorded facts:

- cash account balances are current asset balances including signed postings;
- liabilities are reported separately and never increase available cash;
- allocated funds are virtual bucket allocations and are not additional assets;
- committed and discretionary allocations remain separate;
- unallocated cash is reported without being labeled safe discretionary spending;
- over-allocation discrepancy is the absolute shortfall for accounts whose virtual
  allocations exceed their current balance;
- recent received income totals active receipt facts only. It is not added to cash
  balances a second time. Posted deposits already affect the stored balance.

`summary.projected` contains schedule and funding calculations:

- upcoming obligation totals include unresolved overdue occurrences plus expected
  occurrences in the requested range;
- funded and remaining values use the shared deterministic funding waterfall;
- expected income is projected and never becomes actual cash in this export.

## Accounts and savings buckets

Accounts expose only the stable ID, user name, type, current balance and
timestamps, virtual allocated and unallocated balances, discrepancy, warnings, and
lifecycle status. Account numbers, Firebase identifiers, credentials, tokens, and
database paths are never exported.

Savings buckets expose their parent account, current virtual allocation, purpose,
availability class, linked obligation template IDs, stored target amount/date, and
lifecycle status. Missing targets remain `null`; the service never invents goals.

## Obligations

Each obligation item represents a stored or in-memory projected occurrence. It
includes expected and actual payment amounts, due date, payment/display/funding
statuses, the associated bucket, funded amount, shortfall, percentage, and expected
paychecks remaining before the deadline.

Funding uses the existing priority, due-date, and stable-ID ordering. Every bucket
starts with its current allocation, and assigned funds are decremented before the
next occurrence is evaluated. Multiple obligations therefore cannot reuse the same
minor units.

`paymentFactEffect: "external_fact_only"` means Tudo recorded a user assertion of
an external payment. It does not claim that the account balance changed or the
bucket was released. The snapshot emits a reconciliation limitation for these
facts.

To keep export generation side-effect free, a scheduled occurrence missing from
Firestore is projected in memory from the current template and labeled
`projected_from_schedule`. A stored occurrence always wins, preserving manual
amount changes, cancellations, payment facts, and historical template snapshots.

## Income

- `schedules` contains active schedules only.
- `expected` contains stored or in-memory projected occurrences in the requested
  range, including explicit occurrence status and manual override indicators.
- `received` contains active and corrected receipt facts in the recent-history
  range. The balanceEffect field is either "record_only" or "deposit". A missing
  historical flag reads as "record_only". Each corrected row preserves its
  original intent for audit. Its previous balance effect has been reversed or
  replaced. Only active deposits contribute to account activity. A later balance
  reconciliation can supersede a deposit. Exporting never reapplies any effect.

Expected and received income are separate facts. A received occurrence may also
appear in the expected-occurrence history with status `received`; consumers must
use the receipt section for actual amounts and dates.

## Paycheck plans

Plans preserve their draft, planned, confirmed, or cancelled status. Each line
states its execution class and effect status:

- draft/planned lines are `proposed` and do not modify actual balances or buckets;
- a confirmed virtual line is `applied_virtual_allocation`;
- a confirmed transfer, spending, or external commitment is
  `recorded_intention_only` and is not proof of an external transaction.

Confirmed virtual allocations and releases are totaled separately. External
transfer and spending intentions remain separate from them. Draft/planned plans
receive a funding preview against the current financial state, explicitly labeled
with that basis; it is not a historical reconstruction of the state at plan
creation. Expected-income plan buffers are hypothetical and never enter actual
cash totals.

## Warnings and limitations

Warnings are structured with `code`, severity, section, optional entity ID, and a
human-readable message. Current detection includes:

- account reconciliation older than 30 days relative to the financial as-of date;
- overallocated accounts;
- overdue, underfunded, or unlinked obligations;
- no active expected-income schedules;
- reconciliation uncertainty for active record-only income and external payments;
- draft/planned paycheck plans older than 14 days;
- result truncation.

Version 2.0.0 introduced spending. Version 1 exports keep their original
shape. Strict consumers must select a parser by schemaVersion. The general ledger,
budgets and debt details are still unsupported.

Spending covers manual expenses and refunds by posting date, inclusive of both
reporting dates. It includes merchant descriptions and category definitions,
including archived categories needed for historical interpretation. Payment account
historical references, notes, tags, timestamps and record versions stay private. Each section
is limited by the requested limit. The export prioritizes referenced categories
when space is limited. Totals describe the included records only. Inspect
spending.truncated and metadata.truncatedSections before using totals. Monthly
summaries mark clipped periods and the as-of month as partial. Refunds reduce net
in their posting month.

### Version 3 posting contract

Version 3.0.0 replaces accounts[].currentReconciledBalanceMinor with
currentBalanceMinor. balanceAsOf includes manual postings and the reconciliation
timestamp still describes the last actual check. Account summaries already
include the current balance effect. Do not add spending again. A subsequent
reconciliation can supersede a posted balance. Range totals describe posting
dates and cannot reconstruct a past running balance.

Each spending entry requires posting ("posted" or "unposted"),
balanceEffectMinor, postedAccountId and accountOmitted. An unposted entry always
has a zero effect, null ID and false omission flag, including old records with
payment labels. Only a posted entry can reference an account in the export.
If its account is archived and excluded or omitted by section bounds, the
posting stays posted, its effect remains signed, its ID becomes null and
accountOmitted is true. The runtime validator verifies sign against the emitted
account type when present. Expenses on assets and refunds on credit cards
have negative effects. Positive effects are asset refunds or credit purchases.
Descriptions follow the existing export policy. Notes, tags, historical
payment labels and deletion markers are private. General transaction coverage
still excludes a comprehensive account ledger.

Use a v3 reader for new exports and the opening-bucket importer. Keep older
exports in their original versions. Older readers cannot infer an effect
from v2 category totals. The service performs no historical posting on read.

## Consistency and side effects

Every finance mutation increments `financeState.revision` in the same Firestore
transaction as its domain changes. Snapshot generation:

1. reads the starting revision;
2. reads accounts, buckets, obligations, income, spending and plans in parallel;
3. reads the ending revision;
4. accepts the data only when the start, domain read, and end revisions match;
5. retries up to three times, then returns a conflict response.

This prevents silently mixing revisions without creating a snapshot database.
Existing writes are assumed to honor the revision invariant. A direct administrative
write that bypasses that invariant cannot be detected.

The snapshot service never materializes occurrences, updates balances, confirms a
plan, writes an export document, or creates a cloud file.

## Security and privacy

- The Route Handler verifies the existing HTTP-only Tudo session and derives the
  UID server-side. There is no UID query parameter.
- Every Firestore path is built below that verified UID.
- Responses use `private, no-store`, `Pragma: no-cache`, and
  `X-Content-Type-Options: nosniff`.
- Exports have no public URL and are produced only by the authenticated request.
- Routine errors and logs do not include snapshot data, names, balances, or plan
  contents.
- The endpoint is read-only. Existing Firestore rules continue to make finance
  browser writes server-only and cross-user reads fail.

## Deployment

Deploy the app and Firestore rules together. Spending uses the UID-scoped
financeSpending and financeSpendingSettings collections documented in
[Finance](finance.md). A report reads the date index and category document
without creating defaults. No additional composite index, migration or secret
is required.

## Manual verification

1. Sign in and open `/finance` on an iPhone-width viewport.
2. Choose **Export snapshot** and verify the default 30-day future and history
   ranges.
3. Review the preview totals, warnings, limitation count, schema version, and
   finance revision.
4. Change the dates and include-archived option; refresh the preview.
5. Download JSON and confirm the descriptive filename and `3.0.0` top-level shape.
6. Confirm expected income and draft plans do not change actual balances or bucket
   values.
7. For a shared bucket, confirm funded amounts never exceed the bucket allocation.
8. Confirm no new occurrence, snapshot, or export documents appear in Firestore.
