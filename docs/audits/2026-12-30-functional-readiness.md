# mark-baum functional readiness audit

30 December 2026 · Reviewed `main` at [9510b2581e](https://github.com/splitintech/mark-baum/commit/9510b2581e7165960a22aa10506b2d9f29f911eb).

**Synthetic payment orchestration works. Real JPMC/Zelle initiation and bank reporting are unavailable in this release.**

The TypeScript library, React surface and service persist a payment journey. Manual banking-app handoff and a synthetic adapter exist. The JPMC capability declaration disables live bank operations.

## User workflows and backend coverage

| Workflow | Evidence at this revision | Remaining boundary |
| --- | --- | --- |
| Create and resume a journey | The package build and tests covered engine decisions, HTTP behavior and React state. A separate run of the repository’s database test passed on disposable PostgreSQL 17. | Verify idempotent recovery with the intended host and an authorised reporting source. |
| Confirm receipt | The synthetic service can present payment states and exercise the ledger contract. A user returning from their banking app supplies a UI event only. | A real transfer requires an entitled institution adapter and authoritative reporting/reconciliation. No real funds or account data were used. |

## Verification record

| Check | Entry point | Observed result |
| --- | --- | --- |
| build | `npm run build` | Passed |
| durable-postgres | `npx --no-install vitest run tests/postgres.test.ts` | Passed · 1 passed (1) |
| tests | `npm test` | Passed · 66 passed \| 1 skipped (67) |

GitHub reported **success** on the reviewed commit.

- [verify](https://github.com/splitintech/mark-baum/actions/runs/51585210664/job/159436822171) — success.
- [publish](https://github.com/splitintech/mark-baum/actions/runs/51585210664/job/159437447330) — skipped.

## Distribution and hosted evidence

GitHub listed no published release for this repository at the time of review. The source revision is identified above.

| Exact package checked | Registry response |
| --- | --- |
| [@splitin/jpmc-zelle-quick-pay@0.1.0-beta.4](https://registry.npmjs.org/@splitin%2Fjpmc-zelle-quick-pay/0.1.0-beta.4) | HTTP 404 · version unavailable from the public registry |

The [public engineering page](https://www.splitin.net/engineering/open-internal-tools/mark-baum) returned HTTP 200 with Vercel’s `react-request-ssr` response header and a heading in the original HTML. This checks the product page. The workflow results above describe the executable itself.

## Acceptance still open

Keep the synthetic label until bank authorization, reporting, ledger reconciliation and exception handling have been demonstrated together.

## Reviewed source

- [src/providers/jpmc.ts](https://github.com/splitintech/mark-baum/blob/9510b2581e7165960a22aa10506b2d9f29f911eb/src/providers/jpmc.ts)
- [examples/service/main.ts](https://github.com/splitintech/mark-baum/blob/9510b2581e7165960a22aa10506b2d9f29f911eb/examples/service/main.ts)
- [docs/contracts.md](https://github.com/splitintech/mark-baum/blob/9510b2581e7165960a22aa10506b2d9f29f911eb/docs/contracts.md)
- [docs/operations.md](https://github.com/splitintech/mark-baum/blob/9510b2581e7165960a22aa10506b2d9f29f911eb/docs/operations.md)
- [tests/postgres.test.ts](https://github.com/splitintech/mark-baum/blob/9510b2581e7165960a22aa10506b2d9f29f911eb/tests/postgres.test.ts)
