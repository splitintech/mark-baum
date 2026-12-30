import type { Pool } from "pg";
import type { ApplicationEvent } from "../core/types";
import type { AuthorizationResult } from "../server/contracts";

interface SyntheticState {
  reservations: Record<string, string>;
  authorizations: Record<string, AuthorizationResult>;
  ledger: ApplicationEvent[];
}

export interface SyntheticStateStore {
  transaction<T>(action: (state: SyntheticState) => T): Promise<T>;
}

export const emptySyntheticState = (): SyntheticState => ({
  reservations: {},
  authorizations: {},
  ledger: [],
});

/** Uses a separate pool from the payment store. The engine calls the host while its own transaction is open. */
export class PostgresSyntheticState implements SyntheticStateStore {
  constructor(
    private readonly pool: Pool,
    private readonly namespace: string,
  ) {}

  async transaction<T>(action: (state: SyntheticState) => T): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO zelle_quick_pay.synthetic_fixture (namespace, payload) VALUES ($1, $2) ON CONFLICT DO NOTHING",
        [this.namespace, emptySyntheticState()],
      );
      const { rows: [row] } = await client.query<{ payload: SyntheticState }>(
        "SELECT payload FROM zelle_quick_pay.synthetic_fixture WHERE namespace = $1 FOR UPDATE",
        [this.namespace],
      );
      const original = JSON.stringify(row!.payload);
      const result = action(row!.payload);
      const updated = JSON.stringify(row!.payload);
      if (updated !== original) {
        await client.query(
          "UPDATE zelle_quick_pay.synthetic_fixture SET payload = $2 WHERE namespace = $1",
          [this.namespace, updated],
        );
      }
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
