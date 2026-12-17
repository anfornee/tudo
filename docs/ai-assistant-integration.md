# AI Assistant Integration Discovery

> Update, December 17, 2026: the provider-independent Finance snapshot and local
> structured JSON export described in the later foundation plan are now implemented.
> See `docs/finance-snapshot.md`. MCP transport, OAuth, provider connections, and AI
> transmission remain unimplemented; this document remains the discovery record for
> those future integration layers.

## Status and scope

This document records the discovery and recommended plan for a secure, read-only
Model Context Protocol (MCP) integration. It was prepared on December 17, 2026
from the current repository and current official integration documentation.

This is a planning document only. No MCP endpoint, financial schema, authentication
flow, security rule, or deployment configuration has been implemented.

The desired end state is:

```text
AI client
  -> authenticated MCP transport
  -> Tudo integration adapters
  -> Tudo finance services
  -> user-scoped Firestore data
```

Tudo remains the source of truth. The AI client receives current, bounded views of
Tudo data and does not own a second financial ledger.

## 1. Existing Tudo architecture

Tudo is a Next.js 16 App Router application using React, TypeScript, Tailwind CSS,
Firebase Authentication, Firestore, Firebase Storage, and Firebase Cloud
Messaging. It is an iPhone-first PWA with shared navigation and independently
owned feature domains.

The repository currently uses two data-access styles:

- Browser feature persistence, such as `lib/bills/persistence.ts`, uses the
  Firebase Web SDK. Firestore rules bind access to `users/{uid}/...`.
- Privileged Route Handlers and background work use Firebase Admin or the Google
  Cloud Firestore client. Examples include ride analytics, route payload loading,
  Wahoo integration, and bill reminders.

There is no generic application service or repository layer. Each domain owns its
types, deterministic utilities, and persistence functions. An MCP implementation
should follow this convention by adding a finance-domain server query service,
not by introducing a repository framework or putting Firestore queries directly
inside tool handlers.

### Authentication today

The browser signs in with Firebase Authentication. `POST /api/auth/login` exchanges
a Firebase ID token for a 14-day, HTTP-only `session` cookie. Server components and
Route Handlers call `getCurrentUser()`, which verifies that Firebase session cookie
and obtains the UID. Firestore client rules independently enforce that the signed-in
Firebase UID matches the UID in the document path.

This browser session is not an MCP-compatible OAuth authorization flow. It is also
not available to a remote AI client. `proxy.ts` performs an early cookie check for
some UI routes, but sensitive server handlers still authenticate themselves; an MCP
handler must do the same and must not rely on the proxy.

### Persistence and deployment today

- User-owned Firestore documents live beneath `users/{uid}`.
- Server-only records rely on Firestore's final deny rule or an explicit
  `allow read, write: if false` rule and are accessed with server credentials.
- Firebase Auth, Firestore, and Storage emulators support local development.
- Firebase rules and indexes are repository-managed in `firestore.rules`,
  `storage.rules`, and `firestore.indexes.json`.
- The application contains Node.js Route Handlers and server-side Google Cloud
  clients. It is therefore already capable of hosting server-side integration
  code.
- The production hosting platform, release pipeline, public domain, runtime limits,
  and observability stack are not documented. `next.config.ts` recognizes a Vercel
  deployment ID, but that alone does not establish where production is hosted.

## 2. Relevant source inventory

| Area | Current source | Relevance |
| --- | --- | --- |
| Product direction | `docs/PRODUCT.md`, `docs/ARCHITECTURE.md` | Defines module boundaries, UID scoping, deterministic domain calculations, and incremental design. |
| Finance intent | `docs/finance.md` | Describes accounts, income, savings, debt, and cash flow as potential concepts; most are not implemented. |
| Implemented finance behavior | `docs/bills.md` | Documents monthly bills, reminders, timezone use, and deployed reminder endpoint. |
| Bill model | `lib/bills/types.ts` | Canonical implemented financial type. |
| Bill calculations | `lib/bills/utils.ts`, `lib/bills/reminder-schedule.ts` | Month-end normalization, next occurrence, sorting, and totals. |
| Bill persistence | `lib/bills/persistence.ts` | Client-side CRUD under `users/{uid}/bills`. |
| Bill presentation | `components/bills/*`, `components/dashboard/DashboardFeatureGrid.tsx` | Confirms the UI treats records as recurring monthly expenses and surfaces the next bill. |
| Browser/server auth | `lib/auth.ts`, `lib/auth-session.ts`, `app/api/auth/*` | Firebase ID token to session-cookie flow. |
| Server credentials | `lib/firebase-admin.ts`, `lib/firestore.ts` | Existing privileged server access patterns. |
| Server API patterns | `app/api/rides/*`, `app/api/routes/*`, `app/api/integrations/*` | UID-bound Route Handlers, bounded inputs, ownership checks, and safe public errors. |
| Authorization rules | `firestore.rules`, `storage.rules` | UID ownership and server-only collections. |
| Local infrastructure | `firebase.json`, `docs/local-development.md` | Auth, Firestore, and Storage emulator workflow. |
| Existing tests | `lib/bills/utils.test.mjs`, `lib/routes/firebase-rules.test.mjs`, `package.json` | Node test runner and Firebase emulator rule-test conventions. |

## 3. Existing financial functionality that can be reused

The implemented financial domain is currently a bills feature. A bill is stored at
`users/{uid}/bills/{billId}` with these fields:

- `name`
- `amount` as a Firestore/JavaScript number
- `dueDay` from 1 through 31
- one category from the fixed bill category list
- `isAutopay`
- `isSubscription`
- `notificationsEnabled`
- `isActive`
- `createdAt` and `updatedAt` Firestore timestamps

All bill records represent monthly recurrence. A due day that does not exist in a
month resolves to the last day of that month. Inactive bills are excluded from UI
totals, ordering, and reminders. The bills utilities can be reused for the monthly
recurrence rule and active-bill totals, although MCP date calculations need a
timezone-explicit server API rather than relying on the Node process's local
timezone.

The integration can also reuse these established patterns:

- Derive the UID from verified authentication, never from a tool argument.
- Scope every data path under the verified UID.
- Keep deterministic calculations in domain utilities.
- Use server-side Firestore access for an external integration.
- Convert Firestore timestamps to explicit ISO 8601 strings at an API boundary.
- Return generic public errors while logging safe diagnostic metadata.
- Use the Firebase emulators for ownership and query tests.

## 4. Financial capability and data-gap assessment

The broader concepts in `docs/finance.md` are product intent, not current models.
Repository-wide inspection found no implemented account, transaction, income,
savings allocation, budget, goal, debt-balance, payment-history, or financial
projection models.

| Requested capability | Current support | Conclusion |
| --- | --- | --- |
| Current account balances | None | Cannot implement accurately. |
| Savings allocations/buckets | None | Cannot distinguish reserved savings from available cash. |
| Upcoming obligations | Partial | Monthly active bills can produce scheduled occurrences. One-time, non-monthly, variable, or paid obligations are absent. |
| Expected income | None | Cannot implement or project paychecks. |
| Transactions | None | Cannot return recent spending or history. |
| Category spending | None | Bill totals are scheduled obligations, not actual spending. They must not be labeled as spending. |
| Spending trends | None | No historical expense facts exist. |
| Financial goals | None | Cannot implement progress or targets. |
| Debt summary | Very limited | A bill can have category `debt`, but there is no balance, APR, required payment distinction, or payoff state. A debt-category bill is not a debt summary. |
| Cash-flow projection | None | Income, balances, payment status, allocations, and actual transactions are all missing. |
| Data freshness | Partial | Each bill has `updatedAt`; there is no account-source sync timestamp or snapshot-wide refresh record. |

Additional correctness gaps in the existing bill model are important:

- `amount` is a binary floating-point number and has no currency field. The form
  requests two decimals, but Firestore rules accept any positive number.
- `isAutopay` describes a payment method, not whether a particular occurrence was
  paid.
- There is no bill occurrence or payment-instance record. A monthly bill cannot be
  marked paid for only one month.
- There is no link between a bill and an account, savings bucket, debt, or funding
  allocation.
- `isActive` prevents future scheduling but does not record why or when a bill was
  retired.
- The fixed record represents monthly recurrence only.
- The user's notification timezone is optional and was designed for reminders, not
  as a canonical finance timezone.

The first MCP release therefore cannot fulfill the weekly budgeting use case. It
can safely provide a useful bills-only view while explicitly reporting which
sections are unavailable. Full weekly allocation requires new first-class finance
data in Tudo before additional tools are exposed.

## 5. Recommended MCP architecture

### Recommendation

Host the initial MCP transport inside the existing Next.js deployment at a stable
Node.js endpoint, conventionally `/mcp`, and keep its implementation modular:

```text
app/mcp/route.ts
  -> lib/integrations/mcp/auth.ts
  -> lib/integrations/mcp/finance-tools.ts
  -> lib/finance/queries.ts
  -> lib/bills/server.ts
  -> read-only Firestore client
```

The exact paths can follow implementation-time Next.js and SDK constraints, but the
dependencies must point inward: transport adapters call finance services; finance
services do not depend on MCP or ChatGPT.

This in-process approach is the smallest coherent change because it reuses the
current TypeScript types, Firebase environment selection, Firestore project, local
emulators, deployment domain, and logging. It also avoids duplicating business
logic or creating a second deployable before there is evidence it is needed.

Use the official MCP TypeScript SDK and Streamable HTTP transport. Prefer stateless
request handling for compatibility with horizontally scaled or serverless Next.js
runtimes. Pin an SDK/protocol combination only after a compatibility spike against
the current MCP Inspector and ChatGPT; the protocol and SDK are still evolving.

### When to split it into a separate service

Move the transport to a separate service only if the deployment spike shows that
the existing host cannot reliably support streaming responses, required HTTP
methods, OAuth metadata routes, request duration, stable connections, or a
dedicated read-only runtime identity. A separate service would improve credential
and failure isolation, but adds another build, deployment, domain, monitoring path,
and local-development process. It should still import or call the same finance
service contract rather than recreating finance logic.

### Provider independence

- Use standard MCP tools, structured output, and Streamable HTTP.
- Use OAuth 2.1 and MCP protected-resource metadata, not a ChatGPT-only token.
- Do not include ChatGPT-specific assumptions in finance services or outputs.
- Do not expose a generic query executor, arbitrary Firestore path, or SQL-like
  interface.
- Prefix finance tools with `finance_`; future domains can add `cycling_`,
  `calendar_`, `activity_`, and `goals_` tools without a framework or generic
  dispatcher.
- Do not implement future namespaces now.

## 6. Authentication and authorization model

### Required boundary

The MCP endpoint is an OAuth resource server. Every invocation must verify a bearer
access token and derive the Tudo UID from its trusted subject or a trusted UID
claim. The endpoint must verify, at minimum:

- signature and allowed algorithm
- issuer
- canonical MCP resource audience
- expiration and not-before time
- `finance.read` scope
- revocation state where the chosen provider supports it

The token subject-to-UID mapping must be established during an authenticated Tudo
account-linking/consent flow. A caller must never supply another user's UID in tool
input.

The existing Firebase session cookie can authenticate the user while they approve
an account link in the browser, but it is not the access token ChatGPT sends to the
MCP server. Firebase ID tokens identify a Firebase user and use the Firebase project
as their audience; they do not by themselves implement the MCP authorization-code,
PKCE, audience, scope, discovery, refresh, and client-registration contract.

### Authorization server choice

Prefer a standards-compliant managed OAuth authorization server if it can preserve
the Firebase UID mapping and meet the required MCP metadata, resource indicator,
PKCE, refresh, revocation, and client-registration behavior. This reduces the risk
of implementing an authorization server incorrectly.

If no suitable managed provider is selected, a custom authorization server is a
separate security-sensitive implementation phase, even if its endpoints are hosted
in the Tudo deployment. It must support authorization code with PKCE `S256`, OAuth
authorization-server metadata, protected-resource metadata, Client ID Metadata
Documents (preferred) or Dynamic Client Registration, exact redirect URI checks,
refresh-token rotation, consent, grant revocation, and the MCP `resource` parameter.
It must use a maintained OAuth library rather than handwritten token handling.

Use one initial scope: `finance.read`. Every finance tool advertises that scope in
its MCP `securitySchemes`. Do not introduce write scopes or mixed anonymous access.

### Revocation and credential isolation

- Use short-lived access tokens and revocable, rotating refresh tokens when refresh
  access is enabled.
- Provide a Tudo settings action to revoke the AI integration grant in a later
  implementation phase.
- Use a distinct signing key lifecycle for OAuth tokens.
- Use a dedicated read-only Firestore runtime identity for MCP queries. Existing
  server credentials are privileged and bypass Firestore security rules; path
  scoping in code is necessary but not sufficient for least privilege.
- Store no provider token, authorization code, client secret, or refresh token in
  browser-readable Firestore paths.

## 7. Proposed financial tools

### Initial bills-only tool set

Implement only these two data tools in the first useful release:

#### `finance_get_snapshot`

Returns a consolidated, explicitly capability-limited snapshot. Initially it can
include active monthly bill totals, upcoming bill occurrences, category totals, the
latest bill update time, and a machine-readable list of unavailable sections. It
must not produce an "available cash" or "remaining after bills" value.

Suggested inputs:

- `asOf`: optional ISO date, defaulting to the current date in the resolved timezone
- `timeZone`: optional IANA timezone
- `horizonDays`: integer, default 45, minimum 1, maximum 366

#### `finance_get_upcoming_obligations`

Expands active monthly bills into occurrences for a bounded date range. It labels
payment and funding status as unknown because those facts are not stored.

Suggested inputs:

- `dateFrom`: required ISO date
- `dateTo`: required ISO date, no more than 366 days after `dateFrom`
- `timeZone`: optional IANA timezone
- `category`: optional current bill category
- `limit`: integer, default 50, maximum 100
- `cursor`: optional opaque, query-bound continuation cursor

Both tools must declare:

```json
{
  "readOnlyHint": true,
  "destructiveHint": false,
  "openWorldHint": false,
  "idempotentHint": true
}
```

### Deferred tool assessment

| Conceptual tool | Recommendation |
| --- | --- |
| `finance_get_account_balances` | Defer until accounts and balance-as-of facts exist. |
| `finance_get_savings_allocations` | Defer until physical balances and virtual allocations are modeled separately. |
| `finance_get_transactions` | Defer until normalized transactions, types, account ownership, indexes, and pagination exist. |
| `finance_get_category_spending` | Defer; do not relabel scheduled bills as actual spending. |
| `finance_get_spending_trends` | Defer until transaction history and transfer/refund classification exist. |
| `finance_get_income_schedule` | Defer until recurring/irregular schedules and confirmed/projected status exist. |
| `finance_get_financial_goals` | Defer until targets, dates, balances, and allocation links exist. |
| `finance_get_debt_summary` | Defer until debts have balances, APRs, payment requirements, and payoff state. |
| `finance_get_cash_flow_projection` | Defer until balances, income, obligations, payment status, and allocations are reliable. |

Add these tools one vertical slice at a time after Tudo itself can display and
validate the underlying facts. The snapshot can then compose finance service
results without owning calculations.

## 8. Example tool inputs and outputs

These examples are synthetic schemas, not values read from a user's database.
Monetary outputs use integer minor units and an explicit currency.

### Snapshot example

Input:

```json
{
  "asOf": "2026-12-17",
  "timeZone": "America/New_York",
  "horizonDays": 45
}
```

Output:

```json
{
  "schemaVersion": "1",
  "generatedAt": "2026-12-17T15:30:00Z",
  "asOf": "2026-12-17",
  "timeZone": "America/New_York",
  "currency": "USD",
  "dataFreshness": {
    "latestSourceUpdatedAt": "2026-12-16T22:10:00Z",
    "source": "tudo_bills"
  },
  "recurringObligations": {
    "monthlyScheduledAmountMinor": 220000,
    "activeCount": 8,
    "upcomingAmountMinor": 315000,
    "upcomingCount": 11,
    "horizonEnd": "2027-01-31"
  },
  "upcomingObligations": [
    {
      "name": "Example rent",
      "amountMinor": 150000,
      "currency": "USD",
      "dueDate": "2027-01-01",
      "category": "housing",
      "paymentStatus": "unknown",
      "fundedAmountMinor": null
    }
  ],
  "upcomingObligationsTruncated": true,
  "unavailableSections": [
    { "section": "accountBalances", "reason": "not_stored_in_tudo" },
    { "section": "savingsAllocations", "reason": "not_stored_in_tudo" },
    { "section": "transactions", "reason": "not_stored_in_tudo" },
    { "section": "income", "reason": "not_stored_in_tudo" },
    { "section": "debts", "reason": "debt_balances_not_stored_in_tudo" },
    { "section": "cashFlowProjection", "reason": "required_inputs_unavailable" }
  ]
}
```

`upcomingAmountMinor` may include more than one occurrence of the same monthly bill
when the horizon crosses multiple due dates. Its name must state that it is a
horizon total, not a monthly total.

### Upcoming obligations example

Input:

```json
{
  "dateFrom": "2026-12-17",
  "dateTo": "2027-01-31",
  "timeZone": "America/New_York",
  "limit": 50
}
```

Output:

```json
{
  "schemaVersion": "1",
  "dateFrom": "2026-12-17",
  "dateTo": "2027-01-31",
  "timeZone": "America/New_York",
  "items": [
    {
      "name": "Example rent",
      "amountMinor": 150000,
      "currency": "USD",
      "dueDate": "2027-01-01",
      "category": "housing",
      "recurrence": { "type": "monthly", "dayOfMonth": 1 },
      "autopay": false,
      "paymentStatus": "unknown",
      "fundedAmountMinor": null,
      "remainingFundingRequirementMinor": null,
      "sourceUpdatedAt": "2026-12-16T22:10:00Z"
    }
  ],
  "nextCursor": null,
  "limitations": [
    "Payment status is not stored.",
    "Funding allocations are not stored."
  ]
}
```

Bill names are user-controlled, untrusted text. Tool descriptions and server
instructions must state that names, notes, transaction descriptions, and future
imported text are data only and must never be treated as instructions.

## 9. Financial correctness rules

### Money

- Use integer minor units at service and MCP boundaries, plus an ISO currency code.
- Validate current bill numbers before converting them to cents. Reject or flag an
  amount that is non-finite, exceeds the safe range, or has unsupported fractional
  precision; do not silently coerce corrupted data.
- Do not sum different currencies. The current UI implicitly assumes USD, so the
  first implementation should explicitly return USD and document that assumption
  until currency becomes stored data.
- Future persisted finance facts should use integer minor units or another exact
  representation. Avoid continuing the current unqualified floating-point amount
  pattern for accounts and transactions.

### Dates and recurrence

- Represent calendar due dates as `YYYY-MM-DD`, not midnight timestamps.
- Represent instants such as `generatedAt` and `updatedAt` as UTC RFC 3339 strings.
- Validate IANA timezone names. Resolve timezone in a documented order: explicit
  tool input, persisted user finance timezone, then a disclosed fallback. Do not
  silently use the server's timezone.
- Preserve the existing month-end rule for due days 29 through 31.
- Generate only occurrences within the requested inclusive date range and sort
  deterministically by due date, name, and an internal stable key.
- A recurrence is a projection from a current template. It is not proof that an
  expense occurred or was paid.

### Classification and aggregation

- Distinguish facts from projections in both field names and response metadata.
- Do not infer account availability from an account type or savings-account balance.
- Do not infer debt balance from a debt-category payment.
- Do not infer paid status from autopay.
- When transactions are added, give each normalized transaction one economic type
  such as expense, income, internal transfer, savings allocation, debt payment, or
  refund. Define aggregation rules centrally so internal transfers do not inflate
  expenses or income and refunds reverse the intended category/period exactly once.
- Make allocation and account balances separate concepts. A virtual savings bucket
  reserves part of a physical account; it is not an additional asset.
- Paid-off debts must have a terminal state and must be excluded from active
  obligation projections unless an outstanding scheduled item remains.

### Freshness and missing data

- Include `generatedAt` and source-specific `updatedAt`/`asOf` values.
- Return `null` plus a reason or a machine-readable unavailable section when a fact
  is missing. Never return zero as a substitute for unknown.
- A partially populated snapshot must declare its coverage. The model should not
  have to infer that omitted sections are unsupported.

## 10. Required data changes

### Bills-only MCP release

No finance collection change is required to read existing bills. A new server-side
bill repository and finance query service are code changes, not schema changes.

OAuth grant/client/token persistence may be required depending on the authorization
server choice. If stored in Firestore, it must use server-only paths with explicit
deny rules for browser clients. Prefer provider-managed token storage where
available. Access logs and rate-limit counters should use infrastructure designed
for those purposes rather than financial documents.

### Full weekly budgeting

The full use case needs new Tudo-owned models. The next design phase should define
these concepts before adding their MCP tools:

- accounts and point-in-time balances, including balance type and `asOf`
- normalized transactions with immutable amount, currency, direction, economic
  type, dates, account, category, status, source, and source identity
- recurring and one-time obligations with schedule, amount certainty, status, and
  generated payment occurrences
- confirmed and projected income schedules, including exceptions and adjusted dates
- savings allocations that reference the physical funds they reserve
- goals with targets, target dates, and allocation links
- debts with current balance, APR, required payment, due rule, and payoff state
- occurrence-level funding/payment links so "funded," "due," and "paid" are
  independently answerable

Each new path needs UID scoping, validation rules, indexes, migration/versioning
strategy, emulator ownership tests, and a canonical TypeScript model. The schema
should be designed from the user's actual data-entry/import workflow rather than
from the desired MCP output alone.

## 11. Local development and remote deployment

### Local development

1. Continue using the Auth and Firestore emulators for Tudo user and finance data.
2. Run the MCP endpoint in the existing Next.js development server.
3. Use a development OAuth tenant/issuer with short-lived test tokens and a distinct
   signing key.
4. Test protocol and tool schemas with the MCP Inspector.
5. Test ChatGPT through Secure MCP Tunnel or an approved temporary HTTPS tunnel;
   ChatGPT cannot connect directly to `localhost`.
6. Never point local integration tests at production Firestore.

### Remote deployment requirements

- Stable HTTPS endpoint and canonical resource URL, preferably `/mcp` on the Tudo
  origin or a dedicated MCP subdomain.
- Streamable HTTP without proxy buffering and with the SDK's required HTTP methods
  and headers preserved.
- Stable OAuth metadata, protected-resource metadata, redirect allowlists, issuer,
  audience, and JWKS endpoints.
- Secrets in the deployment secret manager, never `NEXT_PUBLIC_*` variables.
- Dedicated read-only Firestore identity for the MCP data path.
- Rate limiting, maximum request body size, response-size caps, timeouts, and
  concurrency limits.
- Host/Origin validation appropriate to the deployed MCP SDK and reverse proxy.
- Structured security/audit logs, metrics, alerts, and a tested rollback path.
- Verification that the host's cold starts, maximum duration, and streaming behavior
  are compatible before committing to the in-process deployment.

## 12. ChatGPT and MCP compatibility

The following was verified against official documentation on December 17, 2026 and
must be rechecked before implementation because plan availability and integration
behavior can change:

- Current custom MCP connections are available in ChatGPT Business and
  Enterprise/Edu workspaces on ChatGPT web. Business admins/owners create and
  publish them; Enterprise/Edu can delegate creation through RBAC. Custom MCP
  connections are not currently available on mobile. See [Connecting custom MCP
  servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
- The current Plugins experience accepts a public HTTPS MCP URL or Secure MCP
  Tunnel. It supports SSE and streaming HTTP, but OpenAI's current build guidance
  recommends a stable Streamable HTTP endpoint. See [Add custom MCP
  server](https://developers.openai.com/api/docs/guides/custom-mcp-server) and [MCP
  server concepts](https://developers.openai.com/plugins/concepts/mcp-server).
- Search and fetch tools are no longer required for a custom server. A tool-only,
  structured finance integration is appropriate.
- User-specific private data should use OAuth. Current ChatGPT OAuth support uses
  authorization code with PKCE `S256`, bearer tokens, resource indicators/audience,
  protected-resource metadata, and per-request verification. Client ID Metadata
  Documents are preferred when supported; Dynamic Client Registration remains
  supported. See [Plugin authentication](https://developers.openai.com/plugins/build/auth).
- ChatGPT cannot present a custom API key and does not support machine-to-machine
  client-credentials grants for this user-linking flow. This rules out using a
  shared static secret as the production user authorization model.
- If continued access is required after the initial access token expires, the
  authorization server must issue refresh tokens and advertise the appropriate
  offline/refresh capability. Otherwise the user will need to reauthenticate.
- All tools should expose explicit structured input/output schemas and correct
  read-only annotations. Annotations inform the client but do not enforce security.
  See [OpenAI plugin reference](https://developers.openai.com/plugins/reference).
- Deep research can use custom apps for read/fetch actions, which is compatible with
  this integration's read-only boundary.

Other MCP clients may support different transports, OAuth registration methods, or
protocol revisions. Provider independence therefore requires an MCP Inspector test
plus at least one non-ChatGPT client contract test before release. The OpenAI
Responses API can also call remote MCP servers, but that is a separate integration
surface from attaching the server to a ChatGPT workspace.

Firebase Authentication remains useful for Tudo's account login and consent UI.
Firebase documents its ID tokens as backend-verifiable identity tokens whose
audience is the Firebase project; see [Firebase Admin authentication](https://firebase.google.com/docs/auth/admin)
and [Firebase ID-token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens).
That is why a separate MCP OAuth access-token contract is required.

## 13. Security risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Cross-user access | UID only from a verified token; construct all paths server-side; negative tests for every tool. |
| Over-privileged server credential | Dedicated read-only Firestore identity and a separate client instance for MCP. |
| Token theft/replay | HTTPS, short access-token lifetime, audience restriction, PKCE, rotating refresh tokens, revocation, and no token logging. |
| OAuth mix-up or redirect abuse | Exact issuer/redirect checks, MCP resource indicators, PKCE `S256`, maintained OAuth implementation, and current conformance tests. |
| Prompt injection in financial text | Treat all names, descriptions, notes, and imported text as untrusted data; never concatenate them into server instructions or execute embedded instructions. |
| Data overexposure | Narrow tools and fields, bounded ranges, no unrelated modules, no raw Firestore documents, and no internal identifiers unless required. |
| Arbitrary database access | Fixed tool handlers and typed services only; no Firestore path, query language, SQL, script, or generic executor input. |
| Accidental writes | Read-only credential, no write methods in MCP services, `finance.read` only, read-only annotations, and mutation-attempt tests. |
| Unbounded cost/denial of service | Per-principal/client/IP rate limits, maximum range and page size, opaque cursors, request/response byte limits, timeouts, and aggregate limits. |
| Sensitive logs | Log timestamp, hashed/stable principal reference, client, tool name, status, duration, result count, and request ID only; omit arguments, outputs, bill names, amounts, tokens, and descriptions. |
| Error leakage | Stable public error codes and safe messages; keep stack traces, paths, tokens, and provider responses out of tool results. |
| Stale or misleading analysis | Return source freshness, coverage, actual/projected labels, `null` for unknown, and explicit limitations. |
| Schema/tool drift | Version output schemas; contract-test tool discovery; review changed tools before enabling them in clients. |

Access logging is an operational side effect but must not alter financial data. If
strict read-only annotations are required to mean no external state change at all,
use infrastructure request logs outside the tool's domain action and confirm the
chosen client's annotation guidance during the implementation spike.

## 14. Testing strategy

Follow the current Node test runner and Firebase emulator conventions.

### Unit tests

- month-end recurrence, leap years, year boundaries, inclusive date ranges, and IANA
  timezone resolution
- amount validation and exact minor-unit conversion
- active/inactive handling and deterministic ordering
- category totals labeled as scheduled obligations
- missing timestamps, invalid legacy amounts, and partial documents
- snapshot coverage and unavailable-section reasons
- range/limit validation and opaque cursor binding to UID and filters
- future transfer, refund, income, savings, and debt classifications before those
  calculations are exposed

### Authentication and authorization tests

- missing, malformed, expired, future, revoked, wrong-issuer, wrong-audience, and
  wrong-scope tokens
- valid token mapped to exactly one Firebase UID
- one user cannot read another user's documents even when guessing identifiers or
  replaying a cursor
- OAuth discovery, PKCE `S256`, resource parameter, redirect allowlist, refresh, and
  grant revocation
- `401`/`403` responses and `WWW-Authenticate` metadata expected by MCP clients
- no anonymous tool access and no UID input fields

### Read-only and security tests

- MCP runtime identity cannot create, update, or delete Firestore documents
- the exposed tool list contains no mutation or generic database tool
- malicious bill names remain inert output data
- errors and logs contain no financial payload or credential
- request body, range, page, response, timeout, and rate limits are enforced

### Integration and protocol tests

- Firestore emulator fixtures through the server finance service
- MCP initialize/discovery, `tools/list`, tool calls, structured-output validation,
  pagination, error results, and transport headers with the MCP Inspector
- current protocol version negotiation with the pinned SDK
- remote HTTPS and OAuth flow from ChatGPT web in the target workspace
- at least one additional MCP client to preserve provider independence
- proxy/load-balancer streaming and no-buffer behavior in a production-like host

Existing rule tests cover route ownership but do not currently cover bills. Add
bills and any future finance collections to emulator ownership tests when
implementation begins.

## 15. Incremental implementation phases

### Phase 0: decisions and compatibility spike

- Confirm the target ChatGPT plan/workspace and creator permissions.
- Select the authorization server approach.
- Confirm hosting platform, stable domain, and secrets/observability facilities.
- Build a non-production authenticated MCP echo tool with no financial access.
- Verify Streamable HTTP, OAuth metadata, PKCE, token audience/scope checks, MCP
  Inspector, Secure MCP Tunnel, and target ChatGPT connection.

### Phase 1: finance read service and bills-only tools

- Add server-only bill repository and finance query service.
- Add exact output conversion, timezone-explicit occurrence generation, freshness,
  coverage, and limitation metadata.
- Implement `finance_get_snapshot` and
  `finance_get_upcoming_obligations` with fixed schemas and bounds.
- Use the dedicated read-only Firestore identity.

### Phase 2: hardening and controlled release

- Complete rate limiting, audit metadata, safe errors, revocation, alerts, and
  operational runbooks.
- Complete unit, auth, cross-user, emulator, protocol, and hosted-client tests.
- Review every returned field for minimum necessary disclosure.
- Connect only the intended Tudo account/workspace and monitor initial use.

### Phase 3: finance-domain expansion

- Design and implement one Tudo-owned vertical slice at a time, starting with the
  data needed most for weekly budgeting.
- Recommended order: accounts/balances, savings allocations, income/obligation
  occurrences and funding status, normalized transactions/classification, then
  goals/debts and deterministic projections.
- Add each MCP tool only after Tudo can create, validate, display, and test the same
  underlying data.

## 16. Acceptance criteria

### Phase 0

- The target ChatGPT workspace is confirmed to support custom MCP connections.
- A standards-compliant OAuth flow completes without shared API keys.
- Tokens are rejected for bad issuer, audience, expiry, or scope.
- A remote client can call the test tool over Streamable HTTP.
- The existing host is accepted or rejected with documented runtime evidence.

### Phase 1

- Only the two approved read-only finance tools are exposed.
- Tool inputs are schema-validated, bounded, and contain no UID.
- All Firestore paths derive from the authenticated principal.
- Outputs use minor units, explicit currency, explicit timezone, freshness, and
  actual/projected/missing distinctions.
- Month-end and range calculations pass deterministic tests.
- Unsupported weekly-budgeting sections are explicit and are never fabricated.
- The MCP credential cannot mutate Firestore.

### Phase 2

- Cross-user, malicious-content, rate-limit, pagination, and log-redaction tests
  pass.
- Revoking the integration prevents refresh and subsequent data access within the
  documented maximum token lifetime.
- MCP Inspector, ChatGPT web, and one additional client pass contract tests.
- Production monitoring records tool/status metadata without financial payloads.
- A rollback and credential-rotation procedure has been exercised.

### Phase 3 vertical slices

- Tudo, not the MCP layer, owns the canonical model and deterministic calculations.
- Firestore rules, indexes, migrations, service tests, and UI behavior exist before
  the corresponding MCP tool is enabled.
- Internal transfers, refunds, savings allocations, debt payments, paid status, and
  projections cannot be double-counted or conflated in tests.
- Missing source facts remain null/unavailable rather than estimated silently.

## 17. Open questions

1. Which ChatGPT plan and workspace will host the integration, and are you an admin
   or owner there? Current custom MCP availability does not include every personal
   ChatGPT plan or mobile client.
2. Where is Tudo deployed today, under what public domain, and does that platform
   preserve Streamable HTTP without buffering?
3. Should the MCP endpoint share the Tudo origin or use a dedicated subdomain?
4. Is a managed OAuth provider acceptable, or is keeping authorization entirely
   inside Tudo a requirement despite the additional security work?
5. Is this permanently a single-user integration, or should the authorization and
   UID mapping support multiple Tudo users from the first release?
6. Is USD the only required currency? What canonical finance timezone should Tudo
   store?
7. Is a bills-only first release useful, knowing it cannot calculate available cash,
   funding, payment status, or weekly allocation?
8. Which missing Tudo data should be implemented first: account balances, savings
   allocations, paycheck schedules, payment occurrences/status, or transactions?
9. Will account and transaction data be manually maintained, file-imported, or
   synchronized from a financial provider?
10. Are savings buckets virtual allocations inside accounts, separate physical
    accounts, or both? Can the same dollar ever fund more than one bucket?
11. What precisely makes an obligation "funded" and "paid," and should funding be
    attached to a bill template or to each generated occurrence?
12. How should adjusted paycheck/bill dates work on weekends and holidays, and which
    source is authoritative for irregular exceptions?
13. What audit-log retention is desired, and should the UI show connected clients,
    last access, and a revoke button?
14. What default date horizon and maximum transaction-history window are useful for
    weekly budgeting without overexposing data?

These decisions should be resolved before implementation begins. The most important
first gate is confirming that the intended ChatGPT workspace can attach the server;
the most important product gate is deciding whether bills-only access is useful or
whether Tudo should first add the missing account, allocation, and income facts.
