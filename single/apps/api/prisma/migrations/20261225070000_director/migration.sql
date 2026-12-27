CREATE TABLE director_settings (
 property_id text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 assignments text[] NOT NULL,
 revision integer NOT NULL,
 config jsonb NOT NULL,
 changed timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (property_id,user_id)
);
CREATE TABLE director_digest (
 property_id text NOT NULL, user_id text NOT NULL,
 frequency text NOT NULL, period date NOT NULL,
 state text NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,user_id,frequency,period),
 FOREIGN KEY(property_id,user_id) REFERENCES director_settings(property_id,user_id) ON DELETE CASCADE
);
CREATE TABLE director_reviews (
 property_id text NOT NULL REFERENCES properties(id),
 order_id text NOT NULL REFERENCES orders(id),
 revision integer NOT NULL, actor text NOT NULL REFERENCES users(id),
 result text NOT NULL, note text NOT NULL, reviewed timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(property_id,order_id,revision)
);
ALTER TABLE owner_order_policy
 ADD COLUMN disabled_accounts text[] NOT NULL DEFAULT '{}',
 ADD COLUMN removed_accounts text[] NOT NULL DEFAULT '{}';
-- Only an authenticated hotel super admin can explicitly transfer responsibility back to the creator.
ALTER TABLE owner_orders DROP CONSTRAINT owner_orders_creator_check,
 ADD CONSTRAINT owner_orders_creator_check CHECK (
 creator <> beneficiary OR (snapshot->>'adminCreator') IS NOT DISTINCT FROM creator
 OR (snapshot->>'adminTransferToCreator') IS NOT DISTINCT FROM creator
 );
