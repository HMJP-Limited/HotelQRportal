ALTER TABLE "mcp_grants" ADD COLUMN "oauthClientId" TEXT;

-- Bootstrap read-only ChatGPT access only for hotels that enabled MCP and have
-- never configured a client. Keep existing permissions and revocations intact.
INSERT INTO "mcp_clients" ("id","propertyId","name","redirects","roles","groups","outletIds")
SELECT gen_random_uuid()::text, p."propertyId", 'ChatGPT',
       ARRAY['https://chatgpt.com/connector_platform_oauth_redirect'],
       ARRAY['group_admin','property_admin','manager','kitchen','bar','runner','waiter','front_desk'],
       ARRAY['identity','orders'], ARRAY[]::text[]
FROM "mcp_policies" p
WHERE p.enabled AND NOT EXISTS (
  SELECT 1 FROM "mcp_clients" c WHERE c."propertyId" = p."propertyId"
);
