BEGIN;
SET LOCAL lock_timeout='5s';
ALTER TABLE pos_options DROP CONSTRAINT pos_options_area_check,
 ADD CONSTRAINT pos_options_area_check CHECK (area IN ('routing','moniepoint','signin'));
COMMIT;
