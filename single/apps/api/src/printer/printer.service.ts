import { gatewayAuth } from './gateway-auth.js';
import { readRoutes, splitTickets } from './routes.js';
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
  kind?: 'bot' | 'kot';
  number: string;
  outletName: string;
  destination: string;
  placedAt: Date;
  notes: string | null;
  items: {
    quantity: number;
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
        outlet: true,
        property: { select: { allergensEnabled: true } },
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
      order.status !== 'placed' ||
      (order.releaseAt && order.releaseAt > new Date())
    ) {
      return { skipped: true } as const;
    }
    const config = await this.integrations.get(order.propertyId);
    if (
      config.printerProvider === 'none' ||
      !config.printerEndpoint ||
      !['epson_escpos', 'star_escpos'].includes(config.printerProvider)
    ) {
      return { skipped: true } as const;
    }
    const groups = splitTickets(order.items, readRoutes(order.outlet.printRoutes));
    if (!groups.length) return { skipped: true } as const;
    const tickets = groups.map(({ printer, lines }) => ({
      printer,
      payload: renderEscPosTicket({
        kind: lines[0]!.outletMenuItem.kitchenStation === 'bar' ? 'bot' : 'kot',
        number: order.number,
        outletName: localized(order.outlet.nameI18n),
        destination: order.room
          ? `Room ${order.room.number}`
          : order.table
            ? `Table ${order.table.label}`
            : 'Counter / guest pickup',
        placedAt: order.placedAt,
        notes: order.notes,
        items: lines.map((item) => {
          const snapshot = object(item.menuItemSnapshot);
          const options = item.outletMenuItem.menuItem.modifierGroups.flatMap(
            (group) => group.options,
          );
          return {
            quantity: item.quantity,
            name: text(snapshot.name) || text(snapshot.baseName) || 'Menu item',
            modifiers: array(snapshot.modifierDescriptions).length
              ? array(snapshot.modifierDescriptions).filter(
                  (m): m is string => typeof m === 'string',
                )
              : array(snapshot.modifiers)
                  .map((entry) => {
                    if (typeof entry === 'string') return entry;
                    const selected = object(entry);
                    const option = options.find((candidate) => candidate.id === selected.optionId);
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
    }));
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

  async enqueueEligible(limit = 100) {
    const orders = await this.prisma.order.findMany({
      where: {
        status: 'placed',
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
  const lines = [
    ticket.kind === 'bot' ? 'BAR ORDER TICKET (BOT)' : 'KITCHEN ORDER TICKET (KOT)',
    ticket.outletName,
    `ORDER #${ticket.number}`,
    ticket.destination,
    ticket.placedAt.toISOString(),
    '-'.repeat(42),
    ...ticket.items.flatMap((item) => [
      `${item.quantity} x ${item.name}`,
      ...item.modifiers.map((modifier) => `  + ${modifier}`),
      ...(item.allergens.length
        ? [`!! ALLERGENS: ${item.allergens.join(', ').toUpperCase()} !!`]
        : []),
      ...(item.notes ? [`  SPECIAL: ${item.notes}`] : []),
    ]),
    ...(ticket.notes ? ['-'.repeat(42), `SPECIAL: ${ticket.notes}`] : []),
    '',
    '',
  ].flatMap((line) => wrap(sanitize(line), 42));
  return Buffer.concat([
    Buffer.from([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01]),
    Buffer.from(`${lines.slice(0, 2).join('\n')}\n`, 'utf8'),
    Buffer.from([0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00]),
    Buffer.from(`${lines.slice(2).join('\n')}\n`, 'utf8'),
    Buffer.from([0x1d, 0x56, 0x41, 0x03]),
  ]);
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
