import { PrismaClient } from '@prisma/client';
import { expect, type Page } from '@playwright/test';
import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { prepareStaffFixture } from './prepare-staff-fixture.js';
import { gotoNamedPage } from './navigation.js';

/** Disposable fixtures only: use real MFA screens, never inject an application session. */
export async function signInStaff(page: Page) {
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const databaseUrl = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!email || !password || !databaseUrl) {
    throw new Error('Bootstrap credentials and a local fixture database are required');
  }
  const database = new URL(databaseUrl);
  const fixtureDatabaseHosts = [
    'hotelqrportal-postgres',
    'hotelqr-ci-postgres',
    'hotelqr-docs-postgres',
  ];
  if (
    process.env.NODE_ENV === 'production' ||
    !fixtureDatabaseHosts.includes(database.hostname) ||
    !/^\/hotelqr(?:_perf|_docs|_test)?$/.test(database.pathname)
  ) {
    throw new Error('Staff authentication helper refuses non-local fixture databases');
  }
  const staffBase = process.env.E2E_STAFF_BASE_URL ?? 'http://hotelqrportal-staff:3002';
  if (
    !['hotelqrportal-staff', 'hotelqr-ci-staff', 'hotelqr-docs-staff'].includes(
      new URL(staffBase).hostname,
    )
  ) {
    throw new Error('Staff authentication helper refuses non-local application hosts');
  }
  await prepareStaffFixture(databaseUrl, email);
  const emailInput = page.getByLabel('Email');
  await gotoNamedPage(page, `${staffBase}/login`, emailInput);
  await emailInput.fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('input[name="mfaCode"]')).toBeVisible();
  const enrollment = page.locator('.staff-auth-enrollment code');
  const code = (await enrollment.count())
    ? totp((await enrollment.textContent())!.trim())
    : await fixtureStaffMfaCode(databaseUrl, email);
  await page.locator('input[name="mfaCode"]').fill(code);
  await page
    .getByRole('button', { name: /^(Sign in|Confirm authenticator|Verify and sign in)$/ })
    .click();
  const recoveryConfirmation = page.getByRole('button', {
    name: 'I have stored these safely',
  });
  const welcome = page.getByRole('heading', {
    level: 1,
    name: /^(Hotel Operations Dashboard|Operations overview)$/,
  });
  // MFA enrollment renders recovery codes asynchronously after the confirm
  // response. Wait for either valid post-authentication state before deciding
  // whether the one-time acknowledgement is required.
  await expect(recoveryConfirmation.or(welcome)).toBeVisible({ timeout: 10_000 });
  if (await recoveryConfirmation.isVisible()) {
    const acknowledgement = page.getByRole('checkbox', {
      name: 'I have saved these recovery codes somewhere safe.',
    });
    if (await acknowledgement.isVisible()) await acknowledgement.check();
    await recoveryConfirmation.click();
  }
  await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
  await expect(welcome).toBeVisible({ timeout: 10_000 });
}

/** Read only the authenticator belonging to an explicitly disposable local fixture. */
export async function fixtureStaffMfaCode(databaseUrl: string, email: string): Promise<string> {
  const database = new URL(databaseUrl);
  if (
    process.env.NODE_ENV === 'production' ||
    !['hotelqrportal-postgres', 'hotelqr-ci-postgres', 'hotelqr-docs-postgres'].includes(
      database.hostname,
    ) ||
    !/^\/hotelqr(?:_perf|_docs|_test)?$/.test(database.pathname)
  )
    throw new Error('MFA helper refuses non-local fixture databases');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user?.mfaSecret) throw new Error('Fixture user has no enrolled authenticator');
    const [, version, iv, tag, ciphertext] = user.mfaSecret.split(':');
    if (version !== 'v1' || !iv || !tag || !ciphertext)
      throw new Error('Unsupported fixture MFA envelope');
    const key = process.env.MFA_ENCRYPTION_KEY
      ? Buffer.from(process.env.MFA_ENCRYPTION_KEY, 'base64')
      : createHash('sha256')
          .update('hotelqr-development-mfa-key-change-before-production')
          .digest();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const secret = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
    return totp(secret);
  } finally {
    await prisma.$disconnect();
  }
}

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret.replace(/=+$/, '').toUpperCase()) {
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error('Invalid fixture authenticator secret');
    bits += value.toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac('sha1', key).update(counter).digest();
  const offset = hash[hash.length - 1]! & 15;
  return ((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}

// Keep the two ten-design journeys below the ten-approvals-per-minute limit.
let lastDesignApproval = 0;
const approvalWindow = 60_000;
const designInterval = approvalWindow / 10 + 500;

// Staff approval sends a challenge and a response. Reserve eight requests for
// the kitchen and schedule tests, which share the hotel owner's test account.
export async function waitForStaffApprovalWindow() {
  const delay = lastDesignApproval + approvalWindow + 1500 - Date.now();
  if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
}

export async function fixtureActionCode(page: Page, pace = true) {
  const database = process.env.E2E_DATABASE_URL ?? process.env.DATABASE_URL;
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL;
  if (
    !database ||
    !email ||
    !/^hotelqr(?:portal|-ci|-docs)-(?:staff|owner)$/.test(new URL(page.url()).hostname)
  )
    throw new Error('Action approval requires the local test environment');
  if (pace) {
    const delay = lastDesignApproval + designInterval - Date.now();
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    lastDesignApproval = Date.now();
  }
  return fixtureStaffMfaCode(database, email);
}

/** Complete a real in-session approval only on a named, disposable test UI. */
export async function approveFixtureAction(page: Page) {
  const prompt = page.getByRole('dialog', { name: /^(Security check|Confirm your identity)$/ });
  await expect(prompt).toBeVisible({ timeout: 10000 });
  await prompt
    .getByRole('textbox', { name: 'Authenticator or recovery code' })
    .fill(await fixtureActionCode(page, new URL(page.url()).hostname.endsWith('-owner')));
  await prompt.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(prompt).toBeHidden();
}
