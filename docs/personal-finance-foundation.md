# Personal Finance Foundation

## Financial snapshot and structured export implementation progress

Finance Phase 4 was implemented on December 17, 2026. It corresponds to Phase 5
in the original staged foundation plan.

Implemented in this release:

- a provider-independent `FinancialSnapshot` domain service with a versioned
  `1.0.0` JSON contract and runtime validation
- exact integer USD minor units, stable relationship IDs, explicit nullability,
  calendar dates, UTC instants, actual/projected separation, and structured
  coverage metadata
- consolidated account, bucket, obligation funding, income, receipt, and paycheck
  plan context using the existing calculation engines
- read-only in-memory projection of missing scheduled occurrences, with stored
  overrides, cancellations, payments, and receipts taking precedence
- finance-revision consistency checks with up to three retries when a concurrent
  mutation is detected
- bounded range and result controls, explicit truncation metadata, freshness and
  reconciliation warnings, and unsupported-capability limitations
- an authenticated, private, non-cacheable `/api/finance/snapshot` preview and JSON
  download with no saved cloud export and no external transmission
- a responsive **Export snapshot** interface in `/finance` with range selection,
  inclusion review, warning review, and explicit download action
- unit and emulator coverage for shared-bucket funding, expected/received income,
  proposals versus actual allocations, precision, schema validation, stale and
  incomplete data, bounds, revision retry, owner scoping, and side-effect prevention
- a representative synthetic JSON fixture for future clients and integration tests

The full contract, field semantics, consistency model, security boundary,
deployment notes, limitations, and manual verification steps are documented in
`docs/finance-snapshot.md`.

Intentional boundaries and deviations:

- Snapshot generation does not call the existing occurrence read models because
  those models materialize records. The export instead projects missing occurrences
  in memory so a read cannot mutate finance state.
- The revision-before/after approach provides an internally consistent current
  view when all finance writes honor the revision invariant. It is not a historical
  point-in-time database and cannot detect out-of-band administrative writes that
  bypass the invariant.
- Comprehensive transactions, spending analytics, budgets, detailed debt terms,
  cash-flow forecasting, MCP, and AI integrations remain unavailable and are
  explicit limitations rather than zero-valued output.
- No new Firestore path, security rule, compound index, dependency, environment
  variable, or secret is required for the snapshot export itself.

## Income and paycheck planning implementation progress

Finance Phase 3 was implemented on December 17, 2026. It corresponds to Phase 4
in the original staged foundation plan.

Implemented in this release:

- recurring weekly, biweekly, semimonthly, monthly, and one-time income schedules
  with exact USD minor units, destination accounts, lifecycle dates, notes, and
  active state
- deterministic, idempotent expected-income occurrences with stable IDs, manual
  payday/amount/account overrides, cancellation/restoration, and historical
  preservation when schedules change
- explicit received-income facts with actual amount/date/account, immutable
  correction chains, duplicate prevention, and a documented `record_only` balance
  effect
- draft, planned, confirmed, and cancelled paycheck plans based on either expected
  or received income, with bounded typed allocation lines and historical plan data
- proposed savings-bucket allocations and releases, other-account transfer intent,
  everyday spending, external commitments, and retained checking buffers, each
  labeled by whether confirmation creates a virtual allocation or merely records an
  external action
- before/after obligation funding previews using the existing shared-bucket
  waterfall, expected-paychecks-remaining counts, deterministic due-before/after
  next-paycheck indicators, and an optional deterministic fund-upcoming helper
- atomic, idempotent plan confirmation with account, bucket, and obligation
  occurrence version snapshots; stale plans stop without applying partial changes
- responsive `/finance/income` and `/finance/paychecks` workspaces plus Finance
  navigation links and historical plan actions
- owner-readable/server-write-only rules and emulator coverage for all new income,
  receipt, plan, and event collections

Financial semantics and intentional boundaries:

- Recording received income records an external fact only. It does not mutate the
  destination account because that balance may already include the deposit after a
  manual reconciliation. The UI states this before recording. The user reconciles
  the physical account separately when needed.
- Expected income and hypothetical plans never affect physical balances, virtual
  bucket balances, or current obligation funding. Expected-income plans cannot be
  confirmed.
- Confirmation applies only virtual bucket allocation and release lines. Physical
  transfers, everyday spending, and external commitments remain acknowledged plan
  facts; Tudo does not claim that a bank transfer or payment occurred. General
  transaction entry remains deferred.
- A release line is tracked separately from paycheck money. New-money use is the
  positive proposed use minus released existing bucket funds, so released savings
  cannot be misreported as paycheck funding.
- Plan confirmation requires a received-income fact and sufficient reconciled,
  unallocated cash. Because received-income recording is `record_only`, a user may
  need to reconcile the deposit account before confirmation.
- Paycheck bucket changes remain limited to the deposit account. A cross-account
  target is stored as external transfer intent and must be completed/reconciled
  outside the plan before destination-account bucket allocation.
- Receipt corrections preserve the prior receipt as `corrected` and create a new
  active record. Confirmed plans remain immutable; later corrections use existing
  manual bucket allocation/release commands until a dedicated plan-correction
  workflow is justified.
- Current collection reads are bounded by the existing single-user finance scope
  and use automatic single-field indexes; no new compound index is required.

Deployment requires the application and updated `firestore.rules`. The existing
`firestore.indexes.json` remains valid. No dependency, environment variable, or
secret was added. Deploy rules before exposing the new pages, then manually verify
schedule generation, an adjusted payday, receipt recording, a hypothetical plan,
and a received-income confirmation against a non-production account.

## Recurring obligations implementation progress

The recurring-obligations release was implemented on December 17, 2026. This is
called Finance Phase 2 in the product implementation sequence; it corresponds to
Phase 3 in the original staged plan because the first implementation release
combined the original account and bucket phases.

Implemented in this release:

- monthly day-of-month and one-time obligation templates with exact USD minor
  units, amount certainty, category, optional account and funding-bucket links,
  priority, start/end dates, notes, active state, and legacy Bill provenance
- deterministic, idempotent occurrence materialization with month-end clamping,
  stable IDs, bounded generation, occurrence amount overrides, and preserved paid
  history when templates change or become inactive
- calculated upcoming/due/overdue display states and stored expected, paid,
  skipped, and cancelled states
- a shared-bucket funding waterfall ordered by explicit priority, due date, and
  stable occurrence ID so one allocation dollar is never counted twice
- manually asserted external payment facts, immutable correction/status events,
  optimistic versions, idempotency keys, and concurrent-payment protection
- a responsive `/finance/obligations` workspace with 30-day through one-year
  ranges, category and completion filters, grouped occurrences, funding progress,
  underfunding text warnings, payment actions, template editing, and migration UI
- Finance-home obligation totals for expected, funded, remaining, overdue, and
  near-term occurrences without mixing projections into account balances
- reversible legacy Bills migration preview and copy behavior; legacy documents,
  `/bills`, dashboard cards, and reminders remain unchanged during verification
- owner-readable/server-write-only rules for obligations, occurrences, and payment
  events, with emulator ownership, migration, history, and concurrency coverage

Intentional boundaries and decisions:

- Recurrence is limited to the approved monthly and one-time MVP patterns. Weekly,
  biweekly, semimonthly, yearly, holiday, and custom rules remain deferred.
- The browser's validated IANA timezone is persisted to finance state when an
  obligation mutation occurs. Calendar dates remain `YYYY-MM-DD`; timezone is used
  to establish the user's current finance date rather than converting due dates to
  midnight instants.
- Recording paid creates an explicit external payment fact and does not mutate a
  physical account or bucket. Until transaction entry exists, the user reconciles
  the physical account and releases or reallocates bucket funds separately. This
  avoids fabricating or double-counting a transaction.
- Occurrences are materialized in bounded chunks as upcoming views are read. Paid,
  skipped, and manually cancelled occurrences are never rewritten by template
  edits. Schedule-generated cancellations retain their reason and can be restored
  by a later template reactivation.
- Migration copies valid legacy Bills using `legacyBillId`, never deletes or
  freezes legacy records, never creates historical paid facts, and can be retried
  safely. Dashboard/reminder cutover is deliberately deferred until migrated data
  is manually verified.
- Current queries use Firestore's automatic single-field indexes, so this release
  adds no speculative compound index. Existing reconciliation and allocation
  history indexes remain required.

Deployment requires the application and updated `firestore.rules`; the existing
`firestore.indexes.json` remains valid. No dependency, environment variable, or
secret was added.

## Phase 1 implementation progress

Phase 1 was implemented on December 17, 2026. The application now has a protected
`/finance` workspace for manual account balances, reconciliation history, virtual
buckets, allocation history, and a consolidated overview. All persisted money is
stored as integer USD minor units, all records remain beneath the authenticated
user, and all mutations run through authenticated server routes and Firestore
transactions.

Implemented in this phase:

- physical asset and credit-card account creation, editing, reconciliation,
  history, archiving, and restoration
- account-scoped virtual buckets with purpose and availability metadata, optional
  targets, allocation/release/move actions, immutable history, and archiving
- physical, allocated, unallocated, and liability totals with stale-data and
  over-allocation warnings
- idempotent allocation commands, optimistic version checks, transactionally
  enforced allocation invariants, and emulator-backed concurrency tests
- UID-scoped Firestore read rules with server-only finance writes, plus the query
  indexes required by the two history views
- a Finance navigation entry that retains the existing stable `bills` feature ID
  while routing to `/finance`; the existing Bills feature remains available at
  `/bills` and is linked from the Finance workspace

Intentional Phase 1 boundaries and deviations:

- The immutable reconciliation and allocation ledgers provide the audit history
  required by the implemented workflows. A broader cross-domain
  `financeAuditEvents` collection remains deferred until more finance commands
  exist.
- Finance currency is fixed to USD and the finance timezone remains unset because
  this phase has no scheduled finance events. Existing bill reminder behavior is
  unchanged.
- Obligations/bill migration, income, paycheck planning, transactions, budgets,
  AI/MCP access, snapshots, and exports remain later phases.

Deployment requires the normal application deployment plus the updated
`firestore.rules` and `firestore.indexes.json`. No new dependency, environment
variable, or secret is required. History queries may be unavailable until the new
compound indexes finish building.

## Status and scope

This document plans the financial foundation that should precede the external AI
integration described in `docs/ai-assistant-integration.md`. It is based on the
current repository as of December 17, 2026.

The remainder of this document records the original discovery and staged plan.
Phase 1 now changes application behavior and introduces the Firestore structures
described above; later-phase sections remain planning guidance.

The recommended MVP is manual-first. It provides useful account, allocation,
obligation, paycheck-planning, and snapshot behavior without requiring a bank
connection. Automatic synchronization, AI access, advanced analytics, and complex
forecasting remain later work.

## Product outcomes

The finance domain should answer these questions deterministically:

- What are the latest reported balances of my physical accounts?
- How much of each asset account has been allocated to a purpose?
- How much remains unallocated in each account?
- Which upcoming obligations are fully funded, partially funded, or unfunded?
- Which income is expected, and which income has actually been received?
- What does a proposed paycheck allocation do before I confirm it?
- What allocation changes were actually confirmed?
- Which data is stale, incomplete, or internally inconsistent?

It should not collapse these questions into one ambiguous balance. Account money,
bucket allocations, obligation funding, plans, and projections are related but
different facts.

## 1. Existing financial functionality and architecture

### Implemented today

The implemented finance surface is the Bills module. Bill records live at
`users/{uid}/bills/{billId}` and contain:

- `name`
- a positive JavaScript/Firestore `number` amount
- monthly `dueDay` from 1 through 31
- a fixed category
- autopay, subscription, notification, and active flags
- created and updated timestamps

The current utilities support:

- month-end normalization for due days that do not exist in a month
- next-occurrence calculation
- active-bill ordering
- active monthly and category totals
- due-day and autopay reminder scheduling

The Bills page supports CRUD, active monthly totals, category totals, reminders,
and an upcoming-bill card reused by the dashboard. Bill persistence currently uses
the Firebase Web SDK directly. Firestore rules restrict each bill path to the
authenticated UID.

### What is not implemented

The current source does not contain canonical models or persistence for:

- financial accounts or balance history
- savings buckets or allocation history
- payment occurrences or payment status
- income schedules or received paychecks
- paycheck plans
- transactions, transfers, refunds, or spending history
- budgets
- financial goals
- debt balances or payoff status
- a consolidated financial snapshot

The broader concepts in `docs/finance.md` are product direction rather than current
behavior. The AI integration discovery correctly treats all of these areas as data
gaps.

### Reusable architecture

The finance foundation should retain current project conventions:

- canonical domain types under `lib/finance/`
- deterministic calculations outside React components
- UID-scoped Firestore paths
- Firebase Auth and the existing server session
- Firebase emulators for local and ownership testing
- small feature-specific persistence/services rather than a generic repository
  framework
- dashboard components that consume finance-domain results rather than recreate
  calculations

Multi-document financial mutations require stronger invariants than the current
single-document bill form. New balance, allocation, payment, and plan-confirmation
writes should go through authenticated server commands and Firestore transactions.
The client should not be allowed to independently update denormalized balances,
event records, and audit state.

## 2. Proposed financial domain model

### Common conventions

All persisted finance entities should include a schema `version`, `createdAt`, and
`updatedAt` where applicable. Records that have history should become inactive or
archived rather than being deleted by default.

Money should be persisted as an integer number of minor units and an ISO currency
code:

```ts
interface MoneyFields {
  amountMinor: number; // safe integer, cents for USD
  currency: "USD";    // single-currency MVP
}
```

The MVP should support one configured currency, initially USD. Keeping `currency`
on records prevents an implicit assumption from becoming permanent. Cross-currency
totals and exchange rates are out of scope.

Calendar dates should use `YYYY-MM-DD`; instants should use Firestore timestamps in
storage and UTC RFC 3339 strings at API/export boundaries. Finance preferences
should establish one canonical IANA timezone.

### Finance state

`FinanceState` is a small singleton used for configuration and consistency:

- schema version
- currency
- IANA timezone
- monotonically increasing finance revision
- last mutation timestamp

Every successful finance mutation increments the revision in the same Firestore
transaction as its domain changes. Snapshot generation can read the revision before
and after assembling data and retry if it changed, avoiding a silently mixed view
without building a separate snapshot database.

### Financial account

`FinanceAccount` represents a physical or provider-recognized balance, never a
savings purpose.

Recommended fields:

- name
- type: `checking`, `savings`, `cash`, `wallet`, or `credit_card`
- currency
- current balance in minor units
- balance as-of instant
- balance source: `manual_reconciliation` or `transaction_ledger`
- whether the account participates in liquid-availability totals
- active/archived state
- optimistic concurrency version

For asset accounts, a positive balance means money owned. For credit cards, a
positive balance means money owed. The UI and snapshot must keep assets and
liabilities separate rather than summing their raw balances.

The stored current balance is the latest authoritative reported balance. It is
updated by posted transactions once transaction entry is enabled, and can always
be reset by manual reconciliation. A reconciliation does not become income or an
expense.

### Account reconciliation

`AccountReconciliation` is immutable and records:

- account ID
- previous and new balance
- difference
- effective instant
- optional user note
- actor/source
- creation timestamp

Reconciliation updates the account balance and writes its history event in one
Firestore transaction. If the new balance is lower than the account's bucket
allocations, the allocations remain unchanged and the account is flagged as
overallocated. Silently reducing buckets would destroy intent and auditability.

### Savings bucket

`FinanceBucket` is a virtual allocation inside exactly one asset account in the
MVP. It does not own additional cash and is never included in total assets.

Recommended fields:

- account ID
- name
- purpose: `obligation`, `goal`, `spending`, `reserve`, or `other`
- availability class: `committed` or `discretionary`
- cached allocated amount in minor units
- optional target amount
- optional target date
- optional display order
- active/completed state
- optimistic concurrency version

The account relationship is required for the MVP because it makes the invariant
and reconciliation behavior understandable. A bucket spanning multiple accounts
would require allocation lots and should be deferred until there is a demonstrated
need.

### Bucket allocation event

`BucketAllocationEvent` is an immutable change to a bucket's virtual balance:

- bucket and account IDs
- signed minor-unit delta
- reason: manual allocation, paycheck plan, reallocation, obligation payment,
  correction, or migration
- optional source plan, obligation occurrence, or related event ID
- effective and created timestamps
- idempotency key for confirm/retry operations

The sum of events is the source of truth for allocation history. The bucket's
current allocated amount is a transactionally maintained cache. Moving allocation
between buckets creates one negative and one positive event in a single Firestore
transaction and does not change the physical account balance.

### Recurring obligation

`FinanceObligation` is a template for an expected outflow:

- name and category ID
- expected amount and currency
- amount certainty: `fixed` or `estimate`
- recurrence rule
- start date and optional end date
- due-date rule
- optional funding bucket ID
- autopay and subscription flags
- notification setting
- active/completed state
- optimistic concurrency version

The initial recurrence implementation should support monthly day-of-month and
one-time obligations. The existing month-end behavior remains authoritative for
migrated bills. Additional weekly, biweekly, semimonthly, yearly, and custom rules
should be added only with focused date tests.

### Obligation occurrence

`ObligationOccurrence` represents one payment deadline and enables history:

- deterministic occurrence ID derived from obligation ID and due date
- obligation ID
- due date
- expected amount snapshot and currency
- funding bucket ID snapshot
- status: `expected`, `paid`, `skipped`, or `cancelled`
- optional actual payment transaction ID and paid timestamp
- optional user funding priority
- generation/template version metadata

Overdue is derived from due date and status rather than stored. Occurrences should
be materialized for a bounded rolling horizon and generated idempotently. Editing a
template affects future occurrences; it must not rewrite paid historical facts.

Funded amount is initially calculated, not stored. For each bucket, the snapshot
service assigns its current allocation to linked, unpaid occurrences in due-date
and priority order. This prevents the same bucket dollar from funding multiple
deadlines. An explicit reservation model can be added later if users need to
override the deterministic ordering frequently.

### Income schedule and occurrence

`IncomeSchedule` describes expected income:

- name
- expected amount and currency
- recurrence rule: weekly, biweekly, semimonthly, monthly, or manual
- expected deposit account ID
- start/end dates
- pay-date adjustment policy
- active state

`IncomeOccurrence` records one expectation:

- schedule ID, if recurring
- scheduled date and current expected date
- expected amount
- status: `expected`, `received`, `missed`, or `cancelled`
- adjustment reason and optional manual note
- actual income transaction ID when received

The MVP should use explicit occurrence overrides for holidays and irregular pay.
It should not claim to understand a holiday calendar that has not been configured.
Expected income never changes an account balance. Only a posted income transaction
does.

### Finance transaction

`FinanceTransaction` represents an actual financial event. Recommended fields:

- kind: `income`, `expense`, `internal_transfer`, `refund`, or `debt_payment`
- positive economic amount and currency
- status: `pending`, `posted`, or `voided`
- occurred date and optional posted instant
- description and optional note
- category ID where applicable
- bounded account postings array
- duplicated `accountIds` array for indexed account-history queries
- optional related obligation, income occurrence, debt, or original transaction ID
- source: manual, import, or future provider
- optimistic concurrency version

Each posting contains an account ID and signed change to that account's displayed
balance. Examples:

- checking expense: checking `-5000`
- checking income: checking `+200000`
- checking-to-savings transfer: checking `-10000`, savings `+10000`
- credit-card purchase: credit card amount owed `+5000`
- credit-card payment: checking `-10000`, credit card amount owed `-10000`
- checking refund: checking `+2500`

The transaction kind, not the sign alone, controls spending aggregation. Internal
transfers are excluded from income and expenses. Refunds reverse actual spending
for the linked category and reporting period according to one documented policy.
Debt principal payments and interest should be reported separately when debt detail
is introduced.

A bucket allocation is not a financial transaction because it does not move money
or change a physical account. It is a `BucketAllocationEvent`.

### Paycheck plan

`PaycheckPlan` records intent separately from completed allocation:

- received income transaction ID
- deposit account ID
- paycheck amount and currency
- status: `draft`, `planned`, `confirmed`, or `cancelled`
- bounded allocation lines containing bucket ID, amount, and optional linked
  obligation occurrence
- derived unallocated remainder
- source account and bucket versions used when the plan was prepared
- planned, confirmed, and cancelled timestamps
- optimistic concurrency version and confirmation idempotency key

Draft and planned records do not change account balances, buckets, obligation
funding, or transactions. Confirmation revalidates the current account, bucket,
and plan versions, then writes bucket allocation events, cached bucket balances,
the plan transition, audit metadata, and finance revision in one transaction.

For the first release, paycheck allocations should target buckets in the paycheck's
deposit account. Cross-account movement must first be recorded as an actual internal
transfer; the destination funds can then be allocated. A plan must never imply that
Tudo initiated a real bank transfer.

### Budget, goal, and debt extensions

These concepts should fit the foundation but need not block the MVP:

- A savings goal can initially be a goal-purpose bucket with target amount and date.
  Introduce a separate goal entity only when one goal must span buckets/accounts or
  needs richer milestones.
- A budget is a planned spending limit for a period/category. It is not a bucket and
  does not reserve cash. A later `FinanceBudget` can store period key, category,
  planned amount, and rollover policy.
- A debt is linked to a liability account and can add APR, required payment, due
  rule, original balance, and payoff state. Its required payment should link to an
  obligation. Paid-off debt is terminal and excluded from active projections.

## 3. Recommended Firestore structure

Use domain-prefixed user subcollections so finance records remain clearly owned and
do not collide with future generic account or transaction concepts.

```text
users/{uid}/financeState/current
users/{uid}/financeAccounts/{accountId}
users/{uid}/financeAccountReconciliations/{reconciliationId}
users/{uid}/financeBuckets/{bucketId}
users/{uid}/financeAllocationEvents/{eventId}
users/{uid}/financeObligations/{obligationId}
users/{uid}/financeObligationOccurrences/{occurrenceId}
users/{uid}/financeIncomeSchedules/{scheduleId}
users/{uid}/financeIncomeOccurrences/{occurrenceId}
users/{uid}/financeTransactions/{transactionId}
users/{uid}/financePaycheckPlans/{planId}
users/{uid}/financeAuditEvents/{eventId}
```

Deferred collections:

```text
users/{uid}/financeBudgets/{budgetId}
users/{uid}/financeDebts/{debtId}
```

Root user subcollections make common cross-entity queries straightforward and match
existing Tudo ownership patterns. Do not store all records in a single polymorphic
collection or nest unbounded histories inside account/bucket documents.

Likely composite indexes include:

- accounts by active state and display order
- buckets by account and active state/display order
- allocation events by bucket and effective time
- obligations by active state and next generation boundary
- obligation occurrences by status and due date
- income occurrences by status and expected date
- transactions by account ID and occurred date
- transactions by kind/category and occurred date
- paycheck plans by status and creation time

Indexes should be added from actual query definitions, not speculatively. Every
collection requires explicit owner-read rules and restricted writes when it is
introduced. Server-maintained audit/event records should be immutable to browser
clients.

## 4. Relationships and invariants

```text
Physical account balance
  └─ contains virtual buckets
       └─ may fund obligation occurrences or goals

Posted transaction
  └─ changes one or more physical account balances

Bucket allocation event
  └─ changes allocation only, never physical balance

Paycheck plan
  └─ references a received income transaction
       └─ on confirmation creates bucket allocation events

Obligation template
  └─ generates dated occurrences
       ├─ funding is calculated from a linked bucket
       └─ payment links to an actual transaction
```

Required invariants:

1. A bucket belongs to exactly one asset account in the MVP.
2. Bucket allocation never increases total account assets.
3. A bucket's cached amount equals the sum of its allocation events.
4. A normal allocation command cannot make a bucket negative.
5. Normal allocation commands cannot make total allocations exceed the current
   account balance. Reconciliation may expose an overallocated state but must flag
   it rather than silently rewriting intent.
6. Draft or planned paycheck lines do not affect balances or allocations.
7. A paycheck plan can be confirmed at most once.
8. A received income occurrence links to one actual income transaction.
9. A paid obligation occurrence links to an actual posted transaction or an
   explicitly recorded external payment fact; it is never inferred from autopay.
10. One allocation dollar can fund only one obligation occurrence at a time in the
    deterministic funding calculation.
11. Expected income and expected expenses never alter actual account balances.
12. Internal transfers alter account balances but not income, expense, or net worth.
13. A reconciliation difference is neither income nor spending.
14. Archived records remain addressable from historical events and plans.

All commands that affect more than one invariant must execute in a Firestore
transaction and must increment `financeState.revision` atomically.

## 5. Financial calculation rules

### Exact money

- Persist safe integer minor units; reject fractional, non-finite, and unsafe
  values.
- Parse user-entered decimal strings directly into minor units. Do not round a
  binary floating-point intermediate silently.
- Sum only records with the same currency.
- Format for display only at the UI boundary.
- Use checked arithmetic and explicit maximums for inputs and aggregate results.

### Account and allocation totals

For each liquid asset account:

```text
reported balance = account.currentBalanceMinor
allocated = sum(active bucket currentAllocatedMinor)
unallocated = reported balance - allocated
```

Do not clamp a negative unallocated value to zero; return it with an
`overallocated` warning. Account balances are total assets. Buckets partition part
of those assets and are not added again.

Credit card balances are liabilities and never available spending money. The
snapshot should report at least:

- liquid asset balances by account
- total liquid assets
- committed bucket allocations
- discretionary bucket allocations
- unallocated funds by account and total
- liabilities separately

The phrase "available to spend" needs a product definition. Until one is chosen,
the service should expose `unallocated` and `discretionaryAllocated` separately
instead of returning one misleading number.

### Obligation funding

For each active bucket linked to unpaid occurrences:

1. Start with the bucket's allocated amount.
2. Sort occurrences by explicit priority, due date, and stable ID.
3. Subtract any actual payment already linked to the occurrence.
4. Assign the lesser of remaining bucket funds and remaining amount due.
5. Decrement the bucket funds before evaluating the next occurrence.
6. Classify the occurrence as funded, partially funded, or unfunded.

When a payment is confirmed from the bucket's account, the same command should
record the expense/debt transaction, mark the occurrence paid, and reduce the
bucket allocation by the applied amount. Decreasing both physical balance and
virtual allocation preserves unallocated cash rather than charging the payment
twice.

### Income and paycheck plans

- Expected income is a projection and is excluded from account balances.
- Received income is a posted transaction and changes the deposit account.
- Planned paycheck allocation total must not exceed the selected received paycheck
  amount unless an explicit policy later allows other available cash.
- Planned remainder equals paycheck amount minus plan lines.
- Confirmation changes bucket allocation, not account balance; the actual income
  transaction already changed the account balance.
- If source versions changed after the plan was prepared, confirmation must stop and
  show the user the refreshed balances instead of applying a stale plan blindly.

### Spending and budgets

- Actual spending includes posted `expense` transactions.
- Internal transfers, allocation events, reconciliations, and expected obligations
  are excluded.
- Refunds reduce actual spending exactly once and retain a link to the original
  transaction/category where possible.
- Debt payment cash flow is reported separately from ordinary category spending;
  future debt modeling should split principal and interest when known.
- Budgeted versus actual compares period/category budget records with actual posted
  expense totals. A bucket balance is not a spending budget unless the user
  explicitly creates both concepts.
- Weekly/monthly summaries use the configured finance timezone and calendar periods.

### Freshness and incomplete data

Every snapshot should include:

- calculation instant and finance timezone
- finance revision used
- account balance as-of times
- latest mutation time per included domain
- missing links, stale balances, invalid records, and overallocated accounts
- actual, planned, expected, and projected labels on relevant sections

Unknown values remain `null` with a reason. Zero means a known zero.

## 6. Paycheck planning workflow

### User flow

1. **Record or select the paycheck.** Select an existing received income
   transaction or record one with amount, date, and deposit account. Recording it
   changes the account balance because the income has actually been received.
2. **Review the starting position.** Show the deposit account's reported and
   unallocated balances, all bucket balances, freshness, and reconciliation
   warnings.
3. **Review upcoming obligations.** Show due date, expected amount, current funding,
   shortfall, payment status, and associated bucket for a configurable horizon.
4. **Generate a proposal.** A deterministic helper may suggest allocations by due
   date and funding priority. The proposal is explanation-only and remains editable.
5. **Adjust allocations.** Add, remove, or edit bucket lines with immediate totals.
6. **Show remaining paycheck.** Display allocated total and unallocated remainder
   continuously. Never label the remainder as total account availability.
7. **Preview impact.** Recompute which obligations become funded, partially funded,
   or remain short without mutating stored bucket balances.
8. **Save the plan.** Persist status `planned` plus the source versions. This still
   has no financial effect.
9. **Confirm completed allocations.** After the user has made any required real
   transfers and confirms the record is accurate, revalidate current versions and
   atomically apply allocation events. Confirmation is idempotent.
10. **Review history.** Show the original paycheck, planned lines, actual confirmed
    events, timestamps, and any later corrections.

### Deterministic proposal rule for the MVP

An optional "Fund upcoming" action can:

1. order unpaid occurrences by priority and due date within the selected horizon;
2. propose only each occurrence's current shortfall;
3. stop when the paycheck remainder reaches zero;
4. put any remaining amount in a user-selected default bucket or leave it
   unallocated;
5. explain skipped obligations that lack a bucket or have incomplete data.

This is a proposal algorithm, not forecasting or AI. It must produce the same
result for the same snapshot and settings.

### Plan state transitions

```text
draft -> planned -> confirmed
  |         |
  └─────────┴──> cancelled
```

Confirmed plans are immutable. Corrections create compensating allocation events
and an audit record; they do not rewrite confirmed history.

## 7. Proposed UI pages and components

The finance experience should be a cohesive module rather than separate demo pages.
Suggested routes are conceptual and should follow the repository's final route
conventions.

### `/finance`

Finance home and snapshot:

- liquid, allocated, unallocated, and liability summary
- freshness and reconciliation warnings
- upcoming obligation funding status
- expected next income
- recent confirmed paycheck plan
- quick actions for reconcile, allocate, plan paycheck, and export snapshot

### `/finance/accounts`

- account list grouped by assets and liabilities
- current balance and as-of time
- add/edit/archive account
- manual reconciliation dialog
- balance/reconciliation history

### `/finance/buckets`

- buckets grouped by physical account
- allocation, target, purpose, and progress
- unallocated amount remaining in the parent account
- allocate, release, or move allocation actions
- overallocated warning and history

### `/finance/obligations`

- evolved Bills experience
- upcoming occurrences with funded/short/paid status
- recurring template editor
- occurrence/payment history
- link to funding bucket
- filters for active, completed, category, and date

### `/finance/income`

- recurring income schedules
- expected occurrences
- manual date/amount overrides
- record received income
- irregular income and bonuses

### `/finance/paychecks`

- start a paycheck plan
- current draft/planned plan
- confirmed/cancelled plan history
- plan detail showing proposal versus confirmed allocation events

The planner should use touch-friendly allocation rows, numeric inputs with exact
decimal parsing, sticky totals on narrow screens, clear actual/planned labels, and
no fixed desktop-only grids. A one-screen mobile flow is preferable to a wizard,
but sections may collapse to keep the iPhone layout manageable.

### Later pages

- `/finance/transactions` for history, filters, and entry/import
- `/finance/budgets` for category period targets and actual comparisons
- `/finance/goals` if goal-purpose buckets become insufficient
- `/finance/debts` for balances, terms, and payoff progress

Shared components should include `MoneyInput`, `MoneyDisplay`, `DataFreshness`,
`AccountBalanceCard`, `BucketProgress`, `FundingStatus`, `ObligationOccurrenceRow`,
`PaycheckAllocationEditor`, `PlanTotals`, `ReconciliationDialog`, and
`FinanceWarnings`. Business calculations must remain in `lib/finance`, not these
components.

The current `/bills` route and dashboard card should remain functional during
migration. After cutover they can use the obligation service or redirect to the
finance obligations view without duplicating finance logic.

## 8. Financial snapshot and export architecture

### Service boundary

Create a provider-independent domain service such as:

```ts
buildFinancialSnapshot(userId, {
  asOfDate,
  timeZone,
  obligationHorizonDays,
  recentTransactionDays,
}) => FinancialSnapshot
```

The service should depend on typed finance repositories and pure calculators. It
must not depend on React, an MCP SDK, or a particular export format.

Suggested internal flow:

```text
Read starting finance revision
  -> load accounts, buckets, upcoming occurrences, income, plans, and summaries
  -> validate relationships and calculate deterministic totals
  -> read ending finance revision
  -> retry once if revision changed
  -> return versioned snapshot plus warnings/freshness
```

### Snapshot sections

- metadata: schema version, calculated time, as-of date, timezone, currency,
  finance revision
- accounts: balances, types, balance as-of times
- allocations: bucket balances, targets, committed/discretionary classification
- availability: per-account and aggregate allocated/unallocated values
- obligations: upcoming amount, funded amount, shortfall, status, due dates
- income: expected and received items clearly separated
- paycheck plans: current planned/confirmed summary
- recent transactions and actual spending summaries when implemented
- goals and debts when implemented
- data quality: missing links, stale balances, overallocations, unsupported sections

The snapshot should expose components rather than one unexplained "safe to spend"
number. A later product policy can add that derived field once its treatment of
discretionary buckets, credit cards, pending transactions, and near-term shortfalls
is explicit.

### JSON export

The UI export action should serialize the same `FinancialSnapshot` object returned
by the service. It should not assemble a second shape in a component. The export
must include a schema version and use integer minor units plus currency, ISO dates,
and UTC timestamps.

Generate the file on demand and download it to the user. Do not persist duplicate
snapshot documents by default. A saved-snapshot feature can be introduced later if
historical point-in-time reports become useful.

The future MCP integration and any embedded assistant should call this same service
with bounded options and apply their own authentication/transport adapters. They
must not maintain a second finance calculation implementation.

## 9. Migration strategy for existing bills

Create `financeObligations` rather than expanding the legacy `bills` documents in
place. A new collection permits exact minor units, recurrence objects, versions,
bucket links, and occurrences without leaving mixed legacy shapes behind.

Use an idempotent, reversible migration:

1. Add and test the new domain types, service, rules, and hidden UI against emulator
   data.
2. Run a dry-run validator over each user's legacy bills.
3. Require every amount to convert exactly to safe integer cents. Report invalid
   values for manual correction instead of rounding silently.
4. Copy each bill to a new obligation, preferably preserving a stable mapping and
   recording `legacyBillId`.
5. Map `dueDay` to a monthly day-of-month rule with the existing month-end policy.
6. Preserve name, category, autopay, subscription, notification, active state, and
   original timestamps when they deserialize cleanly; fall back to server
   timestamps for malformed legacy timestamp values.
7. Generate future occurrences from the cutover date. Do not fabricate historical
   payment or funding status; legacy history is unknown.
8. Verify counts, totals, due dates, and dashboard/reminder results before cutover.
9. Switch Bills UI, dashboard, and reminders to the obligation service together.
10. Freeze legacy bill writes and retain the source documents for a documented
    rollback period.
11. Remove or archive legacy data only after explicit verification and a recoverable
    backup.

Avoid long-term dual writes. They create divergent sources of truth and make
reminders especially unsafe. A temporary compatibility adapter may read legacy
bills before a user's migration is complete, but each user should have one active
write model at a time.

## 10. Security and privacy

- Keep every finance path below the authenticated UID.
- Derive UID from the verified session; do not accept it in mutation payloads.
- Route multi-document mutations through server commands with strict runtime
  validation, authorization, idempotency, and Firestore transactions.
- Allow owner reads only where the UI genuinely needs direct Firestore reads. Deny
  browser writes to server-maintained balances, event ledgers, occurrences, plan
  confirmation state, revision counters, and audit records.
- Update Firestore rules and emulator ownership tests with every new collection.
- Validate cross-entity ownership even though IDs are under one user's path.
- Require same-origin/CSRF protection for finance mutation endpoints in addition to
  the current session cookie.
- Bound names, notes, arrays, date horizons, transaction postings, plan lines, and
  query page sizes.
- Treat descriptions, notes, and imported transaction text as untrusted content.
- Log operation type, UID-safe reference, status, duration, and request ID; do not
  log balances, amounts, descriptions, plan contents, or exported snapshots.
- Never place financial values or identifiers in URLs when a body or opaque cursor
  is appropriate.
- Use soft archive and compensating entries for audited facts. Reserve destructive
  deletion for unreferenced drafts or explicit retention workflows.
- Keep JSON exports local to the requesting authenticated response with
  `Cache-Control: no-store`; do not cache them in the service worker.
- No operation in this foundation initiates a bank payment or transfer.

The existing authentication system remains in place. AI/OAuth authorization stays
deferred until this domain is implemented and verified.

## 11. Testing strategy

### Pure calculation tests

- decimal-string to minor-unit parsing and safe-integer bounds
- per-account allocated/unallocated calculations
- overallocated and stale-balance warnings
- month-end, leap-year, timezone, recurrence, and date-range behavior
- obligation funding waterfall with competing occurrences
- expected versus received income separation
- paycheck proposal totals, remainder, and preview funding
- expense, transfer, refund, debt-payment, reconciliation, and allocation
  classification without double-counting
- budget-versus-actual rules when budgets are introduced
- snapshot missing-data and freshness reporting

Use table-driven and property-style invariant tests where useful. For example,
allocating between buckets must never change physical assets, and an internal
transfer must never change total assets or spending.

### Persistence and concurrency tests

- account reconciliation atomically writes history and current balance
- bucket event sum matches cached amount
- allocation cannot overdraw a bucket or normally overallocate an account
- concurrent plan confirmation succeeds once
- confirmation detects stale source versions
- retry with the same idempotency key does not duplicate events
- payment confirmation updates transaction, occurrence, bucket, and revision
  together
- archived entities remain readable from historical references
- snapshot revision retry detects a concurrent mutation

### Security-rule and API tests

- one user cannot read or mutate another user's finance data
- clients cannot write server-maintained event/audit/revision records
- mutation routes reject missing sessions, bad origins/CSRF, malformed IDs, unsafe
  amounts, oversized arrays, and unknown fields
- exported snapshots are user-scoped and returned with no-store caching
- logs and errors contain no financial payloads

### Migration tests

- every current bill field maps correctly
- due-day 29 through 31 preserves month-end behavior
- valid decimal amounts convert exactly; invalid precision blocks migration
- inactive bills remain inactive
- migration is idempotent and does not duplicate occurrences
- pre- and post-migration active totals and next due dates match
- no historical payment status is fabricated
- rollback can restore the legacy read path before legacy writes are removed

### UI tests

- iPhone-width forms, sticky totals, keyboard behavior, text scaling, and overflow
- actual/planned/expected labels remain visible and unambiguous
- planner preview does not mutate displayed stored balances
- stale-plan and overallocated warnings provide a recoverable action
- accessibility for money inputs, status announcements, dialogs, and focus order

The existing Node test runner and Firebase emulator suite are sufficient initially;
no new test framework should be introduced without a concrete gap.

## 12. Incremental implementation phases

### Phase 0: decisions and contracts

- Resolve the open decisions at the end of this document.
- Define TypeScript domain types, money/date primitives, command inputs, and snapshot
  schema without persistence or UI.
- Specify invariants and write calculation tests first.

### Phase 1: accounts and reconciliation

- Add finance state/preferences, manual asset/credit-card accounts, exact balance
  entry, archive behavior, and immutable reconciliation history.
- Add authenticated transactional commands, rules, ownership tests, and an account
  UI.
- Produce the account/freshness portion of the snapshot.

### Phase 2: buckets and allocation ledger

- Add account-bound buckets, targets, commitment class, allocation events, move and
  correction commands, invariant enforcement, and bucket UI.
- Extend the snapshot with allocated/unallocated totals and warnings.

### Phase 3: obligations and bill migration

- Add obligation templates, rolling occurrences, deterministic funding, payment
  status, and bucket links.
- Migrate legacy bills through dry-run, validation, cutover, and rollback stages.
- Move the dashboard card and reminders to the new service without losing existing
  behavior.

### Phase 4: income and paycheck planning

- Add income schedules/occurrences and actual received-income recording.
- Add draft, planned, confirmed, and cancelled paycheck plans.
- Add deterministic funding proposals, interactive preview, stale-version checks,
  idempotent confirmation, and history.

### Phase 5: MVP snapshot export and hardening

- Complete the consolidated snapshot, JSON export, freshness/quality warnings,
  responsive Finance home, security review, concurrency tests, and migration
  verification.
- This completes the requested MVP: manual balances, buckets, upcoming obligations,
  paycheck planning, and snapshot export.

### Phase 6: transactions and budgets

- Add general manual transactions, transfers, refunds, account history, categories,
  basic monthly budgets, and actual-versus-budget reporting.
- Add weekly/monthly summaries only after classification tests are complete.

### Phase 7: goals and debt

- Evaluate whether goal-purpose buckets are sufficient; add separate goals only if
  needed.
- Add debt terms, balances, obligation links, payoff progress, and terminal paid-off
  behavior.

### Deferred phases

- file/provider transaction import and deduplication
- automatic bank synchronization
- advanced trends and rolling averages
- complex cash-flow forecasting
- external MCP or embedded AI integration

## 13. Acceptance criteria

### Foundation and money

- All stored money uses validated safe integer minor units and explicit currency.
- Calendar dates and instants have distinct, timezone-explicit representations.
- Every finance mutation is UID-scoped, validated, atomic where needed, audited,
  and revisioned.
- No new finance write depends on unrestricted client-side multi-document updates.

### Accounts and buckets

- A user can create, edit, archive, and manually reconcile supported accounts.
- Reconciliation preserves immutable previous/new balance history.
- A user can allocate, release, and move funds among buckets in an account.
- Account totals never include bucket balances as additional assets.
- Each account shows reported, allocated, and unallocated amounts plus freshness.
- Overallocated accounts are detected and never silently repaired.

### Obligations

- Existing active bills migrate without changing amount or next due date.
- Monthly month-end behavior remains correct.
- Upcoming occurrences show expected amount, due date, payment status, funded amount,
  and shortfall without reusing the same bucket dollar.
- Autopay is never treated as paid.
- Historical status that did not exist before migration remains unknown.

### Income and paycheck planning

- Expected income does not change balances until recorded as received.
- Irregular income and manual pay-date adjustments are supported.
- A user can create, adjust, save, cancel, confirm, and review paycheck plans.
- Draft/planned allocations have no effect on actual or allocated balances.
- Preview and confirmed results use the same calculation rules.
- Confirmation is version-checked, atomic, idempotent, and cannot run twice.
- Tudo records completed allocation facts but never claims to initiate bank transfers.

### Snapshot and export

- One domain service produces UI and JSON-export snapshot data.
- The snapshot reports physical balances, virtual allocations, unallocated funds,
  obligation funding, expected/received income, plan status, freshness, and data
  quality separately.
- Unknown and unsupported sections are explicit rather than zero-filled.
- JSON output is versioned, deterministic for the same revision/options, uses minor
  units, and is not cached or stored by default.
- The service has no dependency on an AI provider or MCP SDK.

### Security and quality

- Cross-user access and server-maintained client writes fail in emulator tests.
- Financial payloads do not appear in routine logs or public errors.
- Critical calculation, concurrency, migration, and mobile-layout tests pass.
- Existing Bills behavior remains usable until its verified migration cutover.

## 14. Open architectural decisions

1. Is USD the only currency the foundation needs, and what IANA timezone should be
   authoritative for finance dates?
2. Should a credit-card balance be entered as a positive amount owed, as recommended,
   or mirror each provider's signed display?
3. Must every bucket belong to one physical account, or is there an immediate use
   case for a bucket spanning accounts?
4. Which bucket purposes count as committed versus discretionary? Should
   discretionary allocations be included in a future "available to spend" number?
5. When reconciliation makes an account overallocated, should new allocations be
   blocked until fixed while releases remain allowed?
6. Can multiple obligations share a bucket? If so, is earliest due date the correct
   default funding priority?
7. How far ahead should obligation and income occurrences be materialized and shown
   in paycheck planning?
8. Are variable bills represented by a user-updated estimate, occurrence-specific
   amounts, or both?
9. Must a paid obligation always link to a transaction, or should Tudo support a
   manually asserted external payment before transaction entry is implemented?
10. Should paycheck allocations be limited to the received paycheck amount, or may
    a plan intentionally allocate other currently unallocated cash?
11. Is recording a real cross-account transfer inside a paycheck session important
    for the MVP, or is the recommended separate transfer-first flow sufficient?
12. Which pay-date adjustments are needed initially: manual overrides only, weekend
    rules, or a specific holiday calendar?
13. Should transactions update stored account balances immediately, with manual
    reconciliation correcting drift, as recommended?
14. Should user-defined categories be available initially, or can a revised shared
    category registry cover the first release?
15. How long should reconciliation, allocation, plan, transaction, and audit history
    be retained? Should any of it be user-deletable?
16. Is a saved point-in-time snapshot history useful, or is on-demand JSON export
    sufficient?
17. Should `/bills` remain as a permanent focused view inside Finance or eventually
    redirect to `/finance/obligations`?

The first implementation decision should be the money, timezone, account-sign, and
bucket-account conventions. Those choices affect every later invariant. The first
product decision should be the exact definition of committed, discretionary, and
truly available funds; the snapshot should avoid pretending that distinction is
settled before it is.
