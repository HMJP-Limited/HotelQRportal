import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type IntegrationSecret } from '@prisma/client';
import { z } from 'zod';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { ReportCrypto } from './report-storage.js';
import { ReportsService } from './reports.service.js';
import { tokenHash } from './report-mail.js';
import type { NativeEmailEvent } from './report-provider-events.js';

const service = 'brevo-smtp-tracking';
const pageSize = 500;
const unavailable = 'Brevo delivery data is temporarily unavailable. Try again later.';
const stale = () =>
  new ConflictException('Tracking settings changed. Refresh the page and try again.');
const where = (propertyId: string) => ({ propertyId_service: { propertyId, service } });
const day = 86_400_000;
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
type State = {
  apiKey: string;
  login: string;
  lastSync: string | null;
  error: string | null;
  startDate: string;
  offset: number;
};
export const trackingInput = z
  .object({
    revision: z.number().int().nonnegative(),
    apiKey: z
      .string()
      .trim()
      .min(10)
      .max(4096)
      .regex(/^[!-~]+$/),
  })
  .strict();

async function queryBrevo(key: string, path: string) {
  try {
    const result = await fetch('https://api.brevo.com/v3/' + path, {
      method: 'GET',
      headers: { accept: 'application/json', 'api-key': key },
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (result.status === 401 || result.status === 403)
      throw new BadRequestException(
        'Brevo denied access. Check the API key, allowed IPs and permission to read account and transactional events.',
      );
    if (!result.ok) throw Error();
    return await result.json();
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new ServiceUnavailableException(unavailable);
  }
}

const eventSchema = z.object({
  messageId: z.string().max(512),
  email: z.string().max(320),
  event: z.string(),
  date: z.string(),
});
const pageSchema = z.object({ events: z.array(z.unknown()).max(pageSize).default([]) });
function receipt(raw: unknown): NativeEmailEvent | null {
  const parsed = eventSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { messageId, email, event, date } = parsed.data;
  const ref = messageId.trim().replace(/^<|>$/g, '');
  if (!ref || /[<>\s]/.test(ref) || !email || !Number.isFinite(Date.parse(date))) return null;
  let status: NativeEmailEvent['status'];
  const kind = event.toLowerCase().replace(/[ _-]/g, '');
  switch (kind) {
    case 'delivered':
      status = 'delivered';
      break;
    case 'hardbounce':
    case 'hardbounces':
    case 'invalid':
    case 'invalidemail':
      status = 'bounced';
      break;
    case 'spam':
    case 'complaint':
      status = 'complained';
      break;
    case 'deferred':
    case 'blocked':
    case 'error':
    case 'softbounce':
    case 'softbounces':
      status = 'failed';
      break;
    default:
      return null; // opens and clicks are not delivery confirmations
  }
  return {
    eventId: 'brevo-smtp:' + tokenHash(JSON.stringify([ref, status, date])),
    smtpDetail:
      kind === 'deferred'
        ? 'deferred'
        : kind === 'blocked'
          ? 'blocked'
          : kind.startsWith('softbounce')
            ? 'soft bounce'
            : undefined,
    providerMessageId: ref,
    status,
    recipientAddressHash: tokenHash(email.trim().toLowerCase()),
  };
}

@Injectable()
export class BrevoTracking {
  constructor(
    private readonly reports: ReportsService,
    private readonly crypto: ReportCrypto,
  ) {}
  private get db() {
    return this.reports.db;
  }
  private decode(row: IntegrationSecret): State {
    return JSON.parse(this.crypto.decrypt(row.ciphertext, service + ':' + row.propertyId)) as State;
  }
  private encode(propertyId: string, state: State) {
    return this.crypto.encrypt(JSON.stringify(state), service + ':' + propertyId);
  }
  private async login(propertyId: string) {
    const row = await this.db.reportEmailChannel.findUnique({
      where: { propertyId },
      select: { provider: true, host: true, username: true },
    });
    return row?.provider === 'smtp' && row.host.toLowerCase() === 'smtp-relay.brevo.com'
      ? row.username.trim().toLowerCase()
      : '';
  }
  async ready(propertyId: string, now = Date.now()) {
    const row = await this.db.integrationSecret.findUnique({ where: where(propertyId) });
    if (!row) return false;
    const state = this.decode(row);
    const age = now - Date.parse(state.lastSync ?? '');
    return (
      !!state.login &&
      !state.error &&
      age >= 0 &&
      age <= 900000 &&
      state.login === (await this.login(propertyId))
    );
  }
  async view(actor: StaffUserData, propertyId: string) {
    await this.reports.permissions.owner(actor, propertyId);
    const row = await this.db.integrationSecret.findUnique({ where: where(propertyId) });
    if (!row) return { configured: false, revision: 0 };
    const state = this.decode(row);
    return {
      configured: true,
      revision: row.revision,
      connected: state.login === (await this.login(propertyId)),
      lastSync: state.lastSync,
      error: state.error,
      more: state.offset > 0,
    };
  }
  async configure(actor: StaffUserData, propertyId: string, revision: number, apiKey?: string) {
    await this.reports.permissions.owner(actor, propertyId);
    const current = await this.db.integrationSecret.findUnique({ where: where(propertyId) });
    if ((current?.revision ?? 0) !== revision) throw stale();
    let state: State | undefined;
    if (apiKey) {
      const login = await this.login(propertyId);
      if (!login) throw new BadRequestException('Save the Brevo SMTP relay and username first.');
      const account = await queryBrevo(apiKey, 'account');
      const username = z
        .object({ relay: z.object({ data: z.object({ userName: z.string() }) }) })
        .safeParse(account).data?.relay.data.userName;
      if (typeof username !== 'string' || username.trim().toLowerCase() !== login)
        throw new BadRequestException('This API key does not match the saved Brevo SMTP login.');
      const probe = await queryBrevo(apiKey, 'smtp/statistics/events?days=1&limit=1');
      if (!pageSchema.safeParse(probe).success) throw new ServiceUnavailableException(unavailable);
      state = {
        apiKey,
        login,
        lastSync: null,
        error: null,
        startDate: isoDay(Date.now() - 89 * day),
        offset: 0,
      };
    }
    try {
      await this.db.$transaction(async (tx) => {
        if (state) {
          const ciphertext = this.encode(propertyId, state);
          if (!current)
            await tx.integrationSecret.create({ data: { propertyId, service, ciphertext } });
          else if (
            !(
              await tx.integrationSecret.updateMany({
                where: { propertyId, service, revision },
                data: { ciphertext, revision: { increment: 1 } },
              })
            ).count
          )
            throw stale();
        } else if (
          !(await tx.integrationSecret.deleteMany({ where: { propertyId, service, revision } }))
            .count
        )
          throw stale();
        await tx.auditLog.create({
          data: {
            propertyId,
            actorId: actor.id,
            actorType: 'staff',
            targetType: 'report_email_channel',
            targetId: propertyId,
            action: state ? 'brevo_tracking.connected' : 'brevo_tracking.removed',
          },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw stale();
      throw error;
    }
    return { configured: Boolean(state) };
  }
  async properties() {
    return this.db.integrationSecret.findMany({ where: { service }, select: { propertyId: true } });
  }
  async sync(propertyId: string, actor?: StaffUserData) {
    if (actor) await this.reports.permissions.owner(actor, propertyId);
    const row = await this.db.integrationSecret.findUnique({ where: where(propertyId) });
    if (!row) throw stale();
    const state = this.decode(row);
    if (state.login !== (await this.login(propertyId))) {
      if (actor)
        throw new ConflictException('The SMTP connection changed. Verify the tracking key again.');
      return;
    }
    // Check the newest events first. Resume a long backfill on subsequent ticks.
    const now = Date.now(),
      startDate = [state.startDate, isoDay(now - 89 * day)].sort()[1]!;
    try {
      const params = new URLSearchParams({
        startDate,
        endDate: isoDay(now),
        limit: String(pageSize),
        sort: 'desc',
      });
      const read = async (offset: number) => {
        const data = await queryBrevo(
          state.apiKey,
          'smtp/statistics/events?' + params + '&offset=' + offset,
        );
        return pageSchema.parse(data).events;
      };
      const first = await read(0);
      const offset = first.length === pageSize ? state.offset : 0;
      const page = offset ? await read(offset) : first;
      const current = await this.db.integrationSecret.findUnique({
        where: where(propertyId),
        select: { ciphertext: true },
      });
      if (current?.ciphertext !== row.ciphertext || state.login !== (await this.login(propertyId)))
        throw stale();
      const events = (offset ? [...first, ...page] : first)
        .map(receipt)
        .filter((e): e is NativeEmailEvent => !!e);
      await this.apply(propertyId, events);
      state.lastSync = new Date(now).toISOString();
      state.offset = page.length === pageSize ? offset + pageSize : 0;
      state.startDate = state.offset ? startDate : isoDay(now - day);
      state.error = null;
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      state.error = error instanceof BadRequestException ? error.message : unavailable;
    }
    const saved = await this.db.integrationSecret.updateMany({
      where: { propertyId, service, ciphertext: row.ciphertext },
      data: { ciphertext: this.encode(propertyId, state) },
    });
    if (!saved.count) throw stale();
    return { lastSync: state.lastSync, error: state.error, more: state.offset > 0 };
  }
  private async apply(propertyId: string, events: NativeEmailEvent[]) {
    if (!events.length) return;
    // SMTP can generate its own Message-ID (for example for verification emails).
    // Match the stored ID exactly, allowing only optional RFC angle brackets.
    const ids = events.flatMap(({ providerMessageId: id }) => [id, '<' + id + '>']);
    const filter = { propertyId, channel: 'email', provider: 'smtp' };
    const select = { id: true, status: true, providerMessageId: true, recipientAddressHash: true };
    const [notifications, reports] = await Promise.all([
      this.db.notificationDelivery.findMany({
        where: { ...filter, providerMessageId: { in: ids } },
        select,
      }),
      this.db.reportDelivery.findMany({
        where: {
          ...filter,
          OR: [
            { providerMessageId: { in: ids } },
            { providerMessageId: null, messageId: { in: ids } },
          ],
        },
        select: { ...select, messageId: true },
      }),
    ]);
    const rows = new Map<string, (typeof notifications)[number] | null>();
    for (const row of [...notifications, ...reports]) {
      const stored = row.providerMessageId ?? ('messageId' in row ? row.messageId : null);
      if (typeof stored !== 'string') continue;
      const id = stored.replace(/^<|>$/g, '');
      rows.set(id, rows.has(id) ? null : row);
    }
    for (const event of events) {
      const row = rows.get(event.providerMessageId);
      if (
        !row ||
        (row.recipientAddressHash && row.recipientAddressHash !== event.recipientAddressHash)
      )
        continue;
      if (
        !['accepted', 'unknown'].includes(row.status) &&
        !(row.status === 'delivered' && ['bounced', 'complained'].includes(event.status))
      )
        continue;
      if (event.smtpDetail === 'deferred') {
        // The provider owns retries. Keep the row eligible for a final receipt.
        const where = {
          propertyId,
          id: row.id,
          status: { in: ['accepted', 'unknown'] },
          provider: 'smtp',
        };
        const data = { lastError: 'Brevo deferred delivery' };
        const match = {
          ...where,
          OR: [{ lastError: null }, { lastError: { not: data.lastError } }],
        };
        if ('messageId' in row) await this.db.reportDelivery.updateMany({ where: match, data });
        else await this.db.notificationDelivery.updateMany({ where: match, data });
        continue;
      }
      await this.reports.applyEmailEvent(propertyId, 'smtp', { ...event, deliveryId: row.id });
      row.status = event.status;
    }
  }
}
