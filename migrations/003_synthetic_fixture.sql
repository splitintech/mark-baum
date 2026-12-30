BEGIN;
CREATE TABLE IF NOT EXISTS zelle_quick_pay.synthetic_fixture (
 namespace text PRIMARY KEY,
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload) = 'object')
);
REVOKE ALL ON zelle_quick_pay.synthetic_fixture FROM PUBLIC;
-- Older versions persisted the engine's acknowledgement for this fixed demo
-- namespace. Recover its synthetic ledger and active reservations from that record.
INSERT INTO zelle_quick_pay.synthetic_fixture (namespace, payload)
SELECT 'synthetic', jsonb_build_object(
  'reservations', coalesce((
    SELECT jsonb_object_agg(
      '["synthetic-splitin",' || to_jsonb(coalesce(payload->'context'->>'canonicalId', payload->'context'->>'obligationId'))::text || ']',
      id
    )
    FROM zelle_quick_pay.sessions
    WHERE namespace = 'synthetic' AND payload->>'organizationId' = 'synthetic-splitin'
      AND payload->>'providerId' = 'synthetic-jpmc' AND payload->>'closedAt' IS NULL
  ), '{}'::jsonb),
  'authorizations', '{}'::jsonb,
  'ledger', coalesce((
    SELECT jsonb_agg(o.payload - ARRAY['attempts','lastError','deliveredAt'] ORDER BY o.payload->>'sessionId', (o.payload->>'sequence')::int)
    FROM zelle_quick_pay.outbox o
    JOIN zelle_quick_pay.sessions s ON s.namespace = o.namespace AND s.id = o.payload->>'sessionId'
    WHERE o.namespace = 'synthetic' AND o.payload->>'deliveredAt' IS NOT NULL
      AND s.payload->>'organizationId' = 'synthetic-splitin' AND s.payload->>'providerId' = 'synthetic-jpmc'
  ), '[]'::jsonb)
)
WHERE EXISTS (
  SELECT 1 FROM zelle_quick_pay.sessions
  WHERE namespace = 'synthetic' AND payload->>'organizationId' = 'synthetic-splitin'
    AND payload->>'providerId' = 'synthetic-jpmc'
)
ON CONFLICT DO NOTHING;
COMMIT;
