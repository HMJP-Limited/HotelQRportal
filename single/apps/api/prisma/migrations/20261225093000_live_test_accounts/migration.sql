-- Keep live test identities auditable without including them in staff rosters.
SET lock_timeout = '5s';
ALTER TABLE users ADD COLUMN "isTestAccount" BOOLEAN NOT NULL DEFAULT FALSE;
RESET lock_timeout;
