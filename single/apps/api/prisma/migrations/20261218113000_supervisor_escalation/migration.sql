CREATE TABLE mobile_supervisor_settings (
  "outletId" text PRIMARY KEY REFERENCES outlets(id) ON DELETE CASCADE,
  minutes smallint NOT NULL CHECK (minutes IN (0,2,5,10,15)),
  "updatedBy" text REFERENCES users(id) ON DELETE SET NULL,
  "updatedAt" timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- No tokens, payment details or guest data in the delivery ledger.
CREATE TABLE mobile_supervisor_alerts (
  "orderId" text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  kind text NOT NULL,
  "startedAt" timestamp NOT NULL,
  "deviceId" text NOT NULL REFERENCES staff_devices(id) ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "retryAt" timestamp NOT NULL,
  attempts smallint NOT NULL DEFAULT 1,
  delivered boolean NOT NULL DEFAULT false,
  PRIMARY KEY ("orderId",kind,"startedAt","deviceId","userId")
);
CREATE INDEX mobile_supervisor_alerts_expiry ON mobile_supervisor_alerts ("retryAt");

-- The worker and the supervisor inbox must agree even if an order changes while waiting.
CREATE VIEW mobile_supervisor_due AS
SELECT o."outletId",o."propertyId",o.id AS "orderId",q.kind,q.started AS "startedAt"
FROM orders o
JOIN outlets l ON l.id=o."outletId" AND l."propertyId"=o."propertyId" AND l.status='active'
LEFT JOIN mobile_supervisor_settings s ON s."outletId"=l.id
CROSS JOIN LATERAL (VALUES
 ('placed',CASE WHEN o.status='placed' THEN o."kdsNotifiedAt" END),
 ('ready',CASE WHEN o.status='ready' THEN o."readyAt" END),
 ('payment',CASE WHEN o."paymentMethod" IN ('manual_pos','manual_transfer')
  AND o.status NOT IN ('cancelled','voided','expired') AND o."totalMinor">0
  THEN greatest(o."placedAt",o."releaseAt") END)
) AS q(kind,started)
WHERE NOT o."isSynthetic" AND (o."releaseAt" IS NULL OR o."releaseAt"<=now())
 AND coalesce(s.minutes,5)>0
 AND q.started <= now()-make_interval(mins=>coalesce(s.minutes,5))
 AND (q.kind<>'payment' OR
   (SELECT coalesce(sum(p."amountMinor"),0) FROM payments p
    WHERE p."orderId"=o.id AND p.status='captured') < o."totalMinor")
 AND NOT EXISTS (SELECT 1 FROM mobile_alert_reads r WHERE r."orderId"=o.id
   AND r."outletId"=o."outletId" AND r."seenAt">=q.started
   AND (r.kind=q.kind OR (q.kind='placed' AND r.kind='arrival')));
