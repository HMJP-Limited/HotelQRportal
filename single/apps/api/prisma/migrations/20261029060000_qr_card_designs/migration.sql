CREATE TYPE "QrCardDesign" AS ENUM ('signature_evergreen', 'ivory_editorial', 'midnight_brass', 'sage_retreat', 'poolside_azure');
ALTER TABLE "properties"
  ADD COLUMN "qrCardDesign" "QrCardDesign" NOT NULL DEFAULT 'signature_evergreen',
  ADD COLUMN "qrCardDesignRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "properties" ADD CONSTRAINT "properties_qr_design_revision_nonnegative" CHECK ("qrCardDesignRevision" >= 0);
