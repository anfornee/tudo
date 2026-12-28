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
A state revision accompanies each mutation. Payment accounts are references only.
Spending has no effect on account reconciliation, buckets or funding plans.

Deploy the app and Firestore rules together. The date filter uses the automatic
single-field date index. No migration or seeding command is necessary.
See [snapshot v2](finance-snapshot.md) for export coverage.
