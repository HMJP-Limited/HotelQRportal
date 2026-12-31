import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { StaffUserData } from '../common/decorators/request.decorators.js';

const sessionRoutes = new Set([
  '/api/v1/auth/mfa/step-up',
  '/api/v1/auth/session/activity',
  '/api/v1/auth/logout',
]);
export function requiresActionProof(method: string, path: string, query?: Record<string, unknown>) {
  if (method === 'OPTIONS') return false;
  if (method === 'POST' && sessionRoutes.has(path)) return false;
  if (method !== 'GET' && method !== 'HEAD') return true;
  return (
    /\/(?:export|download|credentials|secrets|reveal|backup|print|vault|recovery-codes)(?:[/.]|$)|\.(?:pdf|xlsx|csv|zip)$/i.test(
      path,
    ) ||
    ['pdf', 'xlsx', 'csv', 'zip', 'print'].includes(
      String(query?.format ?? query?.issue ?? '').toLowerCase(),
    ) ||
    query?.export !== undefined
  );
}
export type Proof = { sub: string; type?: string; fid?: string; jti?: string; exp: number };
// Only the actor instance authenticated by this request can consume the proof.
const verifiedActions = new WeakSet<StaffUserData>();
export const hasActionProof = (actor: StaffUserData) => verifiedActions.has(actor);
export function consumeAdminAction(actor: StaffUserData) {
  return verifiedActions.delete(actor);
}
export async function verifyAdminAction(
  db: Prisma.TransactionClient,
  actor: StaffUserData,
  raw: unknown,
  verify: (token: string) => Proof,
) {
  const required = () =>
    new ForbiddenException({
      error: {
        code: 'STEP_UP_REQUIRED',
        message: 'Verify this action with a fresh MFA code.',
      },
    });
  if (typeof raw !== 'string' || !actor.familyId) throw required();
  let proof: Proof;
  try {
    proof = verify(raw);
  } catch {
    throw required();
  }
  if (
    proof.type !== 'step_up' ||
    proof.sub !== actor.id ||
    proof.fid !== actor.familyId ||
    !proof.jti ||
    !Number.isFinite(proof.exp) ||
    proof.exp * 1000 <= Date.now()
  )
    throw required();
  // A unique database key prevents concurrent requests or different replicas reusing the same proof.
  await db.$executeRaw`DELETE FROM super_admin_action_proofs WHERE expires_at < now() - interval '1 hour'`;
  const used =
    await db.$executeRaw`INSERT INTO super_admin_action_proofs(id,expires_at) VALUES(${proof.jti}::uuid,${new Date(proof.exp * 1000)}) ON CONFLICT DO NOTHING`;
  if (used !== 1) throw required();
  verifiedActions.add(actor);
}
