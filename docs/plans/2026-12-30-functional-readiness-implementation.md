# mark-baum implementation and acceptance plan

30 December 2026 · Proposed work · [Functional readiness audit](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/docs/audits/2026-12-30-functional-readiness.md) · [Planning baseline](https://github.com/splitintech/mark-baum/commit/148549377a0f175507af99343e9bebf7db8a5028).

**Starting point.** Synthetic payment orchestration works. Real JPMC/Zelle initiation and bank reporting are unavailable in this release.

**Accountable roles.** Payment-engine maintainer owns the synthetic service and state machine. The host operator and entitled banking partner own any live integration.

**Prepare before starting.** Prepare an isolated PostgreSQL instance, sample tenants, clearly marked synthetic payments and the host's test environment. Acquire a partner specification and an approved test account before work on a banking adapter.

## Remaining audit items

| Audited workflow | Open work recorded in the audit | Steps |
| --- | --- | --- |
| Create and resume a journey | Verify idempotent recovery with the intended host and an authorised reporting source. | 1, 2, 5 |
| Confirm receipt | A real transfer requires an entitled institution adapter and authoritative reporting/reconciliation. No real funds or account data were used. | 2, 3, 4, 5 |

The public version queries returned [@splitin/jpmc-zelle-quick-pay@0.1.0-beta.4](https://registry.npmjs.org/@splitin%2Fjpmc-zelle-quick-pay/0.1.0-beta.4) (HTTP 404). The release steps below use those results as the starting point.

## Implementation sequence

### 1. Fix the baseline and host contract

Trace the checkout UI, manual handoff, return/deep link, synthetic adapter, server state and ledger application. Record what constitutes a pending, confirmed, failed or ambiguous payment and which role supplies authoritative evidence.

**Acceptance.** Tests show that returning to the UI alone cannot mark funds received. The capability surface accurately identifies the synthetic and manual routes.

### 2. Integrate the durable synthetic flow

Run migrations and the existing PostgreSQL test in the host environment, then repeat submit/refresh/restart and simultaneous returns using one business idempotency key. Include duplicate and late reporting events, failed transitions and operator review.

**Acceptance.** The API, React view and ledger agree after restart. A duplicate callback or replay produces one posting and an ambiguous submission stays pending investigation.

### 3. Obtain and map the banking contract

Have the institution identify the permitted initiation and reporting products, account ownership, consent/challenge steps, reconciliation feed and test cases. Map each entitlement to its capability flag. If initiation or reporting is unavailable, document that state and keep its flag disabled.

**Acceptance.** A partner-approved test contract identifies the source of confirmed payment, reconciliation and reversals for each enabled capability. Manual handoff remains usable independently.

### 4. Implement and qualify entitled operations

Extend the existing adapter interface for the approved sandbox only. Record provider reference IDs and normalize acknowledgements, timeouts, settlement and reversals. Run incoming statement/report reconciliation, duplicate delivery, uncertain submission recovery and manual exception handling with the institution’s test cases.

**Acceptance.** The sandbox can connect the host’s request to one authoritative bank report and one expected ledger entry, including a reversal scenario. Each new capability is enabled only for its qualified tenant and product.

### 5. Release with separate synthetic and bank acceptance

Run UI, recovery and packed-consumer suites. Publish the appropriate source or package release for the declared beta. Complete a controlled, institution-approved pilot before changing any public availability statement.

**Acceptance.** The released artifact supports the synthetic workflow on a fresh host. Any live claim names the entitled operation and has an end-to-end reconciliation record and operational owner.

## Verification

- Run the engine, HTTP, recovery and UI fixtures. `npm test`.
- Verify persistence against the configured disposable database. `npm run test:postgres`.
- Check the consumer artifact. `npm run check:packed`.

## Recovery and handoff

Disable the specific live capability if reporting or reconciliation becomes unreliable. Retain the original request and bank reference, reconcile unresolved submissions, and keep the synthetic/manual paths available where appropriate.

## Source and test references

- [src/providers/jpmc.ts](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/src/providers/jpmc.ts)
- [examples/service/main.ts](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/examples/service/main.ts)
- [docs/contracts.md](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/docs/contracts.md)
- [docs/operations.md](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/docs/operations.md)
- [tests/postgres.test.ts](https://github.com/splitintech/mark-baum/blob/148549377a0f175507af99343e9bebf7db8a5028/tests/postgres.test.ts)

## Implementation and acceptance record

| Plan step | Outcome | Evidence or outstanding prerequisite |
| --- | --- | --- |
| 1. Host contract | Verified in the reference host | Availability and sessions identify the configured environment. The manual route displays reviewed instructions without an initiation call. Parallel browser returns remain unverified and generate no posting. Authoritative synthetic evidence enters through the signed fixture reporting route. |
| 2. Durable synthetic flow | Verified in disposable PostgreSQL | The service recovers the same obligation session and reservation after restart. Durable storage keeps authorization lookups, authenticated records, operator exceptions and ordered host ledger delivery. Concurrent reports, outbox retries and duplicate callbacks produce one receipt posting. An early reversal waits for its original evidence and produces one compensating entry. An ambiguous embedded submission stays reserved through restart and refresh until definitive source evidence arrives. |
| 3. Obtain and map banking contract | Partner approval outstanding | [Operations](../operations.md#institution-operator-handoff) maps the four disabled flags to named product, account, consent, feed and signing prerequisites. An entitled institution and the host operator must approve the contract and sandbox test scope. |
| 4. Qualify entitled operations | Institution sandbox and pilot outstanding | No approved initiation, reporting adapter, account, source sign-off or live credentials were supplied. Synthetic test evidence exercises state transitions only. Every JPMC capability remains disabled. |
| 5. Release and acceptance | Source install route verified | Build this source revision and install the `0.1.0-beta.4` tarball in a fresh application. The consumer test starts the installed service and uses its HTTP and React SDK contracts. The browser test verifies the reference checkout. GitHub delivery is tracked by the implementation PR. npm publication, deployed SplitIn host acceptance and the controlled banking pilot are outstanding. |

SplitIn’s source uses the SDK through `zelleClient.ts` and `useZelleCheckout.tsx`: it prefixes requests through the BFF, restores the active obligation, and advances from received and applied state. The tested host here is the standalone reference checkout with a separate local ledger. Live SplitIn host configuration and institutional reporting remain outside the acceptance record.

### Reproduce locally

Use Node 22+ and a disposable PostgreSQL instance. Set `DATABASE_URL` and `TEST_DATABASE_URL` to that instance and run `npm run migrate`, `npm test`, `npm run test:postgres`, `npm run build`, `npm run test:browser`, and `npm run check:packed`. The browser suite requires the Chromium runtime installed by `npx playwright install chromium`. CI provisions PostgreSQL 17 and repeats these checks.

Verification on Node 24.13.0 and isolated PostgreSQL 17.11 recorded 67 passing tests and a separate passing PostgreSQL integration check. The database process itself was restarted after a verified synthetic posting. A fresh connection recovered the same applied session and ledger entry, and replay added zero entries. The Chromium check covered 320, 390 and 1280 px layouts, manual pending state across a service restart and the embedded synthetic receipt. The installed tarball check exercised five ESM and CommonJS entry points plus CSS, repeated all three migrations, and checked the HTTP, operator and reversal paths against PostgreSQL.
