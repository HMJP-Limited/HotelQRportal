import { BadRequestException, Body, Controller, Header, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaClient } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
export function supplierLink() {
  const origin = new URL(process.env.STAFF_PUBLIC_ORIGIN || '');
  if (origin.protocol !== 'https:') throw Error('Configure the HTTPS staff portal');
  const token = randomBytes(32).toString('base64url');
  return { hash: digest(token), href: origin.origin + '/login#supplier=' + token };
}
const schema = z
  .object({
    token: z.string().regex(/^[\w-]{43}$/),
    action: z.enum(['read', 'submit']),
    image: z
      .string()
      .min(20)
      .max(350000)
      .regex(/^\/9j\/[a-zA-Z0-9+/=]+$/)
      .optional(),
    cost: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,2})?$/)
      .optional(),
    prices: z
      .array(z.string().regex(/^\d{1,7}(\.\d{1,2})?$/))
      .min(1)
      .max(20)
      .optional(),
    date: z.string().date().optional(),
    reference: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[\p{L}\p{N} ._/#-]+$/u)
      .optional(),
  })
  .strict();
@Controller('api/v1/staff/sku/vendor')
export class SupplierReplyController {
  constructor(private db: PrismaClient) {}
  @Post('reply')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async reply(@Body() body: unknown) {
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('Check the reference, date and amount');
    const { token, action, cost, prices, date, reference } = parsed.data;
    return this.db.$transaction(async (tx) => {
      const [j] = await tx.$queryRaw<
        {
          id: string;
          channel: string;
          number: string;
          item: string;
          source: string;
          property_id: string;
          author: string;
          data: Record<string, string>;
          supplier: string;
          name: string;
          hotel: string;
          currency: string;
          today: string;
        }[]
      >`select a.id,a.channel,d.number::text,d.item,d.source,d.property_id,d.author,d.data,s.id supplier,s.name,h.name hotel,h."baseCurrency" currency,(now() at time zone h."timeZone")::date::text today from store_portal25 a join store_documents d on d.id=a.document and d.property_id=a.property_id join suppliers s on s.id=a.supplier and s."propertyId"=d.property_id and s.status='active' join properties h on h.id=d.property_id where a.digest=${digest(token)} and a.answered is null and a.expires>now() and a.state in ('Sent','Check delivery') and ((a.channel='quote' and d.kind in ('Tender','InviteBids') and d.state='Closed') or (a.channel='order' and d.kind='Order' and d.state='Ordered' and d.data->>'expectedDate' is null and d.data->>'supplier'=s.id)) for update of d,a`;
      if (!j)
        throw new BadRequestException('Link expired, answered or withdrawn. Contact purchasing.');
      const quote = j.channel === 'quote';
      const items: { name: string; sku: string; qty: number; item: string }[] | null =
        quote && j.data.basket ? JSON.parse(j.data.basket) : null;
      if (action === 'read')
        return {
          hotel: j.hotel,
          supplier: j.name,
          channel: j.channel,
          currency: j.currency,
          today: j.today,
          ref: 'ST-' + j.number,
          items: items?.map(({ name, qty }) => ({ name, qty })),
          summary: items
            ? 'Enter a unit price for every product'
            : quote
              ? j.data.goods + ' × ' + j.data.qty
              : j.data.lines,
        };
      if (
        !date ||
        date < j.today ||
        !reference ||
        (items
          ? !!cost || prices?.length !== items.length || prices.some((n) => Number(n) <= 0)
          : !!prices || (quote ? !cost || Number(cost) <= 0 : cost !== undefined))
      )
        throw new BadRequestException('Enter a current date, reference and the requested price');
      const response = { date, reference, cost, prices, image: parsed.data.image };
      if (items && prices) {
        for (const [index, line] of items.entries()) {
          await tx.$executeRaw`insert into store_documents(id,property_id,kind,state,item,source,author,data) values(${randomUUID()},${j.property_id},'Quote','Closed',${line.item},${j.source},${j.author},${JSON.stringify({ supplier: j.supplier, item: line.item, cost: prices[index], due: date, note: 'Supplier response ST-' + j.number + ' · ' + reference, reply: j.id })}::jsonb)`;
        }
      } else if (quote) {
        const id = randomUUID();
        await tx.$executeRaw`insert into store_documents(id,property_id,kind,state,item,source,author,data) values(${id},${j.property_id},'Quote','Closed',${j.item},${j.source},${j.author},${JSON.stringify({ supplier: j.supplier, item: j.item, cost, due: date, note: 'Supplier response ST-' + j.number + ' · ' + reference, reply: j.id })}::jsonb)`;
      } else
        await tx.$executeRaw`update store_documents set revision=revision+1,updated=now(),data=data||${JSON.stringify({ expectedDate: date, supplierReference: reference, reply: j.id })}::jsonb where id=(select document from store_portal25 where id=${j.id})`;
      await tx.$executeRaw`update store_portal25 set digest=null,answered=now(),state='Answered',response=${JSON.stringify(response)}::jsonb where id=${j.id}`;
      return { ok: true };
    });
  }
}
