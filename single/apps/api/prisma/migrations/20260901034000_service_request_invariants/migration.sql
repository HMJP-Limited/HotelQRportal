CREATE UNIQUE INDEX "service_requests_active_session_type_key"
  ON "service_requests"("guestSessionId", "type")
  WHERE "status" IN ('open', 'claimed');

ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_roomId_fkey"
  FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_tableId_fkey"
  FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;
