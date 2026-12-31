import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { PhoneEncryptionService } from '../privacy/phone-encryption.service.js';
import { CollectionsService } from '../payment/collections.service.js';
import { ReportMail } from '../reports/report-mail.js';
import { ReportCrypto } from '../reports/report-storage.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  criteria,
  order,
  key,
  site,
  info,
  search,
  reserve,
  status,
  attempt,
  settle,
} from './direct.js';
import { directPage } from './direct-page.js';
import { current } from './model.js';
import { lock } from './finance.js';

const ticket = z.strictObject({ secret: key });
const checkout = z.object({
  reference: z.string(),
  authorization_url: z.url().refine((s) => new URL(s).origin === 'https://checkout.paystack.com'),
});
type Message = {
  property_id: string;
  booking: string;
  revision: number;
  kind: string;
  attempts: number;
};
@Controller('api/v1/direct/:property')
export class DirectController {
  private busy = false;
  private timer?: NodeJS.Timeout;
  private mail: ReportMail;
  private log = new Logger(DirectController.name);
  constructor(
    private db: PrismaClient,
    private crypto: PhoneEncryptionService,
    private payments: CollectionsService,
    config: ConfigService,
  ) {
    this.mail = new ReportMail(db, new ReportCrypto(config), undefined, config);
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Referrer-Policy', 'no-referrer')
  page() {
    return directPage;
  }
  @Post('info')
  async info(@Param('property', ParseUUIDPipe) p: string) {
    return this.db.$transaction(async (tx) => info(await site(tx, p)));
  }
  @Throttle({ default: { limit: 40, ttl: 60000 } })
  @Post('search')
  async search(
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(criteria)) q: z.infer<typeof criteria>,
  ) {
    return this.db.$transaction(async (tx) => search(await site(tx, p), q), {
      isolationLevel: 'RepeatableRead',
    });
  }
  @Throttle({ default: { limit: 6, ttl: 60000 } })
  @Post('reserve')
  async reserve(
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(order)) q: z.infer<typeof order>,
  ) {
    await this.db.$transaction((tx) => reserve(tx, p, q, (s) => this.crypto.encrypt(s)));
    return status(this.db, p, q.secret);
  }
  @Post('status')
  async status(
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(ticket)) q: z.infer<typeof ticket>,
  ) {
    return status(this.db, p, q.secret);
  }
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('pay')
  async pay(
    @Param('property', ParseUUIDPipe) p: string,
    @Body(new ZodValidationPipe(ticket)) q: z.infer<typeof ticket>,
  ) {
    const a = await attempt(this.db, p, q.secret);
    if (a.url) return { url: a.url };
    const gw = await this.payments.folioGateway(p);
    if (!gw) throw new ServiceUnavailableException();
    const contact = JSON.parse(this.crypto.decrypt(a.contact)) as { email: string };
    // Mark the single attempt before network I/O. Ambiguous timeouts stay reconcilable.
    await this.db.$transaction(async (tx) => {
      await lock(tx, p);
      const latest = await attempt(tx, p, q.secret);
      current(!latest.started && (await site(tx, p)).live);
      await tx.$executeRaw`update direct_web set next_check=now()+interval '30 seconds' where property_id=${p} and gateway_ref=${a.ref}`;
    });
    const remote = checkout.parse(
      await gw.call('transaction/initialize', {
        amount: a.due,
        currency: 'NGN',
        reference: a.ref,
        email: contact.email,
      }),
    );
    current(remote.reference === a.ref);
    await this.db
      .$executeRaw`update direct_web set checkout_url=${remote.authorization_url} where property_id=${p} and gateway_ref=${a.ref} and payment='Pending'`;
    return { url: (await attempt(this.db, p, q.secret)).url };
  }
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 30000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const pending = await this.db.$queryRaw<{ property_id: string; gateway_ref: string }[]>`
 with batch as (select booking,property_id from direct_web where payment='Pending' and next_check<=now() order by next_check limit 10 for update skip locked)
 update direct_web w set next_check=now()+case when created>now()-interval '1 hour' then interval '1 minute' when created>now()-interval '1 day' then interval '1 hour' else interval '1 day' end
 from batch where w.booking=batch.booking and w.property_id=batch.property_id returning w.property_id,w.gateway_ref`;
      for (const { property_id: p, gateway_ref: ref } of pending) {
        try {
          const gw = await this.payments.folioGateway(p);
          if (!gw) continue;
          const verified = await gw.verify(ref);
          await this.db.$transaction((tx) => settle(tx, p, ref, verified));
        } catch {
          this.log.warn('Direct payment remains pending reconciliation.');
        }
      }
      await this.db
        .$executeRaw`update direct_messages set state='Review' where state='Sending' and updated<now()-interval '10 minutes'`;
      for (let i = 0; i < 12; i++) {
        const [m] = await this.db.$queryRaw<Message[]>`
 update direct_messages set state='Sending',attempts=attempts+1,updated=now() where ctid=(select ctid from direct_messages where state='Queued' and due<=now() order by due limit 1 for update skip locked) returning *`;
        if (!m) break;
        await this.deliver(m);
      }
    } catch {
      this.log.error('Direct booking reconciliation needs attention.');
    } finally {
      this.busy = false;
    }
  }
  async deliver(m: Message) {
    const { property_id: p, booking: b, revision: r, kind: k } = m;
    let state = 'Suppressed',
      provider: string | null = null;
    try {
      const [row] = await this.db.$queryRaw<
        {
          reference: string;
          contact: string;
          amount: number;
          arrival: string;
          departure: string;
          state: string;
          revision: number;
        }[]
      >`
 select h.reference,w.contact,w.received amount,h.arrival::text,h.departure::text,h.state,h.revision from direct_web w join hotel_bookings h on h.property_id=w.property_id and h.id=w.booking where w.property_id=${p} and w.booking=${b}`;
      const c = await site(this.db, p);
      if (
        c.settings.emailNotices &&
        (k === 'Receipt' ||
          (row.revision === r &&
            (k !== 'Reminder' || (row.state === 'Confirmed' && row.arrival > c.today))))
      ) {
        const channel = await this.db.reportEmailChannel.findUnique({ where: { propertyId: p } });
        if (!channel?.enabled || !channel.testedAt || channel.testedRevision !== channel.revision)
          throw Error();
        const { email } = JSON.parse(this.crypto.decrypt(row.contact)) as { email: string };
        const text =
          k === 'Receipt'
            ? 'Payment received · NGN ' + (row.amount / 100).toFixed(2)
            : row.state + ' · ' + row.arrival + ' to ' + row.departure;
        provider = await this.mail.send(
          channel,
          email,
          c.name + ' · ' + k,
          row.reference +
            '\n' +
            text +
            '\nContact reception for changes. Keep your access code private.',
          '<hotelqr-notification-' + b + '-' + r + '-' + k + '@hotelqr>',
        );
        state = 'Accepted';
      }
    } catch {
      state = m.attempts >= 3 ? 'Failed' : 'Queued';
    }
    await this.db
      .$executeRaw`update direct_messages set state=${state},provider_id=${provider},updated=now(),due=now()+interval '5 minutes' where property_id=${p} and booking=${b} and revision=${r} and kind=${k} and state='Sending'`;
  }
}
