import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import type { BrandAsset, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { OutputInfo } from 'sharp';
import { zipSync, strToU8 } from 'fflate';
import {
  BRAND_ASSET_GUIDE,
  BRAND_UPLOAD_MAX_BYTES,
  BrandAssetUploadSchema,
  BrandRevisionSchema,
  UpdateBrandSettingsSchema,
} from '@hotelqr/contracts';
import type {
  BrandAssetKind,
  BrandAssetUpload,
  BrandSettings,
  UpdateBrandSettings,
} from '@hotelqr/contracts';
import type { StaffUserData } from '../common/decorators/request.decorators.js';
import { QrDesignService } from './qr-design.service.js';
import { storedBrand } from './brand-artwork.js';

const assetField = {
  logo: 'logoUrl',
  logo_dark: 'logoDarkUrl',
  icon: 'iconUrl',
  favicon: 'faviconUrl',
  hero: 'heroImageUrl',
} as const;
const stale = () =>
  new ConflictException('Brand settings changed. Reload the latest brand kit before saving again.');

@Injectable()
export class BrandService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly access: QrDesignService,
    private readonly config: ConfigService,
  ) {}

  private url(asset: Pick<BrandAsset, 'propertyId' | 'kind' | 'sha256' | 'contentType'>) {
    const origin = (this.config.get<string>('hotel.guestOrigin') ?? '').replace(/\/$/, '');
    return `${origin}/api/v1/brand-assets/${asset.propertyId}/${asset.kind}/${asset.sha256}.${asset.contentType === 'image/webp' ? 'webp' : 'png'}`;
  }

  async read(propertyId: string, actor: StaffUserData): Promise<BrandSettings> {
    await this.access.authorize(propertyId, actor);
    const property = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    const assets = await this.prisma.brandAsset.findMany({
      where: { propertyId },
      select: {
        kind: true,
        propertyId: true,
        sha256: true,
        contentType: true,
        width: true,
        height: true,
        fileName: true,
        sizeBytes: true,
      },
    });
    const raw = property.branding as Record<string, unknown> | null;
    return {
      propertyId,
      revision: property.brandRevision,
      ...storedBrand(property),
      assets: assets.map((asset) => ({
        kind: asset.kind as BrandAssetKind,
        url: this.url(asset),
        width: asset.width,
        height: asset.height,
        sizeBytes: asset.sizeBytes,
        fileName: asset.fileName,
      })),
      legacyLogoUrl:
        typeof raw?.logoUrl === 'string' && !assets.some((asset) => asset.kind === 'logo')
          ? raw.logoUrl
          : null,
    };
  }

  private async locked(tx: Prisma.TransactionClient, propertyId: string, revision: number) {
    await tx.$queryRaw`SELECT id FROM properties WHERE id = ${propertyId} FOR UPDATE`;
    const property = await tx.property.findUnique({ where: { id: propertyId } });
    if (!property) throw new NotFoundException('Property not found');
    if (property.brandRevision !== revision) throw stale();
    return property;
  }

  private audit(
    tx: Prisma.TransactionClient,
    propertyId: string,
    actor: StaffUserData,
    action: string,
    after: Prisma.InputJsonValue,
  ) {
    return tx.auditLog.create({
      data: {
        propertyId,
        actorId: actor.id,
        actorType: 'staff',
        action,
        targetType: 'property',
        targetId: propertyId,
        after,
      },
    });
  }

  async update(propertyId: string, input: UpdateBrandSettings, actor: StaffUserData) {
    await this.access.authorize(propertyId, actor);
    const data = UpdateBrandSettingsSchema.parse(input);
    await this.prisma.$transaction(async (tx) => {
      const property = await this.locked(tx, propertyId, data.expectedRevision);
      const branding = {
        ...((property.branding as Prisma.JsonObject) ?? {}),
        ...data.palette,
        brandKit: data.identity,
      };
      await tx.property.update({
        where: { id: propertyId },
        data: { branding, brandRevision: { increment: 1 } },
      });
      await this.audit(tx, propertyId, actor, 'admin.brand.updated', {
        identity: data.identity,
        palette: data.palette,
        revision: data.expectedRevision + 1,
      });
    });
    return this.read(propertyId, actor);
  }

  async upload(
    propertyId: string,
    kind: BrandAssetKind,
    input: BrandAssetUpload,
    actor: StaffUserData,
  ) {
    await this.access.authorize(propertyId, actor);
    const data = BrandAssetUploadSchema.parse(input);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.data))
      throw new BadRequestException('Choose a valid PNG, JPEG or WebP file');
    const bytes = Buffer.from(data.data, 'base64');
    if (!bytes.length || bytes.length > BRAND_UPLOAD_MAX_BYTES)
      throw new BadRequestException('Choose an image up to 5 MiB');
    let normalized: { data: Buffer; info: OutputInfo };
    try {
      const image = sharp(bytes, { limitInputPixels: 25000000, failOn: 'warning' });
      const meta = await image.metadata();
      if (
        !['png', 'jpeg', 'webp'].includes(meta.format ?? '') ||
        (meta.pages ?? 1) !== 1 ||
        !meta.width ||
        !meta.height ||
        meta.width < 32 ||
        meta.height < 32
      )
        throw new Error('Invalid image');
      if ((kind === 'icon' || kind === 'favicon') && meta.width !== meta.height)
        throw new Error('Icon must be square');
      const resized = image.rotate().resize({
        width: kind === 'favicon' ? 512 : kind === 'icon' ? 1024 : kind === 'hero' ? 2400 : 3000,
        height: kind === 'favicon' ? 512 : kind === 'icon' ? 1024 : kind === 'hero' ? 1600 : 1500,
        fit: 'inside',
        withoutEnlargement: true,
      });
      normalized = await (
        kind === 'hero' ? resized.webp({ quality: 92 }) : resized.png({ compressionLevel: 9 })
      ).toBuffer({ resolveWithObject: true });
      if (normalized.data.length > BRAND_UPLOAD_MAX_BYTES) throw new Error('Image too large');
    } catch {
      throw new BadRequestException(
        kind === 'icon' || kind === 'favicon'
          ? 'Choose a square, still PNG, JPEG or WebP icon up to 25 megapixels and 5 MiB'
          : 'Choose a still PNG, JPEG or WebP image up to 25 megapixels and 5 MiB. SVG and animated images are not accepted.',
      );
    }
    const sha256 = createHash('sha256').update(normalized.data).digest('hex');
    const fileName = data.fileName
      .replace(/\p{Cc}/gu, '_')
      .replaceAll('/', '_')
      .replaceAll('\\', '_');
    await this.prisma.$transaction(async (tx) => {
      const property = await this.locked(tx, propertyId, data.expectedRevision);
      const asset = {
        propertyId,
        kind,
        sha256,
        contentType: kind === 'hero' ? 'image/webp' : 'image/png',
        data: normalized.data,
        width: normalized.info.width,
        height: normalized.info.height,
        sizeBytes: normalized.data.length,
        fileName,
      };
      await tx.brandAsset.upsert({
        where: { propertyId_kind: { propertyId, kind } },
        create: asset,
        update: asset,
      });
      await tx.property.update({
        where: { id: propertyId },
        data: {
          branding: {
            ...((property.branding as Prisma.JsonObject) ?? {}),
            [assetField[kind]]: this.url(asset),
          },
          brandRevision: { increment: 1 },
        },
      });
      await this.audit(tx, propertyId, actor, 'admin.brand.asset.replaced', {
        kind,
        sha256,
        width: asset.width,
        height: asset.height,
        revision: data.expectedRevision + 1,
      });
    });
    return this.read(propertyId, actor);
  }

  async remove(
    propertyId: string,
    kind: BrandAssetKind,
    input: { expectedRevision: number },
    actor: StaffUserData,
  ) {
    await this.access.authorize(propertyId, actor);
    const data = BrandRevisionSchema.parse(input);
    await this.prisma.$transaction(async (tx) => {
      const property = await this.locked(tx, propertyId, data.expectedRevision);
      await tx.brandAsset.deleteMany({ where: { propertyId, kind } });
      await tx.property.update({
        where: { id: propertyId },
        data: {
          branding: {
            ...((property.branding as Prisma.JsonObject) ?? {}),
            [assetField[kind]]: null,
          },
          brandRevision: { increment: 1 },
        },
      });
      await this.audit(tx, propertyId, actor, 'admin.brand.asset.removed', {
        kind,
        revision: data.expectedRevision + 1,
      });
    });
    return this.read(propertyId, actor);
  }

  async image(propertyId: string, kind: BrandAssetKind, filename: string) {
    const match = /^([a-f0-9]{64})\.(png|webp)$/.exec(filename);
    if (!match) throw new NotFoundException('Brand asset not found');
    const asset = await this.prisma.brandAsset.findFirst({
      where: { propertyId, kind, sha256: match[1] },
    });
    if (!asset || (match[2] === 'webp') !== (asset.contentType === 'image/webp'))
      throw new NotFoundException('Brand asset not found');
    return asset;
  }

  async kit(propertyId: string, actor: StaffUserData) {
    const settings = await this.read(propertyId, actor);
    const assets = await this.prisma.brandAsset.findMany({ where: { propertyId } });
    const files: Record<string, Uint8Array> = {};
    for (const asset of assets)
      files[`assets/${asset.kind}.${asset.contentType === 'image/webp' ? 'webp' : 'png'}`] =
        asset.data;
    const escape = (value: string) =>
      value.replace(
        /[&<>"']/g,
        (character) =>
          ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
      );
    const swatches = Object.entries(settings.palette)
      .map(
        ([name, color]) =>
          `<li><span style="background:${color};display:inline-block;width:3em;height:2em;border:1px solid #777;vertical-align:middle"></span> ${escape(name)}: ${color}</li>`,
      )
      .join('');
    const fontFiles = { inter: 'inter-400.ttf', cormorant_garamond: 'cormorant-garamond-400.ttf' };
    for (const font of new Set([settings.identity.headingFont, settings.identity.bodyFont]))
      for (const weight of ['400', '500']) {
        const filename = fontFiles[font].replace('400', weight);
        files[`fonts/${filename}`] = await readFile(
          new URL(`../../assets/qr/${filename}`, import.meta.url),
        );
      }
    for (const license of ['inter-license.txt', 'cormorant-garamond-license.txt'])
      files[`fonts/${license}`] = await readFile(
        new URL(`../../assets/qr/${license}`, import.meta.url),
      );
    files['brand.json'] = strToU8(JSON.stringify(settings, null, 2));
    const fontNames = { inter: 'Brand Inter', cormorant_garamond: 'Brand Cormorant Garamond' };
    const faces = [...new Set([settings.identity.headingFont, settings.identity.bodyFont])]
      .flatMap((font) =>
        ['400', '500'].map(
          (weight) =>
            `@font-face { font-family: "${fontNames[font]}"; src: url("fonts/${fontFiles[font].replace('400', weight)}") format("truetype"); font-weight: ${weight}; font-display: swap; }`,
        ),
      )
      .join('\n');
    files['brand.css'] = strToU8(
      `${faces}\n:root {\n${Object.entries(settings.palette)
        .map(
          ([key, value]) =>
            `  --brand-${key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())}: ${value};`,
        )
        .join(
          '\n',
        )}\n  --brand-heading-font: "${fontNames[settings.identity.headingFont]}";\n  --brand-body-font: "${fontNames[settings.identity.bodyFont]}";\n}\n`,
    );
    files['brand-guide.html'] = strToU8(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(settings.identity.displayName)} brand kit</title><link rel="stylesheet" href="brand.css"><style>body{font:16px/1.6 var(--brand-body-font),system-ui;max-width:900px;margin:40px auto;padding:24px;color:#17211b}img{max-width:320px;max-height:160px;object-fit:contain}article{padding:20px;border:1px solid #bbb;margin:20px 0}.dark{background:#17211b;color:#fff}h1,h2,h3{font-family:var(--brand-heading-font),serif;line-height:1.2}</style><h1>${escape(settings.identity.displayName)}</h1><p>${escape(settings.identity.tagline)}</p><h2>Brand identity</h2><p>${escape(settings.identity.websiteUrl ?? '')}<br>${escape(settings.identity.email ?? '')}<br>${escape(settings.identity.phone)}<br>${escape(settings.identity.address)}</p><h2>Colour palette</h2><ul>${swatches}</ul><h2>Typography</h2><p>Heading: ${escape(settings.identity.headingFont)}. Body: ${escape(settings.identity.bodyFont)}. Fonts and their licences are supplied in the fonts folder.</p><h2>Assets</h2>${assets.map((asset) => `<article class="${asset.kind === 'logo_dark' ? 'dark' : ''}"><h3>${BRAND_ASSET_GUIDE[asset.kind as BrandAssetKind].title}</h3><img alt="${escape(asset.kind)}" src="assets/${asset.kind}.${asset.contentType === 'image/webp' ? 'webp' : 'png'}"><p>${asset.width} × ${asset.height} px. Recommended: ${BRAND_ASSET_GUIDE[asset.kind as BrandAssetKind].size}. ${BRAND_ASSET_GUIDE[asset.kind as BrandAssetKind].advice}</p></article>`).join('')}<h2>Usage</h2><p>Use the primary logo on light backgrounds and the light logo on dark backgrounds. Preserve aspect ratio and allow clear space of at least one quarter of the logo height. Do not stretch, recolour or place over busy photography. Keep original design masters separately; these are optimized assets. QR cards use the uploaded logo with the selected design's palette. Export fresh QR artwork after a brand update; printed links remain valid. PDF downloads use one full-page card per A4 or A5 sheet. Print at 100% and scan a printed sample before distribution.</p>`,
    );
    files['README.txt'] = strToU8(
      'Open brand-guide.html for the brand identity, palette, typography and usage instructions. brand.json and brand.css are included for designers. Assets are optimized PNG/WebP files, not original masters. Only uploaded assets are included. Add the missing assets from Brand Settings.',
    );
    return Buffer.from(zipSync(files, { level: 6 }));
  }
}
