import {
  Controller,
  Post,
  Req,
  Param,
  ParseUUIDPipe,
  Headers,
  ForbiddenException,
  Logger,
  type RawBodyRequest,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { PrismaClient } from '@prisma/client';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { lock } from './finance.js';
import { requireThat } from './model.js';
import { authenticate, channel, message, receive, processEvent, issue } from './channel.js';
import { pull, ack, compare, publish } from './channel-feed.js';

@Controller('api/v1/channels')
export class ChannelController {
  private timer?: NodeJS.Timeout;
  private busy = false;
  private log = new Logger(ChannelController.name);
  constructor(
    private db: PrismaClient,
    private crypto: PhoneEncryptionService,
  ) {}
  @Post(':property')
  async exchange(
    @Param('property', ParseUUIDPipe) p: string,
    @Req() req: RawBodyRequest<FastifyRequest>,
    @Headers('x-channel-time') stamp: string,
    @Headers('x-channel-signature') signature: string,
  ) {
    const raw = req.rawBody;
    if (!raw || raw.length > 128000 || !stamp || !signature) throw new ForbiddenException();
    const [key] = await this.db.$queryRaw<
      { envelope: string; version: number }[]
    >`select envelope,version from channel_keys where property_id=${p}`;
    if (!key) throw new ForbiddenException();
    authenticate(this.crypto.decrypt(key.envelope), p, raw, stamp, signature);
    const parsed = message.safeParse(req.body);
    requireThat(parsed.success, 'Invalid channel message');
    const { partner, hotel, data } = parsed.data;
    const result = await this.db.$transaction(
      async (tx) => {
        await lock(tx, p);
        const c = await channel(tx, p);
        const [valid] = await tx.$queryRaw<
          unknown[]
        >`select 1 from channel_keys where property_id=${p} and version=${key.version}`;
        if (!valid || partner !== c.q.partnerCode || hotel !== c.q.partnerHotel)
          throw new ForbiddenException();
        if (!c.q.enabled) return { stop: true };
        if (data.action === 'pull') return pull(c);
        if (data.action === 'ack') return ack(c, data.sequence);
        if (data.action === 'compare') return compare(c, data);
        return { event: data.event, state: await receive(c, data) };
      },
      { timeout: 15000 },
    );
    if ('event' in result && ['Received', 'Waiting'].includes(result.state)) {
      const state = await this.db.$transaction((tx) =>
        processEvent(tx, p, partner + '/' + hotel, result.event),
      );
      return { event: result.event, state };
    }
    return result;
  }
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 15000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const enabled = await this.db.$queryRaw<
        { p: string; provider: string }[]
      >`select property_id p, concat((data->>'json')::jsonb->>'partnerCode','/',(data->>'json')::jsonb->>'partnerHotel') provider from hotel_controls where kind='GuestPolicy' and code='external-bookings' and (data->>'json')::jsonb->>'enabled'='true'`;
      for (const { p, provider } of enabled) {
        const due = await this.db.$queryRaw<
          { provider: string; event: string }[]
        >`select i.provider,i.event from channel_inbox i left join channel_links l using(property_id,provider,external_id) where i.property_id=${p} and i.provider=${provider} and (i.state='Received' or (i.state='Waiting' and i.revision<=coalesce(l.revision,0)+1)) order by received limit 30`;
        for (const e of due) {
          try {
            await this.db.$transaction((tx) => processEvent(tx, p, e.provider, e.event));
          } catch {
            await this.db.$transaction(async (tx) => {
              await lock(tx, p);
              const c = await channel(tx, p);
              if (c.provider === e.provider && c.q.enabled)
                await issue(c, 'Processing failure', e.event);
            });
          }
        }
        await this.db.$transaction((tx) => publish(tx, p), { timeout: 30000 });
      }
    } catch {
      this.log.error('External booking synchronisation failed. Check the channel queue.');
    } finally {
      this.busy = false;
    }
  }
}
