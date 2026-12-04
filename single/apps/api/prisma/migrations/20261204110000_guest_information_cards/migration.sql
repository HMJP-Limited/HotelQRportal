ALTER TABLE "properties"
  ADD COLUMN "guestInformationCard" JSONB,
  ADD COLUMN "guestInformationRevision" INTEGER NOT NULL DEFAULT 0;

UPDATE "properties" SET "guestInformationCard" = '{
  "design":"signature_evergreen","title":"Guest information",
  "directoryHeading":"Hotel directory","noticeHeading":"House notices",
  "contacts":[
    {"label":"Reception","number":"101"},{"label":"Restaurant","number":"121"},
    {"label":"Lounge","number":"120"},{"label":"Pool Bar","number":"126"},
    {"label":"Security","number":"127"},{"label":"Manager’s Office","number":"170"},
    {"label":"Hotel WhatsApp","number":"+2349050313992"}],
  "notices":[
    {"text":"Smoking is not permitted in guest rooms or indoor areas."},
    {"text":"The designated outdoor smoking area is at the Pool Bar."},
    {"text":"Fee for smoking in a guest room","fee":{"amount":"100000","currency":"NGN"}}]
}'::jsonb WHERE id = 'c0749c90-226e-47fb-8cb7-d97ea02271f8';
