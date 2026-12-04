BEGIN;
-- Block staff, property and role writes while preserving existing assignments.
LOCK TABLE properties, users, role_assignments IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE users ADD COLUMN "staffDirectoryPropertyId" TEXT;
UPDATE users u SET "staffDirectoryPropertyId" = COALESCE(u."propertyId", (
  SELECT r."propertyId" FROM role_assignments r WHERE r."userId" = u.id ORDER BY r."createdAt", r.id LIMIT 1
)) WHERE u.department IS NOT NULL OR u."jobTitle" IS NOT NULL;

CREATE TABLE staff_departments (
  id TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE ("propertyId", name)
);
CREATE UNIQUE INDEX staff_departments_case_insensitive_name ON staff_departments ("propertyId", lower(name));

CREATE TABLE staff_job_titles (
  id TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL CHECK (btrim(name) <> ''),
  UNIQUE ("propertyId", name)
);
CREATE UNIQUE INDEX staff_job_titles_case_insensitive_name ON staff_job_titles ("propertyId", lower(name));

CREATE FUNCTION seed_staff_employment_directory(property_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO staff_departments (id, "propertyId", name)
  SELECT gen_random_uuid()::text, property_id, value FROM unnest(ARRAY[
    'Executive office',
    'Front office',
    'Reservations',
    'Guest services',
    'Housekeeping',
    'Laundry',
    'Food and beverage',
    'Kitchen and pastry',
    'Banquets and events',
    'Engineering and maintenance',
    'Security',
    'Finance and accounts',
    'Human resources',
    'Sales and marketing',
    'Purchasing and stores',
    'Information technology',
    'Spa and recreation',
    'Transport'
  ]) value;
  INSERT INTO staff_job_titles (id, "propertyId", name)
  SELECT gen_random_uuid()::text, property_id, value FROM unnest(ARRAY[
    'General manager',
    'Assistant general manager',
    'Duty manager',
    'Front office manager',
    'Front desk associate',
    'Night auditor',
    'Reservations agent',
    'Guest relations officer',
    'Concierge',
    'Bell attendant',
    'Executive housekeeper',
    'Housekeeping supervisor',
    'Room attendant',
    'Laundry attendant',
    'Food and beverage manager',
    'Restaurant supervisor',
    'Waiter',
    'Bartender',
    'Barista',
    'Room service runner',
    'Executive chef',
    'Sous chef',
    'Chef de partie',
    'Commis chef',
    'Pastry chef',
    'Kitchen steward',
    'Banquet captain',
    'Events coordinator',
    'Chief engineer',
    'Maintenance technician',
    'Electrician',
    'Security supervisor',
    'Security officer',
    'Financial controller',
    'Accountant',
    'Cashier',
    'Human resources manager',
    'Training coordinator',
    'Sales manager',
    'Marketing coordinator',
    'Purchasing officer',
    'Storekeeper',
    'IT support technician',
    'Spa therapist',
    'Pool attendant',
    'Hotel driver'
  ]) value;
END;
$$;
SELECT seed_staff_employment_directory(id) FROM properties;
CREATE FUNCTION seed_new_property_staff_directory() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM seed_staff_employment_directory(NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER property_staff_directory AFTER INSERT ON properties
FOR EACH ROW EXECUTE FUNCTION seed_new_property_staff_directory();

-- Preserve custom labels, consolidating case and whitespace variants within each hotel.
UPDATE users SET "department" = NULLIF(btrim(regexp_replace("department", '[[:space:]]+', ' ', 'g')), '') WHERE "department" IS NOT NULL;
INSERT INTO staff_departments (id, "propertyId", name)
SELECT gen_random_uuid()::text, "staffDirectoryPropertyId", min("department") FROM users
WHERE "staffDirectoryPropertyId" IS NOT NULL AND "department" IS NOT NULL
GROUP BY "staffDirectoryPropertyId", lower("department") ON CONFLICT DO NOTHING;
UPDATE users u SET "department" = e.name FROM staff_departments e
WHERE e."propertyId" = u."staffDirectoryPropertyId" AND lower(e.name) = lower(u."department") AND u."department" <> e.name;
ALTER TABLE users ADD CONSTRAINT "users_staffDirectoryPropertyId_department_fkey"
  FOREIGN KEY ("staffDirectoryPropertyId", "department") REFERENCES staff_departments ("propertyId", name)
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "users_staffDirectoryPropertyId_department_idx" ON users ("staffDirectoryPropertyId", "department");

-- Preserve custom labels, consolidating case and whitespace variants within each hotel.
UPDATE users SET "jobTitle" = NULLIF(btrim(regexp_replace("jobTitle", '[[:space:]]+', ' ', 'g')), '') WHERE "jobTitle" IS NOT NULL;
INSERT INTO staff_job_titles (id, "propertyId", name)
SELECT gen_random_uuid()::text, "staffDirectoryPropertyId", min("jobTitle") FROM users
WHERE "staffDirectoryPropertyId" IS NOT NULL AND "jobTitle" IS NOT NULL
GROUP BY "staffDirectoryPropertyId", lower("jobTitle") ON CONFLICT DO NOTHING;
UPDATE users u SET "jobTitle" = e.name FROM staff_job_titles e
WHERE e."propertyId" = u."staffDirectoryPropertyId" AND lower(e.name) = lower(u."jobTitle") AND u."jobTitle" <> e.name;
ALTER TABLE users ADD CONSTRAINT "users_staffDirectoryPropertyId_jobTitle_fkey"
  FOREIGN KEY ("staffDirectoryPropertyId", "jobTitle") REFERENCES staff_job_titles ("propertyId", name)
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "users_staffDirectoryPropertyId_jobTitle_idx" ON users ("staffDirectoryPropertyId", "jobTitle");

CREATE FUNCTION scope_staff_classification() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.department IS NOT NULL OR NEW."jobTitle" IS NOT NULL THEN
    NEW."staffDirectoryPropertyId" := COALESCE(NEW."propertyId", NEW."staffDirectoryPropertyId", (
      SELECT r."propertyId" FROM role_assignments r WHERE r."userId" = NEW.id ORDER BY r."createdAt", r.id LIMIT 1
    ));
    IF NEW."staffDirectoryPropertyId" IS NULL THEN
      RAISE EXCEPTION 'A staff directory assignment requires a property' USING ERRCODE = '23503';
    END IF;
  ELSE
    NEW."staffDirectoryPropertyId" := NULL;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER staff_classification_scope BEFORE INSERT OR UPDATE OF department, "jobTitle", "propertyId", "staffDirectoryPropertyId" ON users
FOR EACH ROW EXECUTE FUNCTION scope_staff_classification();
COMMIT;
