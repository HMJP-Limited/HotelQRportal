CREATE TABLE staff_workspace_themes (
  staff_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme text NOT NULL CHECK (theme IN ('accounts','stores'))
);
