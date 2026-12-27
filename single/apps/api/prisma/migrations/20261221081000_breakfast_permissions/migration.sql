CREATE TABLE breakfast_permissions (
  "propertyId" text NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  "userId" text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  overrides jsonb NOT NULL CHECK (jsonb_typeof(overrides) = 'object'),
  revision integer NOT NULL CHECK (revision > 0),
  "updatedBy" text NOT NULL,
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("propertyId","userId")
);
-- A later rehire must never recover the former employee's exceptions.
CREATE FUNCTION breakfast_clear_roles() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM role_assignments WHERE "propertyId"=OLD."propertyId" AND "userId"=OLD."userId") THEN
    DELETE FROM breakfast_permissions WHERE "propertyId"=OLD."propertyId" AND "userId"=OLD."userId";
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER clear_breakfast_permissions AFTER DELETE OR UPDATE OF "propertyId","userId"
ON role_assignments FOR EACH ROW EXECUTE FUNCTION breakfast_clear_roles();
