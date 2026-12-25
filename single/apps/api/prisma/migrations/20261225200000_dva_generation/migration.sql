CREATE TABLE ps_pool_profiles (
  property_id text PRIMARY KEY REFERENCES properties(id),
  first_name text NOT NULL,
  last_name text NOT NULL,
  domain text NOT NULL,
  phone text NOT NULL,
  revision integer NOT NULL DEFAULT 1
);
CREATE TABLE ps_pool_issues (
  reference text PRIMARY KEY CHECK (reference ~ '^[1-9][0-9]{7}$'),
  property_id text NOT NULL REFERENCES ps_pool_profiles(property_id),
  created timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL CHECK (state IN ('creating', 'review', 'verified')),
  customer text UNIQUE,
  provider_id text UNIQUE,
  bank text,
  account_name text,
  last_four text,
  identified boolean
);
CREATE INDEX ps_pool_issues_history ON ps_pool_issues(property_id,created DESC);
