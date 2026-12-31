import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ReceiptPrintingService } from './receipt-printing.service.js';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { PrintManagementController } from './print-management.js';
import { OutletRulesSchema } from '@hotelqr/contracts';

const prisma = new PrismaClient();
const service = new ReceiptPrintingService(prisma);
let propertyId: string, foreignId: string, siblingId: string;
let actor: StaffUserData;

describe.sequential('receipt settings persistence and isolation', () => {
  it('requires step up, enforces property, detects stale saves and audits outlet settings', async () => {
    const ruleOwner = { ...actor, id: randomUUID() };
    const control = new PrintManagementController(prisma, service, {
      verifyStepUp: (s: string) => s === 'fresh',
    } as never);
    const { id: outletId } = await prisma.outlet.create({
      data: { propertyId, nameI18n: { en: 'Inner' }, type: 'bar' },
    });
    const rules = OutletRulesSchema.parse([
      { kind: 'merged', event: 'automatic', copies: 2, printer: 'Inner', gateway: null },
    ]);
    const input = { outletId, rules, revision: 0 };
    await expect(control.rules(propertyId, { ...ruleOwner, roles: [] })).rejects.toThrow();
    await expect(control.updateRules(propertyId, ruleOwner, undefined, input)).rejects.toThrow();
    await expect(control.updateRules(siblingId, ruleOwner, 'fresh', input)).rejects.toThrow();
    const saved = await control.updateRules(propertyId, ruleOwner, 'fresh', input);
    expect(saved.outlets).toContainEqual({ id: outletId, name: 'Inner', revision: 1, rules });
    await expect(control.updateRules(propertyId, ruleOwner, 'fresh', input)).rejects.toThrow(
      /changed/,
    );
    expect(
      (
        await control.updateRules(propertyId, ruleOwner, 'fresh', {
          ...input,
          revision: 1,
          rules: [],
        })
      ).outlets[0]?.rules,
    ).toEqual([]);
    expect(
      await prisma.auditLog.count({
        where: { propertyId, targetId: outletId, action: 'admin.print_rules.updated' },
      }),
    ).toBe(2);
  });
  beforeAll(async () => {
    const groupId = randomUUID();
    const hotel = await prisma.property.create({
      data: {
        name: 'Receipt settings test',
        groupId,
        branding: { brandKit: { displayName: 'Receipt Hotel' } },
      },
    });
    const foreign = await prisma.property.create({ data: { name: 'Foreign receipt hotel' } });
    const sibling = await prisma.property.create({
      data: { name: 'Group receipt hotel', groupId },
    });
    propertyId = hotel.id;
    foreignId = foreign.id;
    siblingId = sibling.id;
    actor = {
      id: randomUUID(),
      email: 'receipt-owner@example.invalid',
      name: 'Receipt owner',
      propertyId,
      roles: [{ role: 'group_admin', propertyId }],
    };
  });
  afterAll(async () => {
    // The test database is disposable; immutable audit records remain until it is removed.
    await prisma.$disconnect();
  });
  it('defaults to the existing A4 format without changing other print settings', async () => {
    expect(await service.read(propertyId, actor)).toEqual({
      propertyId,
      design: 'classic',
      paper: 'a4',
      thermalMarginMm: 3,
      revision: 0,
    });
    const property = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    expect(property.qrCardDesign).toBe('signature_evergreen');
    expect(property.qrCardDesignRevision).toBe(0);
  });
  it('allows same-group owner scope but denies foreign and ordinary staff scope', async () => {
    expect((await service.read(siblingId, actor)).propertyId).toBe(siblingId);
    await expect(service.read(foreignId, actor)).rejects.toMatchObject({ status: 403 });
    for (const roles of [
      [{ role: 'group_admin', propertyId, outletId: randomUUID() }],
      [{ role: 'property_admin', propertyId }],
    ])
      await expect(service.read(propertyId, { ...actor, roles })).rejects.toMatchObject({
        status: 403,
      });
  });
  it('lets exactly one concurrent editor save and creates exactly one matching audit record', async () => {
    const before = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    const values = [
      {
        design: 'ledger' as const,
        paper: '58mm' as const,
        thermalMarginMm: 2,
        expectedRevision: 0,
      },
      {
        design: 'heritage' as const,
        paper: '76mm' as const,
        thermalMarginMm: 4,
        expectedRevision: 0,
      },
    ];
    const attempts = await Promise.allSettled(
      values.map((value) => service.update(propertyId, value, actor)),
    );
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const rejected = attempts.find(
      (attempt) => attempt.status === 'rejected',
    ) as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409 });
    const current = await new ReceiptPrintingService(prisma).read(propertyId, actor);
    expect(current.revision).toBe(1);
    const audits = await prisma.auditLog.findMany({
      where: { actorId: actor.id, action: 'admin.receipt.printing.updated' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.after).toEqual(current);
    const after = await prisma.property.findUniqueOrThrow({ where: { id: propertyId } });
    expect(after.qrCardDesign).toBe(before.qrCardDesign);
    expect(after.qrCardDesignRevision).toBe(before.qrCardDesignRevision);
    expect(after.branding).toEqual(before.branding);
    expect(after.staffPortalTheme).toBe(before.staffPortalTheme);
    expect(
      (await prisma.property.findUniqueOrThrow({ where: { id: foreignId } })).receiptPrintRevision,
    ).toBe(0);
  });
  it('does not duplicate audit history on no-op saves and rejects stale revisions', async () => {
    const current = await service.read(propertyId, actor);
    const input = {
      design: current.design,
      paper: current.paper,
      thermalMarginMm: current.thermalMarginMm,
      expectedRevision: current.revision,
    };
    expect(await service.update(propertyId, input, actor)).toEqual(current);
    await expect(
      service.update(propertyId, { ...input, expectedRevision: 0 }, actor),
    ).rejects.toMatchObject({ status: 409 });
    expect(await prisma.auditLog.count({ where: { actorId: actor.id } })).toBe(1);
  });
  it('keeps state unchanged while previewing another design/paper and does not create financial records', async () => {
    const before = await service.read(propertyId, actor);
    const orders = await prisma.order.count({ where: { propertyId } });
    const output = await service.preview(
      propertyId,
      { design: 'minimal', paper: 'a5', thermalMarginMm: 3 },
      actor,
    );
    expect(Buffer.from(output.bytes.subarray(0, 5)).toString()).toBe('%PDF-');
    expect(output.fileName).toBe('hotelqr-receipt-minimal-a5-sample.pdf');
    expect(await service.read(propertyId, actor)).toEqual(before);
    expect(await prisma.order.count({ where: { propertyId } })).toBe(orders);
    expect(await prisma.auditLog.count({ where: { actorId: actor.id } })).toBe(1);
  });
});

describe('rule validation', () => {
  it('rejects ambiguous routes, duplicate events and unsafe destinations', () => {
    const r = { kind: 'sales', event: 'manual', copies: 2, printer: 'Inner bar', gateway: null };
    expect(OutletRulesSchema.safeParse([r, r]).success).toBe(false);
    for (const delta of [
      { printer: 'Print to PDF' },
      { printer: '\\\\server\\queue' },
      { gateway: 'kitchen' },
      { copies: 4 },
      { copies: 0 },
      { kind: 'summary', event: 'automatic' },
    ])
      expect(OutletRulesSchema.safeParse([{ ...r, ...delta }]).success).toBe(false);
  });
});
