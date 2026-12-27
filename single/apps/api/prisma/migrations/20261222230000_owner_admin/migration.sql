-- Keep separation of duties unless the server recorded the creator's
-- hotel-wide super admin authority at the time of the request.
ALTER TABLE owner_orders
  DROP CONSTRAINT owner_orders_check,
  ADD CONSTRAINT owner_orders_creator_check CHECK (
    creator <> beneficiary OR (snapshot->>'adminCreator') IS NOT DISTINCT FROM creator
  );
