/**
 * One-shot migration runner — holds a Postgres advisory lock, applies migrations, exits.
 * Never run from an application container's entrypoint — see `NFR-DESIGN-007` (`12` §3.10)
 * and `11-deployment.md` §4.5.
 *
 * Usage: node dist/migrate.js
 */
import { PrismaClient } from '@prisma/client';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

function runPrismaMigrate(schemaPath: string): Promise<void> {
  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve('prisma');

  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [prismaCli, 'migrate', 'deploy', '--schema', schemaPath],
      { stdio: 'inherit', env: process.env },
    );
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`prisma migrate deploy exited with code ${code}`));
    });
  });
}

async function main() {
  const prisma = new PrismaClient();

  try {
    await prisma.$connect();
    const lockAcquired = await prisma.$queryRaw<{ locked: boolean }[]>`
      SELECT pg_try_advisory_lock(72733) AS locked
    `;

    if (!lockAcquired[0]?.locked) {
      console.error('migrate: another process holds the advisory lock — aborting');
      process.exit(1);
    }

    const workspaceSchema = resolve(process.cwd(), 'apps/api/prisma/schema.prisma');
    const packageSchema = resolve(process.cwd(), 'prisma/schema.prisma');
    const schemaPath =
      process.env.PRISMA_SCHEMA_PATH ??
      (existsSync(workspaceSchema) ? workspaceSchema : packageSchema);

    console.log(`migrate: advisory lock acquired, applying ${schemaPath}...`);
    await runPrismaMigrate(schemaPath);
    console.log('migrate: migrations applied successfully');
  } catch (err) {
    console.error('migrate: failed', err);
    process.exit(1);
  } finally {
    await prisma.$executeRaw`SELECT pg_advisory_unlock(72733)`.catch(() => undefined);
    await prisma.$disconnect();
  }
}

void main();
