CREATE TABLE "property_email_templates" (
    "propertyId" TEXT NOT NULL,
    "design" TEXT NOT NULL DEFAULT 'signature',
    "welcomeVersion" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "property_email_templates_pkey" PRIMARY KEY ("propertyId"),
    CONSTRAINT "property_email_templates_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
