import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { Pool } from "pg";
import { createJourneyClient, paymentStatusLabel } from "@splitin/jpmc-zelle-quick-pay/react";
import { JPMC_CAPABILITIES } from "@splitin/jpmc-zelle-quick-pay/providers/jpmc";
import { createSyntheticFixture, demoContext, PostgresSyntheticState } from "@splitin/jpmc-zelle-quick-pay/testing";

const db = process.env.TEST_DATABASE_URL;
const installed = resolve("node_modules/@splitin/jpmc-zelle-quick-pay/examples/service");
const tsx = resolve("node_modules/tsx/dist/cli.mjs");
const pool = new Pool({ connectionString: db });
const namespace = "packed-" + randomUUID();
const { receipt, sign } = createSyntheticFixture();
const hostState = new PostgresSyntheticState(pool, namespace);
const services = new Set();

async function start(suffix = "", uncertain = false) {
  const service = spawn(process.execPath, [tsx, installed + "/main.ts"], {
    env: { ...process.env, NODE_ENV: "test", DATABASE_URL: db, SYNTHETIC_DEMO: "1",
      ZELLE_NAMESPACE: namespace + suffix, SYNTHETIC_SUBMISSION_UNCERTAIN: uncertain ? "1" : "0", PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  services.add(service);
  let output = "";
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Installed service did not start")), 10000);
    service.once("exit", code => { clearTimeout(timeout); reject(new Error(`Installed service exited ${code}`)); });
    service.once("error", error => { clearTimeout(timeout); reject(error); });
    service.stdout.on("data", chunk => {
      output += chunk;
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
      if (address) { clearTimeout(timeout); resolve(address); }
    });
  });
  const request = (path, init = {}, token = "synthetic-ui") => fetch(url + path, {
    ...init, headers: { "content-type": "application/json", "x-demo-token": token, ...init.headers },
  });
  return {
    service, request,
    journey: createJourneyClient(async (path, init) => {
      const result = await request(path, init);
      const value = await result.json();
      if (!result.ok) throw new Error(value.error.code);
      return value;
    }),
  };
}

async function stop(service) {
  if (service.exitCode === null && service.signalCode === null) {
    const exited = once(service, "exit");
    service.kill("SIGTERM");
    await exited;
  }
  services.delete(service);
}
const post = body => ({ method: "POST", body: JSON.stringify(body) });
const operator = "synthetic-operator";
const operations = async host => (await host.request("/v1/operations", {}, operator)).json();
const postings = () => hostState.transaction(({ ledger }) => ledger.map(({ sequence, type }) => [sequence, type]));
const providerReport = (host, record) => {
  const request = post([record]);
  return host.request("/v1/provider-events", {
    ...request, headers: { "x-synthetic-signature": sign(request.body) },
  }, "");
};

try {
  for (let attempt = 0; attempt < 2; attempt++)
    execFileSync(process.execPath, [tsx, installed + "/migrate.ts"], {
      env: { ...process.env, DATABASE_URL: db }, stdio: "inherit",
    });
  const migrations = await pool.query("SELECT version FROM zelle_quick_pay.schema_migrations ORDER BY version");
  assert.deepEqual(migrations.rows.map(row => row.version), ["001_initial.sql", "002_active_sessions.sql", "003_synthetic_fixture.sql"]);
  assert.deepEqual(Object.values(JPMC_CAPABILITIES).filter(value => value === true), []);

  let host = await start();
  const second = await start();
  const { obligationId } = demoContext;
  const availability = await host.journey.availability(obligationId);
  assert.equal(availability.environment, "synthetic");
  assert.deepEqual(availability.modes, ["bank_app", "embedded"]);
  assert.equal((await host.request("/v1/operations")).status, 403);
  assert.equal((await host.request("/v1/operations", {}, "")).status, 401);
  const [session, competing] = await Promise.all([
    host.journey.create(obligationId, "bank_app"),
    second.journey.create(obligationId, "bank_app"),
  ]);
  assert.equal(competing.id, session.id);
  const handoff = await host.journey.handoff(session.id);
  assert.match(handoff.instructions, /No transfer is needed/);
  assert(!handoff.bankUrl && !handoff.reference);
  const returns = await Promise.all([host.journey.reportReturn(session.id), second.journey.reportReturn(session.id)]);
  assert.equal(returns[0].returnReportedAt, returns[1].returnReportedAt);
  assert.equal(paymentStatusLabel(returns[0]), "Awaiting synthetic confirmation");
  assert.equal(returns[0].financial, "unverified");
  assert.deepEqual(await postings(), []);
  await Promise.all([stop(host.service), stop(second.service)]);

  host = await start();
  assert.equal((await host.journey.active(obligationId)).id, session.id);
  assert.equal((await host.journey.refresh(session.id)).financial, "unverified");
  assert.equal((await host.request("/v1/provider-events", post([receipt(session)]))).status, 401);

  // Submit a signed reversal ahead of its original receipt and review without creating proof.
  const reversal = receipt(session, { eventId: "late-delivery-reversal", status: "returned", rawStatus: "SYNTHETIC_RETURNED",
    occurredAt: new Date(Date.parse(session.createdAt) + 1000).toISOString() });
  assert.equal((await providerReport(host, reversal)).status, 200);
  let queue = await operations(host);
  assert.deepEqual(queue.exceptions.map(record => record.reason), ["return_before_receipt"]);
  const replay = await host.request("/v1/operations/replay", post({
    exceptionId: queue.exceptions[0].id, reason: "Recheck persisted synthetic report",
  }), operator);
  assert.deepEqual(await replay.json(), { outcome: "return_before_receipt" });
  const review = await pool.query(
    "SELECT payload FROM zelle_quick_pay.audit WHERE namespace = $1 AND payload->>'action' = 'operator_evidence_replay'",
    [namespace],
  );
  assert.equal(review.rows[0].payload.actorId, operator);
  assert.equal(review.rows[0].payload.reason, "Recheck persisted synthetic report");
  assert.equal((await host.journey.get(session.id)).reviewRequired, true);

  const record = receipt(session);
  const parallel = await start();
  const reports = await Promise.all([providerReport(host, record), providerReport(parallel, record)]);
  assert(reports.every(response => response.status === 200));
  // Exercise the installed worker's replay and native ledger application.
  await host.journey.refresh(session.id);
  for (let attempt = 0; attempt < 80; attempt++) {
    if ((await host.journey.get(session.id)).applicationStatus === "applied") break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  const reversed = await host.journey.get(session.id);
  assert.equal(reversed.financial, "returned");
  assert.equal(reversed.applicationStatus, "applied");
  assert.equal(reversed.reviewRequired, false);
  assert.equal(paymentStatusLabel(reversed), "Synthetic payment returned");
  assert.deepEqual(await postings(), [[1, "payment_exception"], [2, "payment_received"], [3, "payment_returned"]]);
  assert.equal((await providerReport(host, reversal)).status, 200);
  assert.equal((await providerReport(host, record)).status, 200);
  await Promise.all([stop(host.service), stop(parallel.service)]);

  host = await start();
  assert.equal((await host.journey.active(obligationId)).financial, "returned");
  assert.deepEqual((await operations(host)).counts, { exceptions: 0, pending_delivery: 0 });
  assert.deepEqual(await postings(), [[1, "payment_exception"], [2, "payment_received"], [3, "payment_returned"]]);
  const verifiedCase = await pool.query("SELECT payload->'ledger' AS events FROM zelle_quick_pay.synthetic_fixture WHERE namespace = $1", [namespace]);
  assert.equal(verifiedCase.rows[0].events.filter(event => event.type === "payment_received").length, 1);
  await stop(host.service);

  host = await start("-uncertain", true);
  const embedded = await host.journey.create(obligationId, "embedded");
  await host.journey.authorize(embedded.id);
  await assert.rejects(host.journey.initiate(embedded.id), /initiation_uncertain_check_status/);
  await stop(host.service);
  host = await start("-uncertain");
  assert.equal((await host.journey.refresh(embedded.id)).financial, "uncertain");
  await assert.rejects(host.journey.initiate(embedded.id), /submission_already_started_check_status/);
  await assert.rejects(host.journey.abandon(embedded.id), /check_existing_payment/);
  const failed = receipt(embedded, { status: "failed", rawStatus: "SYNTHETIC_FAILED", noTransferConfirmed: true });
  assert.equal((await providerReport(host, failed)).status, 200);
  assert.equal((await host.journey.refresh(embedded.id)).financial, "failed");
  queue = await operations(host);
  assert.equal(queue.outbox.filter(event => event.type === "payment_received").length, 0);
  assert.equal(queue.outbox.filter(event => event.type === "payment_failed").length, 1);
  console.log("Packed PostgreSQL acceptance passed: three migrations rerun, parallel returns and reports, one payment posting and one reversal, operator review, and ambiguous submission after process restart.");
} finally {
  await Promise.all([...services].map(stop));
  for (const table of ["sessions", "preferences", "recipients", "events", "allocations", "outbox", "exceptions", "audit", "synthetic_fixture"])
    await pool.query(`DELETE FROM zelle_quick_pay.${table} WHERE namespace = ANY ($1)`, [[namespace, namespace + "-uncertain"]]);
  await pool.end();
}
