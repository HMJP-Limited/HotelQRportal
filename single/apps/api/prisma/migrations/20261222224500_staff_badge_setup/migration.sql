-- A staff member can choose a PIN before an administrator issues their first card.
-- A null verifier means badge access is paused pending email setup.
CREATE TABLE staff_badge_pins (
  "userId" text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  "pinHash" text,
  "changedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE staff_badge_barcodes (
  "badgeId" text PRIMARY KEY REFERENCES staff_badges(id) ON DELETE CASCADE,
  digest text NOT NULL UNIQUE
);
