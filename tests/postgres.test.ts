import { execFileSync } from "node:child_process";
import { Pool } from "pg";
import { describe, it, expect } from "vitest";
import { PostgresStore } from "../src/server";
import { createSyntheticFixture, PostgresSyntheticState } from "../src/testing";
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "Postgres transaction integration",
  () => {
    it("persists sessions, deduplicates receipts, and resumes outbox after restart", async () => {
      const pool = new Pool({
        connectionString: process.env.TEST_DATABASE_URL,
      });
      const hostPool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
      const namespace = "test-" + crypto.randomUUID();
      execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "examples/service/migrate.ts"], {
        env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
      });
      try {
        const state = new PostgresSyntheticState(hostPool, namespace);
        const f = createSyntheticFixture(new PostgresStore(pool, namespace), { state });
        const sessions = await Promise.all([
          f.engine.create(f.actor, f.context.obligationId, "bank_app"),
          f.engine.create(f.actor, f.context.obligationId, "bank_app"),
        ]);
        expect(sessions[0]!.id).toBe(sessions[1]!.id);
        const receipt = f.receipt(sessions[0]!);
        await f.ingest(receipt);
        const apply = f.host.applyEvent;
        f.host.applyEvent = async (event, session) => {
          await apply(event, session);
          throw new Error("Lost acknowledgement after host commit");
        };
        expect(await f.engine.deliverOutbox()).toBe(0);
        expect((await f.ledger()).map(event => event.type)).toEqual(["payment_received"]);
        const restarted = createSyntheticFixture(
          new PostgresStore(pool, namespace), { state: new PostgresSyntheticState(hostPool, namespace) },
        );
        expect(await restarted.ingest(receipt)).toEqual(["duplicate"]);
        expect(
          (await restarted.engine.get(f.actor, sessions[0]!.id)).financial,
        ).toBe("received");
        expect(await restarted.engine.deliverOutbox()).toBe(1);
        expect(await restarted.engine.deliverOutbox()).toBe(0);
        expect((await restarted.ledger()).map(event => event.type)).toEqual(["payment_received"]);
        expect((await restarted.engine.get(f.actor, sessions[0]!.id)).applicationStatus).toBe("applied");
        await expect(
          new PostgresStore(pool, namespace).transaction(async (state) => {
            state.sessions = {};
            throw new Error("rollback");
          }),
        ).rejects.toThrow("rollback");
        expect(
          (await restarted.engine.get(f.actor, sessions[0]!.id)).financial,
        ).toBe("received");
      } finally {
        for (const table of [
          "sessions",
          "preferences",
          "recipients",
          "events",
          "allocations",
          "outbox",
          "exceptions",
          "audit",
          "synthetic_fixture",
        ])
          await pool.query(
            `DELETE FROM zelle_quick_pay.${table} WHERE namespace=$1`,
            [namespace],
          );
        await Promise.all([pool.end(), hostPool.end()]);
      }
    });
  },
);
