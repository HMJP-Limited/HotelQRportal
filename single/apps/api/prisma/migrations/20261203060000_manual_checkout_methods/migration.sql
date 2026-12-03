ALTER TABLE properties
  ADD COLUMN "checkoutMethods" TEXT[] NOT NULL DEFAULT ARRAY['card','room_charge','cash_on_delivery']::text[],
  ADD COLUMN "checkoutMethodsRevision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT supported_checkout_methods CHECK ("checkoutMethods" <@ ARRAY['card','room_charge','cash_on_delivery','manual_transfer','manual_pos']::text[]);
