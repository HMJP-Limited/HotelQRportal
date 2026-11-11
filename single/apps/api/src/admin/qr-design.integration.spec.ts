import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import {
  QR_CARD_DESIGNS,
  QrExportQuerySchema,
  QrPdfQuerySchema,
  UpdateQrDesignSchema,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { QrDesignService } from './qr-design.service.js';
import { AdminPropertyService, AdminQrService } from './admin.services.js';
import { BrandingConfigSchema } from '@hotelqr/contracts';

const prisma = new PrismaClient();
const service = new QrDesignService(prisma);
const config = new ConfigService({
  nodeEnv: 'production',
  qr: { signingSecret: randomUUID() + randomUUID() },
  hotel: { guestOrigin: 'https://order.test.invalid' },
});
let propertyId: string, foreignId: string, outletId: string, tokenId: string;
let actor: StaffUserData;
let printedUrl: string;

describe.sequential(
  'QR designs: property persistence, authorization, concurrency and exports',
  () => {
    beforeAll(async () => {
      const [hotel, foreign] = await Promise.all([
        prisma.property.create({
          data: {
            name: 'QR design acceptance',
            branding: {
              hotelProfile: {
                shortName: 'Ternopil Dew',
                websiteUrl: 'https://www.ternopildew.com',
              },
            },
          },
        }),
        prisma.property.create({ data: { name: 'Unrelated QR hotel' } }),
      ]);
      propertyId = hotel.id;
      foreignId = foreign.id;
      const outlet = await prisma.outlet.create({
        data: { propertyId, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
      });
      outletId = outlet.id;
      const table = await prisma.table.create({ data: { outletId, label: '1' } });
      const batch = await new AdminQrService(prisma, config).generateBatch({
        outletId,
        type: 'table',
        placement: 'table_tent',
        targetIds: [table.id],
      });
      tokenId = batch.cards[0]!.id;
      printedUrl = batch.cards[0]!.url;
      actor = {
        id: randomUUID(),
        email: 'qr-admin@example.invalid',
        name: 'QR admin',
        propertyId,
        roles: [{ role: 'group_admin', propertyId }],
      };
    });
    afterAll(async () => {
      await prisma.$disconnect();
    });
    it('defaults existing/new properties to design 1 without changing QR records', async () => {
      expect(await service.read(propertyId, actor)).toEqual({
        propertyId,
        activeDesign: 'signature_evergreen',
        revision: 0,
      });
    });
    it('rejects staff, managers, foreign admins and outlet-scoped property-wide changes', async () => {
      for (const roles of [
        [{ role: 'waiter', propertyId }],
        [{ role: 'manager', propertyId }],
        [{ role: 'property_admin', propertyId: foreignId }],
        [{ role: 'property_admin', propertyId, outletId }],
      ]) {
        await expect(service.read(propertyId, { ...actor, roles })).rejects.toMatchObject({
          status: 403,
        });
        await expect(
          service.update(
            propertyId,
            { design: 'ivory_editorial', expectedRevision: 0 },
            { ...actor, roles },
          ),
        ).rejects.toMatchObject({ status: 403 });
      }
    });
    it('allows staff administrators to read the approved design but only super admins can change it', async () => {
      const staff = { ...actor, roles: [{ role: 'property_admin', propertyId }] };
      expect((await service.read(propertyId, staff)).activeDesign).toBe('signature_evergreen');
      await expect(
        service.update(propertyId, { design: 'ivory_editorial', expectedRevision: 0 }, staff),
      ).rejects.toMatchObject({ status: 403 });
      expect((await service.read(propertyId, actor)).revision).toBe(0);
    });
    it('rejects unknown designs, injected scope, duplicate/invalid tokens and oversized exports', () => {
      expect(UpdateQrDesignSchema.safeParse({ design: 'other', expectedRevision: 0 }).success).toBe(
        false,
      );
      expect(
        UpdateQrDesignSchema.safeParse({
          design: 'sage_retreat',
          expectedRevision: 0,
          propertyId: foreignId,
        }).success,
      ).toBe(false);
      for (const tokenIds of [
        'bad-id',
        `${tokenId},${tokenId}`,
        Array(501).fill(tokenId).join(','),
      ])
        expect(QrExportQuerySchema.safeParse({ outletId, tokenIds }).success).toBe(false);
    });

    it('preserves verified logo/contact metadata when an admin edits guest brand colours', async () => {
      const updated = await new AdminPropertyService(prisma).update(propertyId, {
        branding: BrandingConfigSchema.parse({}),
      });
      expect(updated.branding).toMatchObject({
        hotelProfile: { shortName: 'Ternopil Dew', websiteUrl: 'https://www.ternopildew.com' },
      });
    });
    it.each(QR_CARD_DESIGNS)(
      'persists $name, survives service restart, and exports the active design',
      async ({ id }) => {
        const current = await service.read(propertyId, actor);
        await service.update(propertyId, { design: id, expectedRevision: current.revision }, actor);
        expect((await new QrDesignService(prisma).read(propertyId, actor)).activeDesign).toBe(id);
        const qr = new AdminQrService(prisma, config);
        for (const format of ['pdf', 'png', 'jpeg', 'svg'] as const) {
          const result = await qr.renderExport(outletId, [tokenId], format);
          expect(result.design).toBe(id);
          expect(result.fileName).toContain(id);
          expect(result.bytes.length).toBeGreaterThan(1000);
          if (format === 'pdf') expect(result.fileName).toContain('-a4.pdf');
        }
        const batch = await qr.generateBatch({ outletId, type: 'table', placement: 'table_tent' });
        expect(batch.cards[0]!.url).toBe(printedUrl);
        expect(await prisma.qrToken.count({ where: { outletId } })).toBe(1);
        expect(
          (await prisma.property.findUniqueOrThrow({ where: { id: foreignId } })).qrCardDesign,
        ).toBe('signature_evergreen');
      },
    );
    it('validates paper sizes and JPEG format without accepting arbitrary render sizes', () => {
      const query = { outletId, tokenIds: tokenId };
      expect(QrExportQuerySchema.parse(query)).toMatchObject({ format: 'pdf', paperSize: 'a4' });
      expect(
        QrExportQuerySchema.parse({ ...query, format: 'jpeg', paperSize: 'a5' }),
      ).toMatchObject({ format: 'jpeg', paperSize: 'a5' });
      expect(QrExportQuerySchema.parse({ ...query, paperSize: 'a6' })).toMatchObject({
        format: 'pdf',
        paperSize: 'a6',
      });
      expect(QrPdfQuerySchema.parse({ ...query, paperSize: 'a6' })).toMatchObject({
        format: 'pdf',
        paperSize: 'a6',
      });
      for (const invalid of [
        { paperSize: 'a3' },
        { paperSize: 'A4' },
        { width: 100_000 },
        { dpi: 1200 },
        { format: 'gif' },
      ])
        expect(QrExportQuerySchema.safeParse({ ...query, ...invalid }).success).toBe(false);
    });
    it('audits real changes and avoids duplicate audits on a no-op save', async () => {
      const before = await prisma.auditLog.count({
        where: { actorId: actor.id, action: 'admin.qr.design.updated' },
      });
      const current = await service.read(propertyId, actor);
      await service.update(
        propertyId,
        { design: current.activeDesign, expectedRevision: current.revision },
        actor,
      );
      expect(await prisma.auditLog.count({ where: { actorId: actor.id } })).toBe(before);
      expect(before).toBe(QR_CARD_DESIGNS.length - 1);
    });
    it('keeps one export slot and releases it if an unconsumed stream is cancelled', async () => {
      const qr = new AdminQrService(prisma, config);
      const pending = await qr.streamExport(outletId, [tokenId], 'jpeg');
      await expect(qr.streamExport(outletId, [tokenId], 'svg')).rejects.toMatchObject({
        status: 503,
      });
      const closed = once(pending.stream, 'close');
      pending.stream.destroy();
      await closed;
      const retry = await qr.renderExport(outletId, [tokenId], 'svg');
      expect(retry.bytes.length).toBeGreaterThan(1000);
      const active = await qr.streamExport(outletId, [tokenId], 'jpeg');
      const reader = active.stream[Symbol.asyncIterator]();
      const first = await reader.next();
      expect(first.value.subarray(0, 4).toString()).toBe('PK\u0003\u0004');
      await expect(qr.streamExport(outletId, [tokenId], 'svg')).rejects.toMatchObject({
        status: 503,
      });
      const cancelled = once(active.stream, 'close');
      active.stream.destroy();
      await cancelled;
      expect((await qr.renderExport(outletId, [tokenId], 'svg')).bytes.length).toBeGreaterThan(
        1000,
      );
    });
    it('allows exactly one of two concurrent saves and reports a stale edit', async () => {
      const current = await service.read(propertyId, actor);
      const saves = await Promise.allSettled(
        ['signature_evergreen', 'ivory_editorial'].map((design) =>
          service.update(
            propertyId,
            {
              design: design as 'signature_evergreen' | 'ivory_editorial',
              expectedRevision: current.revision,
            },
            actor,
          ),
        ),
      );
      expect(saves.filter((value) => value.status === 'fulfilled')).toHaveLength(1);
      expect(saves.find((value) => value.status === 'rejected')).toMatchObject({
        reason: { status: 409 },
      });
    });
    it('previews do not create QR tokens and exports reject revoked/out-of-scope IDs', async () => {
      const before = await prisma.qrToken.count();
      const preview = await service.preview(
        propertyId,
        { design: 'sage_retreat', type: 'room' },
        actor,
      );
      expect(preview.svg).toContain('<svg');
      expect(await prisma.qrToken.count()).toBe(before);
      const qr = new AdminQrService(prisma, config);
      await expect(qr.renderPdf(outletId, [randomUUID()])).rejects.toMatchObject({ status: 404 });
      await prisma.qrToken.update({
        where: { id: tokenId },
        data: { revokedAt: new Date(), status: 'revoked' },
      });
      await expect(qr.renderPdf(outletId, [tokenId])).rejects.toMatchObject({ status: 404 });
    });
  },
);
