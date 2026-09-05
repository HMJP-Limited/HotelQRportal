ALTER TABLE "properties"
  ADD CONSTRAINT "properties_allergen_tags_known_check"
  CHECK (
    "allergenTags" <@ ARRAY[
      'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
      'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
      'wheat'
    ]::TEXT[]
  );

ALTER TABLE "properties"
  ADD CONSTRAINT "properties_allergen_preset_check"
  CHECK (
    "allergenStandard" = 'custom'
    OR (
      "allergenStandard" = 'eu14'
      AND "allergenTags" @> ARRAY[
        'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
        'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'
      ]::TEXT[]
      AND "allergenTags" <@ ARRAY[
        'gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soybeans', 'milk',
        'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'
      ]::TEXT[]
    )
    OR (
      "allergenStandard" = 'us9'
      AND "allergenTags" @> ARRAY[
        'milk', 'eggs', 'fish', 'crustaceans', 'tree_nuts', 'peanuts', 'wheat',
        'soybeans', 'sesame'
      ]::TEXT[]
      AND "allergenTags" <@ ARRAY[
        'milk', 'eggs', 'fish', 'crustaceans', 'tree_nuts', 'peanuts', 'wheat',
        'soybeans', 'sesame'
      ]::TEXT[]
    )
  );
