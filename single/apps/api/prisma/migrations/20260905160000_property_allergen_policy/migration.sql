ALTER TABLE "properties"
  ADD COLUMN "allergenStandard" TEXT NOT NULL DEFAULT 'eu14',
  ADD COLUMN "allergenTags" TEXT[] NOT NULL DEFAULT ARRAY[
    'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
    'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'
  ]::TEXT[];

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_allergen_standard_check"
  CHECK ("allergenStandard" IN ('eu14', 'us9', 'custom'));

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_allergen_tags_nonempty_check"
  CHECK (cardinality("allergenTags") > 0);
