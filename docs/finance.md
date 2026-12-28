# Finance and Bills Module

## Purpose

The finance module provides personal financial visibility inside TUDO.

It is not intended to be full accounting software.

The primary goal is to quickly understand:

* Monthly obligations
* Upcoming bills
* Income
* Cash flow
* Debt
* Savings
* Financial progress

## Core Concepts

Potential financial entities include:

* Income
* Recurring bills
* Subscriptions
* Loans
* Debt balances
* Savings goals
* Accounts
* One-time expenses

Keep these concepts distinct when their behavior differs.

## Bills

The existing monthly Bills experience is contained within the Finance page at
`/finance#bills`; bill details use `/finance/bills/{billId}`. `/bills` remains a
compatibility redirect rather than a separate top-level product destination.

At `/finance#accounts`, each account card shows its balance or amount owed.
Asset cards also show the active bucket count and unallocated cash or shortfall.
Select a card to open `/finance/accounts/[accountId]` for reconciliation, history,
account settings, and bucket management. Links use the stable account ID so
renaming an account preserves its URL. Archived accounts are accessible from
the Archived accounts section. **All accounts** returns to the overview.

A recurring bill may contain fields such as:

* Name
* Amount
* Due day
* Category
* Frequency
* Auto-pay status
* Active status

Possible categories include:

* Housing
* Utilities
* Transportation
* Insurance
* Debt
* Entertainment
* Health
* Subscriptions
* Other

Categories should remain flexible.

## Dashboard Integration

The main dashboard may surface finance information such as:

* Bills due soon
* Total upcoming bills
* Monthly recurring expenses
* Remaining monthly obligations
* Savings progress
* Debt progress

Detailed calculations should remain inside the finance domain.

The dashboard should consume already-computed values where practical.

## Financial Calculations

Financial calculations should be deterministic and separated from rendering.

Examples include:

* Monthly recurring expense totals
* Disposable income
* Loan payoff projections
* Interest calculations
* Remaining balances
* Savings projections
* Cash-flow forecasts

Prefer pure utility functions where possible.

For example:

```text
calculateMonthlyExpenses(bills)
calculateLoanPayoff(...)
calculateDisposableIncome(...)
```

Avoid embedding complex formulas directly into React components.

## Debt Tracking

Loans may eventually track:

* Original balance
* Current balance
* APR
* Minimum payment
* Payment amount
* Remaining term
* Payoff date
* Interest paid
* Interest remaining

Potential tools include:

* Extra-payment scenarios
* Refinancing comparisons
* Payoff projections
* Debt prioritization

Calculated estimates should be clearly distinguished from known account values.

## Income

Income may include:

* Regular pay
* Bonus income
* Other recurring income
* One-time income

Where pay schedules vary, normalize carefully rather than assuming four checks per month.

Examples include:

* Weekly
* Biweekly
* Semimonthly
* Monthly

Annualized and monthly averages should be calculated explicitly.

## Cash Flow

A useful cash-flow view may include:

```text
Income
- Fixed obligations
- Variable expected expenses
- Debt payments
- Savings
= Remaining cash flow
```

Avoid implying that a theoretical monthly average is identical to actual account cash at any moment.

## Dates

Bill scheduling should correctly handle:

* Month length
* Due dates
* Upcoming month transitions
* Recurring dates
* Paid / unpaid state

Avoid brittle calculations based solely on string comparisons.

## Data Integrity

Financial values should not be fabricated.

Distinguish between:

* User-entered values
* Imported values
* Calculated values
* Estimated values

Calculations should preserve appropriate precision.

Round values primarily for display rather than unnecessarily during intermediate calculations.

## Security and Privacy

Financial information is sensitive.

Avoid:

* Logging unnecessary financial values
* Exposing data in URLs
* Persisting secrets in client-side source
* Hardcoding credentials
* Sending financial information to unrelated services

Use environment variables for secrets and API credentials.

## UX Philosophy

The finance module should reduce anxiety, not create more bookkeeping.

Prefer:

* Clear totals
* Upcoming obligations
* Useful comparisons
* Simple editing
* Easy-to-understand projections

Avoid requiring excessive categorization or manual maintenance for minor benefits.

## Future Features

Possible additions include:

* Account integrations
* Transaction imports
* Spending categories
* Net worth tracking
* Savings goals
* Debt payoff simulations
* Monthly history
* Charts
* Budget targets
* Credit tracking
* Financial alerts

These should be introduced only as they become useful.

## Spending

Open **Finance** > **Spending** (`/finance/spending`). The initial range runs from the
first day of the local month through today. Apply dates to load other periods.
The dashboard loads at most 5,000 records and asks for a narrower range on
overflow. Search and category filters affect both history and analysis.

Record a positive USD expense or refund on its posting date. Refunds reduce net
in the period of receipt. Category percentages use gross expenses. Averages
divide category net by all complete calendar months in the filtered range,
including months with zero activity, rounded to cents with halves away from zero.
The current month, future months and clipped months are partial. Month changes
compare adjacent complete months. Activity weeks start Monday.

The server writes `users/{uid}/financeSpending/{id}` and
`users/{uid}/financeSpendingSettings/categories`. An absent catalog resolves
to 16 stable defaults. The first successful entry or catalog change stores the
catalog. Keep default IDs stable across releases. Archiving preserves the ID
and its historical entries. The authenticated Finance endpoint validates
same-origin writes and checks versions and references within a transaction.
A state revision accompanies each mutation. See the posting rules below.

### Optional posting to an account

Use Finance > Spending, or open Finance > Accounts > an account > Account activity.
Both show the same records. The account view preselects the account and starts
at the first day of the same month last year. Apply dates to change that range.
It shows up to 50 recent reconciliations, including opening balances, alongside
expenses and refunds. Includes up to 50 active income deposits in the selected range. Category and search filters show spending only.
Balance checks remain in Reconciliations. Income deposits are separate from spending and bucket
moves are virtual. Paycheck intentions and external payments do not form a
complete ledger. There is no inferred running balance.

Use **No account** to record only. On assets a posted expense reduces the
balance and a refund increases it. A credit card carries positive debt, so its
directions reverse. Enter amounts in positive USD cents via the decimal input.
Posting takes effect on save, including for earlier or future dates. The date
controls analytics and history. Balances may go negative and bucket allocations
can exceed the available balance. Inspect the existing allocation warning.
Posting never changes bucket amounts, planning lines or bill payment status.

The existing financeSpending document is the only editable record. An old
accountId is a historical label. Explicitly choosing an active account sets
postedAccountId and applies the signed effectMinor. Leave a reference unchanged
if the balance already reflects that purchase. Saving metadata cannot backfill
a legacy posting. No migration, seeding or replay is required.

A transaction checks the entry version, reads both accounts under the session
UID and applies the new effect minus the saved effect to current balances.
A change updates account version and balanceAsOf without resetting lastReconciledAt.
Reconciliation remains authoritative. A subsequent reversal applies its delta
to that latest value. The Finance revision advances once per successful write.
Archived accounts retain history. Restore before changing their balance.
Move or unlink postings before switching an account between asset and liability.

New forms reuse their generated entry ID on retry. A delete leaves only deletedAt
under users/{uid}/financeSpendingDeletions/{id} so late creates cannot reuse a
deleted ID. Deploy firestore.rules and firestore.indexes.json before releasing
the app. Wait for the financeSpending composite index on accountId ascending and
date descending to finish building. No historical write is needed.
See [snapshot v3](finance-snapshot.md) for export coverage.

### Confirming income

In Finance > Income, choose Record received on an expected payday. Enter the
actual amount, date and destination. Use **Deposit into account** to add it to
an active USD asset in Finance now. **Record only** is the default for new
receipts and all historical receipts. Choose it when the balance already
includes the money. This records household finances without initiating a bank
transfer. Expected paydays and paycheck plan confirmations never post income.

Received income > Correct preserves the active receipt's choice. Changing the
amount applies only the difference. Changing accounts reverses the old credit
and applies the new credit. Switching to Record only reverses a previous
posting. A later balance reconciliation or expense is preserved. Restore an
archived destination before reversing a posting. Bucket allocations do not move.
Review active deposits in Account activity. The existing financeIncomeReceipts
documents are the source, with no duplicate spending or income documents beyond
the normal receipt correction chain. Deploy the financeIncomeReceipts composite
index from firestore.indexes.json before using the new account history query.
