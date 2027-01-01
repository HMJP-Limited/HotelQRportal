import { acceptPaidKitchen } from './paid-kitchen.js';
import { timedBill, orderClock } from '../finance/bill-balance.js';
import { outletRules } from './profiles.js';
import { printRule } from '@hotelqr/contracts';
import { documentData, documentInclude } from '../order/document-data.js';
import { documentOrder } from '../finance/order-financials.js';
import {
  internalOrderSignatures,
  customerPayments,
  receiptSettlement,
  transactionRows,
  receiptMoney,
} from '../order/receipt-pdf.js';
import { automatic, profiles, profile } from './profiles.js';
import type { PrintStyle } from '@hotelqr/contracts';
import { gatewayAuth } from './gateway-auth.js';
import { readRoutes, splitTickets, serviceStation } from './routes.js';
import { createHash } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { IntegrationConfigService } from '../integrations/integration-config.service.js';
import { correlationHeaders } from '../telemetry/correlation.js';

export const PRINTER_ADAPTER = Symbol('PRINTER_ADAPTER');

export interface PrinterAdapter {
  send(input: {
    propertyId?: string;
    printer?: string;
    endpoint: string;
    provider: string;
    credentialReference: string | null;
    idempotencyKey: string;
    payload: Buffer;
  }): Promise<void>;
}

export class HttpPrinterGatewayAdapter implements PrinterAdapter {
  constructor(private readonly fetcher: typeof fetch = fetch) {}

  async send(input: {
    propertyId?: string;
    printer?: string;
    endpoint: string;
    provider: string;
    credentialReference: string | null;
    idempotencyKey: string;
    payload: Buffer;
  }) {
    const response = await this.fetcher(input.endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/vnd.escpos',
        'x-hotelqr-printer-provider': input.provider,
        ...(input.printer ? { 'x-hotelqr-printer': input.printer } : {}),
        'x-idempotency-key': input.idempotencyKey,
        ...(input.credentialReference
          ? { 'x-hotelqr-credential-reference': input.credentialReference }
          : {}),
        ...gatewayAuth(
          input.propertyId,
          input.endpoint,
          'ticket',
          input.printer ?? '',
          input.idempotencyKey,
          input.payload,
        ),
        ...correlationHeaders(),
      },
      redirect: 'error',
      body: new Uint8Array(input.payload),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`Printer gateway returned HTTP ${response.status}`);
  }
}

interface TicketInput {
  zone?: string;
  financialLines?: string[];
  currency?: string;
  internal?: boolean;
  style?: PrintStyle;
  paper?: string;
  kind?: 'bot' | 'kot';
  department?: string;
  number: string;
  dailyNumber?: string | null;
  outletName: string;
  destination: string;
  placedAt: Date;
  paidAt?: Date | null;
  postedAt?: Date | null;
  clockState?: string;
  notes: string | null;
  items: {
    quantity: number;
    lineMinor?: number;
    name: string;
    modifiers: string[];
    allergens: string[];
    notes: string | null;
  }[];
}

@Injectable()
export class PrinterService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly integrations: IntegrationConfigService,
    private readonly audit: AuditService,
    @Optional()
    @Inject(PRINTER_ADAPTER)
    private readonly adapter: PrinterAdapter = new HttpPrinterGatewayAdapter(),
  ) {}

  async enqueueOrder(orderId: string) {
    const existing = await this.prisma.printJob.findUnique({ where: { orderId } });
    if (existing) return existing;
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        ...documentInclude,
        payments: { ...documentInclude.payments, where: timedBill.payments.where },
        outlet: true,
        property: {
          select: {
            taxConfig: true,
            allergensEnabled: true,
            timeZone: true,
            receiptPrintPaper: true,
          },
        },
        room: true,
        table: true,
        items: {
          include: {
            outletMenuItem: {
              include: {
                menuItem: { include: { modifierGroups: { include: { options: true } } } },
              },
            },
          },
        },
      },
    });
    if (
      !order ||
      order.isSynthetic ||
      !['accepted', 'preparing'].includes(order.status) ||
      (order.releaseAt && order.releaseAt > new Date())
    ) {
      return { skipped: true } as const;
    }
    // A routed order prints from the receiving queue. Keep independent service requests here.
    if (
      (
        await this.prisma.$queryRaw<
          unknown[]
        >`select 1 from prep_tickets where order_id=${orderId} limit 1`
      ).length
    ) {
      order.items = order.items.filter((i) => serviceStation(i.menuItemSnapshot));
      if (!order.items.length) return { skipped: true } as const;
    }
    const config = await this.integrations.get(order.propertyId);
    if (
      config.printerProvider === 'none' ||
      !config.printerEndpoint ||
      !['epson_escpos', 'star_escpos'].includes(config.printerProvider)
    ) {
      return { skipped: true } as const;
    }
    const settings = await profiles(this.prisma, order.propertyId);
    const enabled = automatic(settings);
    const rules = outletRules(settings, order.outletId);
    const kitchen = printRule(rules, 'kot', 'automatic'),
      bar = printRule(rules, 'bot', 'automatic');
    const groups = splitTickets(
      order.items.filter(
        (i) =>
          serviceStation(i.menuItemSnapshot) ||
          (i.outletMenuItem.kitchenStation === 'bar'
            ? bar
              ? bar.copies > 0
              : enabled.bar
            : kitchen
              ? kitchen.copies > 0
              : enabled.kitchen),
      ),
      readRoutes(order.outlet.printRoutes),
    );
    if (!groups.length) {
      // Record deliberately suppressed orders so re-enabling a station cannot replay them.
      if (splitTickets(order.items, readRoutes(order.outlet.printRoutes)).length) {
        const payload = Buffer.alloc(0);
        await this.prisma.printJob.upsert({
          where: { orderId },
          update: {},
          create: {
            orderId,
            propertyId: order.propertyId,
            outletId: order.outletId,
            provider: config.printerProvider,
            endpoint: config.printerEndpoint,
            payload,
            payloadHash: createHash('sha256').update(payload).digest('hex'),
            status: 'suppressed',
            deliveries: [],
          },
        });
      }
      return { skipped: true } as const;
    }
    const financialLines: string[] = [];
    if (
      groups.some(({ lines }) =>
        lines.some(
          (i) => i.outletMenuItem.kitchenStation !== 'bar' && !serviceStation(i.menuItemSnapshot),
        ),
      )
    ) {
      const bill = await documentOrder(this.prisma, order);
      const tax = object(order.property.taxConfig);
      const rate = tax.vatRate ?? tax.rate;
      const context = documentData(
        bill,
        order.property.timeZone,
        typeof rate === 'string' || typeof rate === 'number' ? rate : 0.075,
      );
      context.kind = 'kot';
      const totals = {
        itemsSubtotal: String(bill.subtotalMinor),
        ofWhichVat: String(bill.taxMinor),
        serviceCharge: String(bill.serviceChargeMinor),
        gratuity: String(bill.tipMinor ?? 0),
        total: String(bill.totalMinor),
      };
      transactionRows(
        totals,
        bill.currency,
        context,
        receiptSettlement(totals.total, context, bill.currency, bill.status),
        customerPayments(context),
        (label, value) => financialLines.push(label + ' ' + value),
        () => financialLines.push(''),
        (label) => financialLines.push(label),
      );
    }
    const tickets = groups.map(({ printer, lines }) => {
      const first = lines[0]!;
      const kind = first.outletMenuItem.kitchenStation === 'bar' ? 'bot' : 'kot';
      const override = serviceStation(first.menuItemSnapshot)
        ? undefined
        : kind === 'bot'
          ? bar
          : kitchen;
      const style = profile(settings, kind);
      return {
        printer: override?.gateway ?? printer,
        payload: renderEscPosTicket({
          zone: order.property?.timeZone,
          currency: order.currency,
          financialLines:
            lines.length < order.items.length
              ? ['Order totals include other stations.', ...financialLines]
              : financialLines,
          internal: order.paymentMethod === 'owner_internal',
          paper: order.property?.receiptPrintPaper,
          style: { ...style, copies: override?.copies ?? style.copies },
          department: serviceStation(lines[0]!.menuItemSnapshot),
          kind: lines[0]!.outletMenuItem.kitchenStation === 'bar' ? 'bot' : 'kot',
          number: order.number,
          dailyNumber: order.dailyNumber,
          outletName: localized(order.outlet.nameI18n),
          destination: order.room
            ? `Room ${order.room.number}`
            : order.table
              ? `Table ${order.table.label}`
              : 'Counter / guest pickup',
          placedAt: order.placedAt,
          ...(order.payments ? orderClock(order) : {}),
          notes: order.notes,
          items: lines.map((item) => {
            const snapshot = object(item.menuItemSnapshot);
            const options = item.outletMenuItem.menuItem.modifierGroups.flatMap(
              (group) => group.options,
            );
            return {
              quantity: item.quantity,
              lineMinor: item.linePriceMinor,
              name: text(snapshot.name) || text(snapshot.baseName) || 'Menu item',
              modifiers: array(snapshot.modifierDescriptions).length
                ? array(snapshot.modifierDescriptions).filter(
                    (m): m is string => typeof m === 'string',
                  )
                : array(snapshot.modifiers)
                    .map((entry) => {
                      if (typeof entry === 'string') return entry;
                      const selected = object(entry);
                      const option = options.find(
                        (candidate) => candidate.id === selected.optionId,
                      );
                      return option ? localized(option.nameI18n) : '';
                    })
                    .filter(Boolean),
              allergens:
                order.property?.allergensEnabled === false
                  ? []
                  : array(snapshot.allergenTags).filter(
                      (entry): entry is string => typeof entry === 'string',
                    ),
              notes: text(snapshot.notes) || null,
            };
          }),
        }),
      };
    });
    const payload = tickets[0]!.payload;
    const deliveries = tickets.map((t) => ({
      printer: t.printer,
      bytes: t.payload.toString('base64'),
      sent: false,
    }));
    return this.prisma.printJob.upsert({
      where: { orderId },
      update: {},
      create: {
        deliveries,
        propertyId: order.propertyId,
        outletId: order.outletId,
        orderId,
        provider: config.printerProvider,
        endpoint: config.printerEndpoint,
        payload,
        payloadHash: createHash('sha256').update(payload).digest('hex'),
      },
    });
  }

  async acceptPayments(notify?: (outlet: string, id: string) => void, limit = 100) {
    await acceptPaidKitchen(this.prisma, limit, notify);
  }

  async enqueueEligible(limit = 100, notify?: (outlet: string, id: string) => void) {
    await this.acceptPayments(notify, limit);
    const orders = await this.prisma.order.findMany({
      where: {
        status: { in: ['accepted', 'preparing'] },
        acceptedAt: { gte: new Date(Date.now() - 600_000) },
        isSynthetic: false,
        OR: [{ releaseAt: null }, { releaseAt: { lte: new Date() } }],
        printJob: null,
        // Disabled outlets must not occupy the entire worker batch.
        property: {
          integrationConfig: {
            printerProvider: { in: ['star_escpos', 'epson_escpos'] },
            printerEndpoint: { not: null },
          },
        },
        outlet: {
          OR: [
            { printRoutes: { equals: Prisma.DbNull } },
            { printRoutes: { path: ['enabled'], equals: true } },
          ],
        },
      },
      select: { id: true },
      orderBy: { placedAt: 'asc' },
      take: limit,
    });
    let queued = 0;
    for (const order of orders) {
      const result = await this.enqueueOrder(order.id);
      if (!('skipped' in result)) queued += 1;
    }
    return queued;
  }

  async hasPendingPrint() {
    return !!(await this.prisma.printJob.findFirst({
      where: {
        status: 'pending',
        attempts: { lt: 5 },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
      },
      select: { id: true },
    }));
  }

  async dispatchPending(limit = 100) {
    // A worker can stop after sending and before recording the gateway acknowledgement.
    // Keep an ambiguous delivery visible for manual verification before another print.
    await this.prisma.printJob.updateMany({
      where: { status: 'printing', updatedAt: { lt: new Date(Date.now() - 5 * 60_000) } },
      data: {
        status: 'dlq',
        lastError: 'Printer acknowledgement lost. Check the physical ticket before retrying.',
        nextAttemptAt: null,
      },
    });
    const jobs = await this.prisma.printJob.findMany({
      where: {
        status: { in: ['pending', 'failed'] },
        OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }],
        attempts: { lt: 5 },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    let printed = 0;
    let failed = 0;
    for (const job of jobs) {
      const result = await this.dispatch(job.id);
      if (result.status === 'printed') printed += 1;
      else failed += 1;
    }
    return { checked: jobs.length, printed, failed };
  }

  async retry(orderId: string, actorId: string) {
    const job = await this.prisma.printJob.findUnique({ where: { orderId } });
    if (!job) return this.enqueueOrder(orderId);
    if (!['failed', 'dlq'].includes(job.status)) return job;
    await this.prisma.printJob.updateMany({
      where: { id: job.id, status: job.status, attempts: job.attempts, updatedAt: job.updatedAt },
      data: { status: 'pending', attempts: 0, nextAttemptAt: null, lastError: null },
    });
    await this.audit.log({
      actorId,
      actorType: 'staff',
      propertyId: job.propertyId,
      action: 'printer.job_retried',
      targetType: 'order',
      targetId: orderId,
    });
    return this.prisma.printJob.findUniqueOrThrow({ where: { id: job.id } });
  }

  private async dispatch(jobId: string) {
    const current = await this.prisma.printJob.findUniqueOrThrow({ where: { id: jobId } });
    if (!['pending', 'failed'].includes(current.status)) return current;
    const attempts = current.attempts + 1;
    const claimed = await this.prisma.printJob.updateMany({
      where: { id: jobId, status: current.status, attempts: current.attempts },
      data: { status: 'printing', attempts, lastError: null, nextAttemptAt: null },
    });
    if (claimed.count !== 1)
      return this.prisma.printJob.findUniqueOrThrow({ where: { id: jobId } });
    try {
      const config = await this.integrations.get(current.propertyId);
      const deliveries = (current.deliveries as
        { printer: string; bytes: string; sent: boolean }[] | null) ?? [
        { printer: '', bytes: current.payload.toString('base64'), sent: false },
      ];
      for (const [index, d] of deliveries.entries()) {
        if (d.sent) continue;
        const bytes = Buffer.from(d.bytes, 'base64');
        await this.adapter.send({
          propertyId: current.propertyId,
          printer: d.printer,
          endpoint: current.endpoint,
          provider: current.provider,
          credentialReference: config.printerCredentialsRef,
          idempotencyKey:
            index === 0
              ? `print:${current.id}:${current.payloadHash}`
              : `print:${current.id}:${index}:${createHash('sha256').update(bytes).digest('hex')}`,
          payload: bytes,
        });
        d.sent = true;
        await this.prisma.printJob.update({ where: { id: jobId }, data: { deliveries } });
      }
      return this.prisma.printJob.update({
        where: { id: current.id },
        data: { status: 'printed', printedAt: new Date() },
      });
    } catch (error) {
      const terminal = attempts >= 5;
      return this.prisma.printJob.update({
        where: { id: current.id },
        data: {
          status: terminal ? 'dlq' : 'failed',
          lastError: error instanceof Error ? error.message.slice(0, 500) : 'Printer unavailable',
          nextAttemptAt: terminal
            ? null
            : new Date(Date.now() + Math.min(60, 2 ** attempts) * 1_000),
        },
      });
    }
  }
}

export function renderEscPosTicket(ticket: TicketInput) {
  const { style } = ticket;
  const short = (at: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      timeZone: ticket.zone ?? 'UTC',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(at);
  const columns = (style?.paper ?? ticket.paper) === '58mm' ? 32 : 42;
  const lines = [
    ticket.department
      ? ticket.department.toUpperCase() + ' SERVICE TICKET'
      : ticket.kind === 'bot'
        ? 'BAR ORDER TICKET (BOT)'
        : 'KITCHEN ORDER TICKET (KOT)',
    ticket.outletName,
    `ORDER #${ticket.number}`,
    ...(ticket.dailyNumber ? [`Record ID: ${ticket.dailyNumber}`] : []),
    ticket.destination,
    'Order time: ' + short(ticket.placedAt),
    'Paid time: ' +
      (ticket.paidAt
        ? short(ticket.paidAt)
        : ticket.postedAt
          ? 'Room posting'
          : (ticket.clockState ?? 'Unavailable')),
    ...(ticket.clockState === 'Partial' ? ['Partial payment'] : []),
    ...(ticket.postedAt ? ['Room post: ' + short(ticket.postedAt)] : []),
    'QTY  ' +
      ticket.items.reduce((n, i) => n + i.quantity, 0) +
      '   /   ' +
      (ticket.department ? 'SERVICE' : ticket.kind === 'bot' ? 'DRINKS' : 'PREPARATION'),
    '-'.repeat(columns),
    ...ticket.items.flatMap((item) => [
      `${item.quantity} x ${item.name}`,
      ...(ticket.kind === 'kot' && !ticket.department && item.lineMinor != null
        ? ['  ' + receiptMoney(String(item.lineMinor), ticket.currency ?? 'NGN')]
        : []),
      ...item.modifiers.map((modifier) => `  + ${modifier}`),
      ...(item.allergens.length
        ? [`!! ALLERGENS: ${item.allergens.join(', ').toUpperCase()} !!`]
        : []),
      ...(item.notes ? [`  SPECIAL: ${item.notes}`] : []),
    ]),
    ...(ticket.kind === 'kot' &&
    !ticket.department &&
    ticket.items.every((i) => i.lineMinor != null)
      ? (ticket.financialLines ?? [
          '-'.repeat(columns),
          'TICKET TOTAL NGN ' +
            (ticket.items.reduce((n, i) => n + i.lineMinor!, 0) / 100).toFixed(2),
        ])
      : []),
    ...(ticket.notes ? ['-'.repeat(columns), `SPECIAL: ${ticket.notes}`] : []),
  ].flatMap((line) => wrap(sanitize(line), columns));
  if (ticket.internal) {
    const border = '+' + '-'.repeat(columns - 2) + '+';
    const blank = '|' + ' '.repeat(columns - 2) + '|';
    for (const label of internalOrderSignatures) lines.push(label, border, blank, blank, border);
  }
  if (ticket.kind === 'kot' && !ticket.department)
    for (const line of [
      'KITCHEN COPY - NOT A RECEIPT',
      'I certify that I checked the prepared items, quantities, changes and allergy instructions against this order before handover.',
      'Kitchen staff: ______________',
      'Signature: __________________',
      'Date / time: ________________',
    ])
      lines.push('', ...wrap(line, columns));
  if (style?.footer) lines.push(...wrap(sanitize(style.footer), columns));
  lines.push('', '');
  const body = Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]),
    Buffer.from(`${lines.slice(0, 2).join('\n')}\n`, 'utf8'),
    Buffer.from([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]),
    Buffer.from([
      0x1b,
      0x33,
      style?.spacing === 'relaxed' ? 42 : style?.spacing === 'tight' ? 26 : 32,
      0x1d,
      0x21,
      style?.font === 'large' ? 1 : 0,
    ]),
    Buffer.from(`${lines.slice(2).join('\n')}\n`, 'utf8'),
    Buffer.from([0x1d, 0x56, 0x41, 0x03]),
  ]);
  return Buffer.concat(Array(style?.copies ?? 1).fill(body));
}

function sanitize(value: string) {
  return [...value]
    .map((character) =>
      character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? ' ' : character,
    )
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function wrap(value: string, width: number): string[] {
  if (!value) return [''];
  const output: string[] = [];
  let remaining = value;
  while (remaining.length > width) {
    const split = remaining.lastIndexOf(' ', width);
    const at = split > 0 ? split : width;
    output.push(remaining.slice(0, at));
    remaining = remaining.slice(at).trimStart();
  }
  output.push(remaining);
  return output;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function localized(value: unknown) {
  const names = object(value);
  const fallback = Object.values(names).find((entry): entry is string => typeof entry === 'string');
  return text(names.en) || fallback || 'Kitchen';
}
