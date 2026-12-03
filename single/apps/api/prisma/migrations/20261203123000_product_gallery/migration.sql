BEGIN;
ALTER TABLE "menu_items" ADD COLUMN "imageAlt" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "galleryPhotos" JSONB NOT NULL DEFAULT '[]', ADD COLUMN "imageFit" TEXT;
CREATE UNIQUE INDEX "product_images_menuItemId_sha256_key" ON "product_images"("menuItemId","sha256");
DROP INDEX "product_images_menuItemId_key";
COMMIT;
