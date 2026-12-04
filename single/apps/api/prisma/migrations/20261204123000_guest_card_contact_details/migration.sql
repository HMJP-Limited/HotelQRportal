-- Update the original wording only, retaining the property's rates, numbers, order and custom entries.
WITH original AS (
  SELECT id, "guestInformationCard" AS card FROM properties
  WHERE id='c0749c90-226e-47fb-8cb7-d97ea02271f8' AND "guestInformationCard" IS NOT NULL
  FOR UPDATE
), revised AS (
  SELECT id, card || jsonb_build_object(
    'contacts', COALESCE((SELECT jsonb_agg(
      CASE WHEN entry->>'label'='Hotel WhatsApp' AND NOT entry ? 'kind'
        THEN entry || '{"kind":"whatsapp","label":"Message the hotel on WhatsApp"}'::jsonb
        WHEN entry->>'label' IN ('Reception','Security') AND NOT entry ? 'emphasized'
        THEN entry || '{"emphasized":true}'::jsonb ELSE entry END ORDER BY pos)
      FROM jsonb_array_elements(card->'contacts') WITH ORDINALITY AS c(entry,pos)), '[]'::jsonb),
    'notices', COALESCE((SELECT jsonb_agg(
      CASE entry->>'text'
        WHEN 'Smoking is not permitted in guest rooms or indoor areas.' THEN entry || '{"text":"No smoking in rooms or indoor areas"}'::jsonb
        WHEN 'The designated outdoor smoking area is at the Pool Bar.' THEN entry || '{"text":"Outdoor smoking area: Pool Bar"}'::jsonb
        WHEN 'Fee for smoking in a guest room' THEN entry || '{"text":"In-room smoking fee"}'::jsonb
        ELSE entry END ORDER BY pos)
      FROM jsonb_array_elements(card->'notices') WITH ORDINALITY AS n(entry,pos)), '[]'::jsonb)
  ) AS card FROM original
)
UPDATE properties p SET "guestInformationCard"=r.card, "guestInformationRevision"="guestInformationRevision"+1
FROM revised r WHERE p.id=r.id AND p."guestInformationCard" IS DISTINCT FROM r.card;
