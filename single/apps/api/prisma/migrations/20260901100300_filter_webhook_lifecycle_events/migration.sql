-- Item/tip audit revisions retain the same order status and are not lifecycle webhooks.
DROP TRIGGER order_webhook_outbox ON "order_events";
CREATE TRIGGER order_webhook_outbox
AFTER INSERT ON "order_events"
FOR EACH ROW
WHEN (NEW."fromStatus" IS DISTINCT FROM NEW."toStatus")
EXECUTE FUNCTION hotelqr_order_webhook_outbox();
