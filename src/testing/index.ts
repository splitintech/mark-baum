import { createHmac, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { emptySyntheticState, type SyntheticStateStore } from "./state";

export { PostgresSyntheticState, type SyntheticStateStore } from "./state";
import { PaymentEngine } from "../server/engine";
import { MemoryStore } from "../server/memory";
import {
  PaymentError,
  type HostAdapter,
  type PaymentProvider,
  type PaymentStore,
} from "../server/contracts";
import type {
  Actor,
  ApplicationEvent,
  BankReceipt,
  PaymentContext,
  PaymentSession,
  RecipientProfile,
} from "../core/types";
export const demoActor: Actor = {
  id: "synthetic-tenant",
  organizationId: "synthetic-splitin",
};
export const demoContext: PaymentContext = {
  obligationId: "synthetic-deposit",
  revision: "1",
  payerId: demoActor.id,
  leaseId: "synthetic-lease",
  propertyId: "synthetic-property",
  purpose: "security_deposit",
  tenancy: "solo",
  recipientId: "synthetic-owner",
  amountMinor: 125000,
  currency: "USD",
  outstandingMinor: 125000,
  autopayActive: false,
  otherPaymentInFlight: false,
};
export const demoRecipient: RecipientProfile = {
  id: "synthetic-owner",
  propertyId: "synthetic-property",
  displayName: "Demo Property Owner",
  destinationVersion: 1,
  identity: { kind: "email", value: "owner@example.invalid" },
  contactVerified: true,
  enrolled: true,
  accountVerified: true,
  reportingConnectionId: "synthetic-reporting",
};
export function createSyntheticFixture(
  store: PaymentStore = new MemoryStore(),
  options: {
    state?: SyntheticStateStore;
    separateOperator?: boolean;
    uncertainSubmission?: boolean;
  } = {},
) {
  const context = structuredClone(demoContext);
  const recipient = structuredClone(demoRecipient);
  const delivered = new Map<string, ApplicationEvent>();
  const secret = "synthetic-only-not-a-bank-credential";
  const memory = emptySyntheticState();
  const state: SyntheticStateStore = options.state ?? { async transaction(action) { return action(memory); } };
  const operator = options.separateOperator ? { ...demoActor, id: "synthetic-operator" } : demoActor;
  const reservationKey = (value: PaymentContext) => JSON.stringify([demoActor.organizationId, value.canonicalId ?? value.obligationId]);
  const host: HostAdapter = {
    async resolveContext(actor, id) {
      if (
        actor.id !== context.payerId ||
        actor.organizationId !== demoActor.organizationId ||
        id !== context.obligationId
      )
        throw new PaymentError("obligation_forbidden", 403);
      return structuredClone(context);
    },
    async resolveRecipient() {
      return structuredClone(recipient);
    },
    async authorizeScope(actor, scope, id) {
      if (
        actor.organizationId !== demoActor.organizationId ||
        !["onboarding", "lease", "property"].includes(scope) ||
        (scope === "onboarding"
          ? id !== actor.id
          : scope === "lease"
            ? id !== context.leaseId
            : id !== context.propertyId)
      )
        throw new PaymentError("scope_forbidden", 403);
    },
    async assertPreferenceAllowed(_actor, preference) {
      if (
        preference.scope !== "onboarding" &&
        preference.method === "zelle" &&
        (context.autopayActive || context.otherPaymentInFlight)
      )
        throw new PaymentError("autopay_conflict");
    },
    async reserveObligation(_actor, value, id) {
      await state.transaction(({ reservations }) => {
        const key = reservationKey(value);
        if (reservations[key] && reservations[key] !== id) throw new PaymentError("obligation_reserved");
        reservations[key] = id;
      });
    },
    async releaseObligation(_actor, value, id) {
      await state.transaction(({ reservations }) => {
        const key = reservationKey(value);
        if (reservations[key] === id) delete reservations[key];
      });
    },
    async replaceReservation(_actor, previous, previousId, value, id) {
      await state.transaction(({ reservations }) => {
        const oldKey = reservationKey(previous);
        const newKey = reservationKey(value);
        if ((reservations[oldKey] && reservations[oldKey] !== previousId && reservations[oldKey] !== id) ||
            (reservations[newKey] && reservations[newKey] !== previousId && reservations[newKey] !== id))
          throw new PaymentError("obligation_reserved");
        delete reservations[oldKey];
        reservations[newKey] = id;
      });
    },
    async authorizeOperator(actor) {
      if (actor.id !== operator.id || actor.organizationId !== operator.organizationId)
        throw new PaymentError("operator_forbidden", 403);
    },
    async applyEvent(event, session) {
      if (options.state) {
        await state.transaction(({ ledger }) => {
          if (!session || session.id !== event.sessionId ||
              session.organizationId !== event.organizationId ||
              session.context.obligationId !== event.obligationId)
            throw new PaymentError("synthetic_ledger_scope_mismatch");
          const previous = ledger.find(item => item.id === event.id);
          if (previous) {
            if (!isDeepStrictEqual(previous, event)) throw new PaymentError("synthetic_ledger_event_conflict");
            return;
          }
          const predecessors = ledger.filter(item => item.sessionId === event.sessionId && item.sequence < event.sequence);
          if (predecessors.length !== event.sequence - 1 ||
              ledger.some(item => item.sessionId === event.sessionId && item.sequence === event.sequence))
            throw new PaymentError("synthetic_ledger_sequence");
          ledger.push(event);
        });
      }
      delivered.set(event.id, event);
    },
  };
  const sign = (raw: string) =>
    createHmac("sha256", secret).update(raw).digest("hex");
  const provider: PaymentProvider = {
    capabilities: {
      providerId: "synthetic-jpmc",
      environment: "synthetic",
      externalHandoff: true,
      receiptVerification: true,
      embeddedAuthorization: true,
      embeddedInitiation: true,
      evidenceReference: "synthetic-fixture-only",
    },
    async verifyEvent(raw, headers) {
      const signature = headers["x-synthetic-signature"] ?? "";
      const expected = sign(Buffer.from(raw).toString());
      if (
        !/^[a-f0-9]{64}$/.test(signature) ||
        !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
      )
        throw new PaymentError("invalid_bank_signature", 401);
      return JSON.parse(Buffer.from(raw).toString()) as BankReceipt[];
    },
    async authorize(session) {
      return state.transaction(({ authorizations }) =>
        authorizations[session.authorizationAttemptId!] ??= {
          authorizationId: "synthetic-authorization-" + session.authorizationAttemptId,
          expiresAt: new Date(Date.now() + 300000).toISOString(),
        },
      );
    },
    async recoverAuthorization(session) {
      const authorization = await state.transaction(({ authorizations }) => authorizations[session.authorizationAttemptId!]);
      if (authorization) return { status: "found", authorization };
      // Missing history in a durable fixture may include an interrupted or legacy attempt.
      return options.state ? { status: "unknown" } : { status: "not_found", noTransferConfirmed: true };
    },
    async initiate(session) {
      if (options.uncertainSubmission) throw new Error("Simulated lost submission response");
      return { paymentId: "synthetic-payment-" + session.id };
    },
  };
  const engine = new PaymentEngine({
    store,
    host,
    provider,
    organizationId: demoActor.organizationId,
    environment: "synthetic",
    enabled: { bankApp: true, embedded: true },
  });
  const receipt = (
    session: PaymentSession,
    overrides: Partial<BankReceipt> = {},
  ): BankReceipt => ({
    eventId: "synthetic-event-" + session.id,
    transactionId: "synthetic-transaction-" + session.id,
    sourceId: provider.capabilities.providerId,
    sessionId: session.id,
    recipientId: session.recipient.id,
    destinationVersion: session.recipient.destinationVersion,
    amountMinor: session.context.amountMinor,
    currency: session.context.currency,
    status: "received",
    rawStatus: "SYNTHETIC_RECEIVED",
    // Stable defaults make the same generated source report identical after restart.
    occurredAt: session.createdAt,
    reportingConnectionId: session.recipient.reportingConnectionId!,
    ...overrides,
  });
  const ingest = async (record: BankReceipt) => {
    const raw = JSON.stringify([record]);
    return engine.ingest(Buffer.from(raw), {
      "x-synthetic-signature": sign(raw),
    });
  };
  return {
    store,
    engine,
    host,
    provider,
    actor: demoActor,
    operator,
    ledger: () => state.transaction(({ ledger }) => options.state ? structuredClone(ledger) : [...delivered.values()]),
    context,
    recipient,
    delivered,
    receipt,
    ingest,
    sign,
  };
}
