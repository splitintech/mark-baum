# Operations and release

## Gates (all required)

V1: approved use case; enrolled receiver; independent contact/account verification; authorized reporting connection; stable matching identifiers; cross-provider obligation reservation; idempotent native-ledger consumer; sandbox receipt/failure/recovery evidence; UI acceptance.

V2 adds supported payer banks/accounts, explicit payer authorization and challenge handling, approved direct account initiation, signing details, sandbox credentials, limits/fees, timeout/status-before-retry proof. Public CQP documentation is not evidence for these capabilities. Keep `JPMC_CAPABILITIES` closed until a separate verified adapter has evidence for each capability.

SplitIn pays integration fees separately; never reduce `amountMinor` or credit a partial obligation as fully paid. No in-app refund initiation is included. Record independently verified return/refund events and use established operational procedures.

## Institution operator handoff

| Capability | Institution must supply | Host must demonstrate |
| --- | --- | --- |
| `externalHandoff` | Written approval for the use case, receiving-account enrollment and verified receiving identifier. Approved URLs or QR format if offered by the product. | Recipient ownership and destination versioning. Manual instructions, explicit amount review and return to status are usable independently of embedded initiation. |
| `receiptVerification` | Entitlement for the receiver's statement or event feed, approved test account, source-account authorization, signed transport specification, stable transfer/event identifiers and definitive failure, settlement, return and refund semantics. | Authenticate the feed, correlate the original request without amount or time alone, retain unmatched cases, show one ordered ledger application and a reversal, and run duplicate and late delivery cases. |
| `embeddedAuthorization` | Supported payer banks and account types, ownership and consent rules, signed authorization/challenge, approved redirect origins and authoritative lookup of interrupted authorization. | Tenant/product allowlisting, explicit consent, durable attempt correlation and safe expiry with no automatic new consent after ambiguity. |
| `embeddedInitiation` | Entitlement for direct payer-to-recipient initiation, approved signing and transport, sandbox and production enrollment, status lookup by client request or provider reference, and limits/fees. | One stable business request, persisted provider references, lookup before retry, settlement/reversal reconciliation, and operator escalation. |

All four JPMC flags stay disabled. The host operator owns tenant scope, on-call queue, ledger and alternate-rail reservations. The entitled institution owns source authenticity, account approval, sandbox test cases and release sign-off. Before any live pilot, record their approved contract, named operational owners, scoped credential provisioning, evidence for each enabled operation and disablement/reconciliation procedures. The approval and controlled pilot remain open.

## Recovery

- Interrupted authorization: look up the persisted authorization request key. Only a definitive source response can release it; never create another authorization on timeout.
- Prepared competing payment: require explicit switching and provider-confirmed cancellation before releasing its reservation. Processing/unknown payments stay blocked.
- Unknown submission: preserve the session, poll/reconcile the original provider attempt; never change providers or replay initiation.
- Duplicate event: acknowledge after a committed deduplication decision.
- Same event ID/different payload: retain a conflict exception and the conflicting authenticated record; block pending received-event delivery and completion; request the provider's authenticated `reviewException` disposition. Operators cannot force completion.
- Unmatched/partial/excess receipt: review the persisted exception and original bank record. Do not trust screenshots, email or recipient acknowledgment as proof.
- Return before receipt: keep an exception; the worker replays the stored authenticated event after the original receipt arrives.
- Outbox failure: retry `tick` or `deliverOutbox`; the host must deduplicate. Alert on age and repeated delivery failures.
- Destination change: new sessions revalidate; existing sessions retain their immutable receiving snapshot.
- Expired UI review: does not cancel money movement. Late receipts still reconcile. An unstarted review may be explicitly renewed or abandoned; a transfer that may have started stays reserved.
- Verified full return/refund: apply the reversal first, resolve any hold, then explicitly close the attempt before choosing a repayment method. Retain old transaction allocation proof.
- Disable launch: set `bankApp/embedded` flags false; leave ingestion/reconciliation and status online.

Keep the provider ID and reporting adapter available for every outstanding session; do not replace an adapter while old attempts still require reconciliation. The reference engine has one configured provider per instance.

Monitor age of awaiting confirmations/outbox records, unmatched receipts, duplicate/conflicting events, failed handoffs and uncertain initiation. Log stable event/session IDs and error codes; do not log receiving email/phone, full payloads, consent tokens or signing keys. Encrypt stored recipient/provider data with the deployment's managed database controls and apply an agreed retention policy.

## Synthetic reference service

Use the loopback service and disposable PostgreSQL with the `synthetic-ui` demo token. The `synthetic-operator` demo token reaches the fixture operation queue for authenticated evidence review. These fixed tokens and the fixture signing material represent test roles. `SYNTHETIC_SUBMISSION_UNCERTAIN=1` makes the embedded fixture lose its acknowledgement. Restart with the same namespace and refresh to see the unresolved attempt. Review an exception through the operations endpoint using stored source evidence. Replaying a return before its original receipt cannot create a payment posting.

## Publishing

Package-scoped CI runs type checks, tests, a real disposable Postgres test, browser tests and build/pack. Tags `jpmc-zelle-quick-pay-v<version>` must match package.json. Publishing uses the repository's OIDC provenance helper and `beta` dist-tag for prereleases. Configure the npm trusted publisher for this workflow and organization before triggering it. A locally packed artifact is not an npm publication, GitHub release, deployed service, or bank certification.
