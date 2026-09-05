ALTER TABLE "role_assignments"
  ADD CONSTRAINT "role_assignments_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE;

CREATE INDEX "role_assignments_propertyId_role_idx" ON "role_assignments"("propertyId", "role");
