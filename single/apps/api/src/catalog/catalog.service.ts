import { requireDirectAllowed } from './stores.js';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, Prisma } from '@prisma/client';
import type {
  ProductGalleryUpdate,
  ProductImageUpload,
  ProductOutletSettings,
  StockAdjustment,
} from '@hotelqr/contracts';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { expireUnpaidStock, productAssignedToOutlet } from './catalog-inventory.js';

import { gallery, galleryFields } from './gallery.js';

@Injectable()
export class CatalogService {
  private timer?: ReturnType<typeof setInterval>;
  private sweeping = false;
  private readonly logger = new Logger(CatalogService.name);
  onModuleInit() {
    this.timer = setInterval(() => {
      if (this.sweeping) return;
      this.sweeping = true;
      void expireUnpaidStock(this.prisma)
        .catch(() => this.logger.warn('Stock hold expiry will retry on the next sweep'))
        .finally(() => {
          this.sweeping = false;
        });
    }, 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  constructor(
    private readonly prisma: PrismaClient,
    private readonly config: ConfigService,
  ) {}

  private async product(id: string) {
    const item = await this.prisma.menuItem.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Product not found');
    return item;
  }

  async stock(id: string) {
    await this.product(id);
    return this.prisma.stockBalance.findMany({
      where: { menuItemId: id },
      include: {
        movements: { orderBy: { createdAt: 'desc' }, take: 30 },
        reservations: {
          where: { status: 'reserved' },
          select: { orderId: true, quantity: true, createdAt: true },
        },
      },
      orderBy: { locationKey: 'asc' },
    });
  }

  async adjust(id: string, input: StockAdjustment, actorId: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.adjustOnce(id, input, actorId);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2034', 'P2002'].includes(error.code)
        ) {
          if (attempt < 2) continue;
          throw new ConflictException('Stock changed. Refresh before adjusting it.');
        }
        throw error;
      }
    }
  }

  private async adjustOnce(id: string, input: StockAdjustment, actorId: string) {
    const item = await this.product(id);
    if (input.kind !== 'adjustment' && input.quantity < 0)
      throw new BadRequestException('Receipts and returns must add a positive quantity');
    if (input.locationKey !== 'shared') {
      const binding = await this.prisma.outletMenuItem.findFirst({
        where: {
          menuItemId: id,
          outletId: input.locationKey,
          outlet: { propertyId: item.propertyId },
        },
      });
      if (!binding || binding.stockMode !== 'outlet')
        throw new BadRequestException(
          'Enable this outlet’s stock override before adjusting its balance',
        );
    }
    return this.prisma.$transaction(
      async (tx) => {
        await requireDirectAllowed(tx, item.propertyId);
        const eventKey = `admin-stock:${item.propertyId}:${input.idempotencyKey}`;
        const previous = await tx.stockMovement.findUnique({
          where: { eventKey },
          include: { balance: true },
        });
        if (previous) {
          if (
            previous.balance.menuItemId !== id ||
            previous.balance.locationKey !== input.locationKey ||
            previous.kind !== input.kind ||
            previous.quantity !== input.quantity ||
            previous.reason !== input.reason
          )
            throw new ConflictException(
              'This stock request identifier was already used for a different adjustment',
            );
          return previous.balance;
        }
        const balance = await tx.stockBalance.upsert({
          where: { menuItemId_locationKey: { menuItemId: id, locationKey: input.locationKey } },
          create: { propertyId: item.propertyId, menuItemId: id, locationKey: input.locationKey },
          update: {},
        });
        if (balance.revision !== input.expectedRevision)
          throw new ConflictException('Stock changed. Refresh before adjusting it.');
        const next = balance.onHand + input.quantity;
        if (next < balance.reserved || next > 1000000000)
          throw new ConflictException(
            'The adjustment would remove reserved stock or exceed the stock limit',
          );
        const changed = await tx.stockBalance.updateMany({
          where: { id: balance.id, revision: input.expectedRevision },
          data: { onHand: next, revision: { increment: 1 } },
        });
        if (changed.count !== 1)
          throw new ConflictException('Stock changed. Refresh before adjusting it.');
        await tx.stockMovement.create({
          data: {
            propertyId: item.propertyId,
            balanceId: balance.id,
            kind: input.kind,
            quantity: input.quantity,
            reason: input.reason,
            actorId,
            eventKey,
          },
        });
        await tx.menuItem.update({
          where: { id },
          data: { stockTracked: true, revision: { increment: 1 } },
        });
        await tx.auditLog.create({
          data: {
            propertyId: item.propertyId,
            actorId,
            actorType: 'staff',
            action: 'catalog.stock.adjusted',
            targetType: 'menu_item',
            targetId: id,
            before: { onHand: balance.onHand, reserved: balance.reserved },
            after: {
              onHand: next,
              locationKey: input.locationKey,
              kind: input.kind,
              quantity: input.quantity,
            },
            reason: input.reason,
          },
        });
        return tx.stockBalance.findUniqueOrThrow({ where: { id: balance.id } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async outletSettings(id: string, input: ProductOutletSettings, actorId: string) {
    const item = await this.product(id);
    if (!item.catalogManaged)
      throw new BadRequestException('Enable catalogue management for this product first');
    if (!productAssignedToOutlet(item, input.outletId))
      throw new BadRequestException('This product is restricted to another outlet');
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const currentItem = await tx.menuItem.findUniqueOrThrow({ where: { id } });
          if (currentItem.revision !== item.revision)
            throw new ConflictException('Product settings changed. Refresh before saving.');
          const binding = await tx.outletMenuItem.findFirst({
            where: {
              menuItemId: id,
              outletId: input.outletId,
              outlet: { propertyId: item.propertyId, status: 'active' },
            },
          });
          if (!binding) throw new NotFoundException('Product is not assigned to this outlet');
          if (binding.supplyLocation && input.stockMode !== binding.stockMode)
            throw new BadRequestException(
              'Restore the default stock source in Store & Inventory before switching stock mode.',
            );
          const property = await tx.property.findUniqueOrThrow({
            where: { id: item.propertyId },
            select: { baseCurrency: true },
          });
          if (input.priceOverrideMinor === null && binding.currency !== property.baseCurrency)
            throw new BadRequestException(
              'Only base-currency outlet prices can inherit the product default',
            );
          const changed = await tx.outletMenuItem.updateMany({
            where: { id: binding.id, revision: input.expectedRevision },
            data: {
              priceOverrideMinor: input.priceOverrideMinor,
              priceSource: input.priceOverrideMinor === null ? 'default' : 'custom',
              priceMinor: input.priceOverrideMinor ?? currentItem.basePriceMinor!,
              stockMode: input.stockMode,
              revision: { increment: 1 },
            },
          });
          if (changed.count !== 1)
            throw new ConflictException('Outlet settings changed. Refresh before saving.');
          if (input.stockMode === 'outlet')
            await tx.stockBalance.upsert({
              where: { menuItemId_locationKey: { menuItemId: id, locationKey: input.outletId } },
              create: { propertyId: item.propertyId, menuItemId: id, locationKey: input.outletId },
              update: {},
            });
          await tx.auditLog.create({
            data: {
              propertyId: item.propertyId,
              actorId,
              actorType: 'staff',
              action: 'catalog.outlet.override.updated',
              targetType: 'menu_item',
              targetId: id,
              before: {
                outletId: input.outletId,
                priceOverrideMinor: binding.priceOverrideMinor,
                stockMode: binding.stockMode,
              },
              after: {
                outletId: input.outletId,
                priceOverrideMinor: input.priceOverrideMinor,
                stockMode: input.stockMode,
              },
            },
          });
          return tx.outletMenuItem.findUniqueOrThrow({ where: { id: binding.id } });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034')
        throw new ConflictException('Product or outlet settings changed. Refresh before saving.');
      throw error;
    }
  }

  async updateGallery(id: string, input: ProductGalleryUpdate, actorId: string) {
    const item = await this.product(id);
    const current = gallery(item);
    const photos = input.photos.map(({ url, alt }) => {
      const photo = current.find((entry) => entry.url === url);
      if (!photo) throw new ConflictException('Photo changed. Refresh the product.');
      return { ...photo, alt };
    });
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.menuItem.updateMany({
        where: { id, revision: input.expectedRevision },
        data: {
          ...galleryFields(photos),
          imageFit: input.imageFit,
          revision: { increment: 1 },
        },
      });
      if (!updated.count) throw new ConflictException('Product changed. Refresh before saving.');
      await tx.auditLog.create({
        data: {
          propertyId: item.propertyId,
          actorId,
          actorType: 'staff',
          action: 'catalog.gallery.updated',
          targetType: 'menu_item',
          targetId: id,
          after: { count: photos.length },
        },
      });
      return { revision: input.expectedRevision + 1 };
    });
  }

  async uploadImage(id: string, input: ProductImageUpload, actorId: string) {
    const item = await this.product(id);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.data))
      throw new BadRequestException('Choose a valid JPEG, PNG or WebP image');
    const bytes = Buffer.from(input.data, 'base64');
    if (!bytes.length || bytes.length > 700000)
      throw new BadRequestException('Image must be smaller than 700 KB after resizing');
    let data: Buffer;
    try {
      const decoder = sharp(bytes, { limitInputPixels: 25000000, failOn: 'warning' });
      const metadata = await decoder.metadata();
      if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '') || (metadata.pages ?? 1) !== 1)
        throw new Error('Invalid image');
      data = await decoder
        .rotate()
        .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 88 })
        .toBuffer();
      if (data.length > 700000) throw new Error('Image is too large');
    } catch {
      throw new BadRequestException('Choose a still JPEG, PNG or WebP image up to 25 megapixels');
    }
    const sha256 = createHash('sha256').update(data).digest('hex');
    const origin = (this.config.get<string>('hotel.guestOrigin') ?? '').replace(/\/$/, '');
    const imageUrl = `${origin}/api/v1/catalog/images/${item.id}/${sha256}.webp`;
    const photos = gallery(item);
    if (item.revision !== input.expectedRevision)
      throw new ConflictException('Product changed. Refresh before uploading.');
    const index =
      input.append || !photos.length
        ? photos.length
        : input.replaceUrl
          ? photos.findIndex((photo) => photo.url === input.replaceUrl)
          : 0;
    if (index < 0) throw new ConflictException('Photo changed. Refresh before replacing.');
    if (index >= 5) throw new BadRequestException('Each product supports five photos.');
    if (photos.some((photo, i) => i !== index && photo.url === imageUrl))
      throw new BadRequestException('This photo is already in the gallery.');
    photos[index] = { url: imageUrl, alt: '', sourceUrl: input.sourceUrl ?? null };
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.menuItem.updateMany({
        where: { id, revision: input.expectedRevision },
        data: { ...galleryFields(photos), revision: { increment: 1 } },
      });
      if (changed.count !== 1)
        throw new ConflictException('Product changed. Refresh before replacing its image.');
      await tx.productImage.upsert({
        where: { menuItemId_sha256: { menuItemId: id, sha256 } },
        create: { propertyId: item.propertyId, menuItemId: id, sha256, data },
        update: { sha256, data },
      });
      await tx.auditLog.create({
        data: {
          propertyId: item.propertyId,
          actorId,
          actorType: 'staff',
          action: 'catalog.image.replaced',
          targetType: 'menu_item',
          targetId: id,
          after: { sha256, sourceUrl: input.sourceUrl ?? null },
        },
      });
      return { imageUrl, revision: input.expectedRevision + 1 };
    });
  }

  async image(id: string, hash: string) {
    const image = await this.prisma.productImage.findFirst({
      where: { menuItemId: id, sha256: hash },
    });
    if (!image) throw new NotFoundException('Image not found');
    return image.data;
  }
}
