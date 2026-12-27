import { createHash } from 'node:crypto';
import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { maskNotificationRecipient } from '../notification/notification-ledger.service.js';
import type { ToolContext } from './tools.js';

export const invitationTools = [
  'prepare_staff_invitation',
  'prepare_staff_invitation_resend',
  'prepare_staff_invitation_reissue',
  'prepare_staff_invitation_correct',
  'prepare_staff_invitation_delete',
];
export const approvalPage = z
  .object({
    after: z.uuid().optional(),
    limit: z.int().min(1).max(50).default(20),
  })
  .strict();
export const invitationPage = approvalPage.extend({
  status: z.enum(['pending', 'expired', 'revoked', 'activated', 'all']).default('pending'),
  search: z.string().trim().min(1).max(120).optional(),
  role: z.string().trim().min(1).max(60).optional(),
  outletId: z.uuid().optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});

export function approvalUrl(property: string, id: string) {
  return new URL(
    '/access/staff-mcp?property=' + property + '&invitation=' + id,
    process.env.SUPERADMIN_PUBLIC_ORIGIN,
  ).href;
}

export async function approvals(c: ToolContext, { after, limit }: z.output<typeof approvalPage>) {
  const where = {
    propertyId: c.property,
    grantId: c.access.grant.id,
    userId: c.actor.id,
    tool: { in: invitationTools },
    status: 'pending',
    expiresAt: { gt: new Date() },
    grant: { revokedAt: null, expiresAt: { gt: new Date() }, client: { enabled: true } },
  };
  const [total, rows] = await Promise.all([
    c.db.mcpCommand.count({ where }),
    c.db.mcpCommand.findMany({
      where: { ...where, id: { gt: after } },
      orderBy: { id: 'asc' },
      take: limit + 1,
      select: { id: true, createdAt: true, expiresAt: true, preview: true },
    }),
  ]);
  return {
    total,
    items: rows.slice(0, limit).map(({ id, preview, createdAt, expiresAt }) => {
      const { name, email, role, outlet, operation } = preview as Record<string, string>;
      return {
        commandId: id,
        operation: operation ?? 'invite',
        name,
        email: maskNotificationRecipient(email),
        role,
        outlet,
        createdAt,
        expiresAt,
        status: 'awaiting_approval',
        confirmationUrl: approvalUrl(c.property, id),
      };
    }),
    nextCursor: rows.length > limit ? rows[limit - 1].id : null,
  };
}

const credential = {
  id: true,
  createdAt: true,
  expiresAt: true,
  consumedAt: true,
  revokedAt: true,
};
const hash = (email: string) =>
  createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
// Early SMTP records stored only a masked label. Require a unique issue and a
// unique attempt within a quarter second. This remains evidence, never proof.
const maskedWindowMs = 250;
type MailRow = {
  recipientLabel: string;
  dedupKey: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  recipientAddressHash: string | null;
};
export function mailEvidence(
  rows: MailRow[],
  token: { id: string; createdAt: Date },
  email: string,
  previous?: Date,
  nearbyIssues: Date[] = [],
) {
  const key = 'system:staff.invitation:' + token.id;
  const exact = rows.find((r) => r.dedupKey === key);
  // Before explicit correlation, accept only a unique matching attempt immediately after issue.
  const since = token.createdAt.getTime();
  const addressHash = hash(email);
  const label = maskNotificationRecipient(email);
  // An email correction can leave a linked delivery for the old recipient.
  if (exact?.recipientAddressHash && exact.recipientAddressHash !== addressHash)
    return { status: 'unknown', evidence: 'previous_address', updatedAt: null };
  const legacy = rows.filter(
    (r) =>
      !r.dedupKey.startsWith('system:staff.invitation:') &&
      (r.recipientAddressHash === addressHash ||
        (r.recipientAddressHash === null &&
          r.recipientLabel === label &&
          r.createdAt.getTime() < since + maskedWindowMs &&
          nearbyIssues.filter(
            (at) => at <= r.createdAt && r.createdAt.getTime() - at.getTime() < maskedWindowMs,
          ).length === 1)) &&
      r.createdAt.getTime() >= since &&
      r.createdAt.getTime() < since + 120000,
  );
  const match =
    exact ??
    (legacy.length === 1 && (!previous || since - previous.getTime() > 120000)
      ? legacy[0]
      : undefined);
  return {
    status: match?.status ?? 'unknown',
    evidence: exact
      ? 'linked'
      : !match
        ? 'unavailable'
        : match.recipientAddressHash
          ? 'legacy_time_match'
          : 'legacy_masked_time_match',
    updatedAt: match?.updatedAt ?? null,
  };
}

export async function invitations(
  c: ToolContext,
  q: z.output<typeof invitationPage>,
  staffId?: string,
) {
  const now = new Date();
  const assignment = { propertyId: c.property, role: q.role, outletId: q.outletId };
  const issued = { purpose: 'invite' };
  const unused = { ...issued, consumedAt: null, revokedAt: null };
  const where: Prisma.UserWhereInput = {
    isTestAccount: false,
    propertyId: c.property,
    id: staffId ?? { gt: q.after },
    invitedAt: {
      not: null,
      gte: q.from ? new Date(q.from) : undefined,
      lte: q.to ? new Date(q.to) : undefined,
    },
    AND: [
      { OR: [{ staffDirectoryPropertyId: null }, { staffDirectoryPropertyId: c.property }] },
      ...(q.search
        ? [
            {
              OR: [
                { name: { contains: q.search, mode: 'insensitive' as const } },
                { email: { contains: q.search, mode: 'insensitive' as const } },
              ],
            },
          ]
        : []),
    ],
    roleAssignments: {
      none: { propertyId: { not: c.property } },
      some: q.role || q.outletId ? assignment : undefined,
    },
    ...(q.status === 'activated'
      ? { activatedAt: { not: null } }
      : q.status === 'all'
        ? {}
        : {
            status: 'invited',
            activatedAt: null,
            credentialTokens:
              q.status === 'revoked'
                ? { none: unused, some: { ...issued, revokedAt: { not: null } } }
                : {
                    some: {
                      ...unused,
                      expiresAt: q.status === 'expired' ? { lte: now } : { gt: now },
                    },
                  },
          }),
  };
  const [total, records] = await Promise.all([
    c.db.user.count({ where }),
    c.db.user.findMany({
      where,
      take: q.limit + 1,
      orderBy: { id: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        invitedAt: true,
        activatedAt: true,
        roleAssignments: {
          where: { propertyId: c.property },
          select: { role: true, outletId: true },
        },
        credentialTokens: {
          where: issued,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: credential,
          take: 2,
        },
      },
    }),
  ]);
  const rows = records.slice(0, q.limit);
  const ids = rows.flatMap((u) =>
    u.roleAssignments.flatMap((a) => (a.outletId ? [a.outletId] : [])),
  );
  const filters: Prisma.NotificationDeliveryWhereInput[] = rows.flatMap((u) => {
    const t = u.credentialTokens[0];
    return t
      ? [
          { dedupKey: 'system:staff.invitation:' + t.id },
          {
            recipientAddressHash: null,
            recipientLabel: maskNotificationRecipient(u.email),
            createdAt: { gte: t.createdAt, lt: new Date(t.createdAt.getTime() + maskedWindowMs) },
          },
          {
            recipientAddressHash: hash(u.email),
            createdAt: { gte: t.createdAt, lt: new Date(t.createdAt.getTime() + 120000) },
          },
        ]
      : [];
  });
  const [outlets, mail] = await Promise.all([
    ids.length
      ? c.db.outlet.findMany({
          where: { propertyId: c.property, id: { in: ids } },
          select: { id: true, nameI18n: true },
        })
      : [],
    filters.length
      ? c.db.notificationDelivery.findMany({
          where: {
            propertyId: c.property,
            channel: 'email',
            event: 'staff.invitation',
            OR: filters,
          },
          select: {
            dedupKey: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            recipientAddressHash: true,
            recipientLabel: true,
          },
        })
      : [],
  ]);
  // Search beyond this page so that simultaneous invitations cannot share evidence.
  const legacyAttempts = mail.filter((m) => !m.recipientAddressHash);
  const nearbyIssues = legacyAttempts.length
    ? await c.db.staffCredentialToken.findMany({
        where: {
          purpose: 'invite',
          user: { propertyId: c.property },
          OR: legacyAttempts.map((m) => ({
            createdAt: { gt: new Date(m.createdAt.getTime() - maskedWindowMs), lte: m.createdAt },
          })),
        },
        select: { createdAt: true },
      })
    : [];
  const issueTimes = nearbyIssues.map((t) => t.createdAt);
  const items = rows.map((u) => {
    const [t, previous] = u.credentialTokens;
    return {
      staffId: u.id,
      name: u.name,
      email: maskNotificationRecipient(u.email),
      accountStatus: u.status,
      assignments: u.roleAssignments.map((a) => ({
        ...a,
        outlet: a.outletId
          ? (outlets.find((o) => o.id === a.outletId)?.nameI18n ?? 'Unknown')
          : 'Entire property',
      })),
      invitedAt: u.invitedAt,
      activatedAt: u.activatedAt,
      expiresAt: t?.expiresAt ?? null,
      status: u.activatedAt
        ? 'activated'
        : !t
          ? 'unknown'
          : t.consumedAt
            ? 'consumed'
            : t.revokedAt
              ? 'revoked'
              : t.expiresAt <= now
                ? 'expired'
                : u.status === 'invited'
                  ? 'awaiting_activation'
                  : 'inactive',
      emailDelivery: t
        ? mailEvidence(mail, t, u.email, previous?.createdAt, issueTimes)
        : { status: 'unknown', evidence: 'unavailable' },
    };
  });
  if (staffId && !items.length) throw new NotFoundException('Invitation unavailable');
  return {
    total,
    items,
    nextCursor: records.length > q.limit ? rows[q.limit - 1].id : null,
    asOf: now,
  };
}

// A limited, non-identifying snapshot for older clients with a cached tool list.
export async function invitationSummary(c: ToolContext) {
  const [proposals, pending, history] = await Promise.all([
    approvals(c, { limit: 10 }),
    invitations(c, { limit: 25, status: 'pending' }),
    invitations(c, { limit: 25, status: 'all' }),
  ]);
  const summary = (page: typeof pending) => ({
    total: page.total,
    items: page.items.map(
      ({ staffId, accountStatus, status, emailDelivery, expiresAt, activatedAt, invitedAt }) => ({
        ...(accountStatus === 'invited' &&
        (status === 'awaiting_activation' || status === 'revoked') &&
        invitedAt &&
        process.env.SUPERADMIN_PUBLIC_ORIGIN
          ? {
              [status === 'revoked' ? 'reissueReviewUrl' : 'resendReviewUrl']: new URL(
                '/access/staff?property=' +
                  c.property +
                  (status === 'revoked' ? '&reissue=' : '&resend=') +
                  staffId +
                  '&issued=' +
                  invitedAt.getTime(),
                process.env.SUPERADMIN_PUBLIC_ORIGIN,
              ).href,
            }
          : {}),
        staffId,
        status,
        emailDelivery,
        expiresAt,
        activatedAt,
      }),
    ),
    nextCursor: page.nextCursor,
  });
  return {
    awaitingApproval: proposals.total,
    awaitingActivation: summary(pending),
    pendingProposals: proposals.items.map(({ commandId, expiresAt, status }) => ({
      commandId,
      expiresAt,
      status,
    })),
    sample: summary(history),
  };
}
