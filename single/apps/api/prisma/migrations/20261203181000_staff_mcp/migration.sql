-- CreateTable
CREATE TABLE "mcp_policies" (
    "propertyId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "mcp_policies_pkey" PRIMARY KEY ("propertyId")
);

-- CreateTable
CREATE TABLE "mcp_clients" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "redirects" TEXT[],
    "roles" TEXT[],
    "groups" TEXT[],
    "outletIds" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_grants" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "outletId" TEXT,
    "groups" TEXT[],
    "codeHash" TEXT,
    "challenge" TEXT NOT NULL,
    "redirect" TEXT NOT NULL,
    "codeUntil" TIMESTAMP(3) NOT NULL,
    "accessHash" TEXT,
    "accessUntil" TIMESTAMP(3),
    "refreshHash" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mcp_commands" (
    "id" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "digest" TEXT NOT NULL,
    "preview" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "result" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mcp_commands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mcp_clients_propertyId_idx" ON "mcp_clients"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_grants_codeHash_key" ON "mcp_grants"("codeHash");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_grants_accessHash_key" ON "mcp_grants"("accessHash");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_grants_refreshHash_key" ON "mcp_grants"("refreshHash");

-- CreateIndex
CREATE INDEX "mcp_grants_propertyId_userId_idx" ON "mcp_grants"("propertyId", "userId");

-- CreateIndex
CREATE INDEX "mcp_grants_expiresAt_idx" ON "mcp_grants"("expiresAt");

-- CreateIndex
CREATE INDEX "mcp_commands_propertyId_userId_status_idx" ON "mcp_commands"("propertyId", "userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "mcp_commands_grantId_key_key" ON "mcp_commands"("grantId", "key");

-- AddForeignKey
ALTER TABLE "mcp_grants" ADD CONSTRAINT "mcp_grants_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "mcp_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mcp_commands" ADD CONSTRAINT "mcp_commands_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "mcp_grants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
