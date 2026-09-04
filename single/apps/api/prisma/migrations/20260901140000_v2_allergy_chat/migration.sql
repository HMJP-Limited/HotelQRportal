CREATE TABLE "allergy_messages" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "senderType" TEXT NOT NULL,
  "senderId" TEXT NOT NULL,
  "senderName" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "allergy_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "allergy_messages_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE,
  CONSTRAINT "allergy_messages_sender_type_check" CHECK ("senderType" IN ('guest', 'kitchen')),
  CONSTRAINT "allergy_messages_body_length_check" CHECK (char_length("body") BETWEEN 1 AND 1000)
);

CREATE INDEX "allergy_messages_orderId_createdAt_idx" ON "allergy_messages"("orderId", "createdAt");
