import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import sharp from 'sharp';
import { unzipSync } from 'fflate';
import { AdminController } from '../dist/admin/admin.controller.js';
import { AdminQrService } from '../dist/admin/admin.services.js';
import { QrDesignService } from '../dist/admin/qr-design.service.js';
import { JwtAuthGuard } from '../dist/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../dist/auth/guards/roles.guard.js';
import { tenantContextMiddleware } from '../dist/prisma/tenant-context.js';

assert(
  new URL(process.env.DATABASE_URL).hostname === '127.0.0.1',
  'HTTP acceptance requires an isolated loopback test database',
);
assert(
  new URL(process.env.DATABASE_URL).pathname.endsWith('_tests'),
  'Use a disposable database ending in _tests',
);
const prisma = new PrismaClient();
const config = new ConfigService({
  nodeEnv: 'production',
  jwt: { secret: randomUUID() + randomUUID() },
  qr: { signingSecret: randomUUID() + randomUUID() },
  hotel: { guestOrigin: 'https://order.http-test.invalid' },
});
const reflector = new Reflector();
const auth = new JwtAuthGuard(prisma, reflector, config);
const qr = new AdminQrService(prisma, config);
const designs = new QrDesignService(prisma);
const services = new Map([
  ['AdminQrService', qr],
  ['QrDesignService', designs],
]);
class HttpModule {}
Module({
  controllers: [AdminController],
  providers: [
    { provide: PrismaClient, useValue: prisma },
    { provide: ConfigService, useValue: config },
    { provide: Reflector, useValue: reflector },
    ...Reflect.getMetadata('design:paramtypes', AdminController).map((type) => ({
      provide: type,
      useValue: services.get(type.name) ?? {},
    })),
    { provide: JwtAuthGuard, useValue: auth },
    { provide: RolesGuard, useValue: new RolesGuard(reflector, prisma) },
  ],
})(HttpModule);
const app = await NestFactory.create(HttpModule, new FastifyAdapter(), {
  logger: ['warn', 'error'],
  abortOnError: false,
});
try {
  app.use(tenantContextMiddleware);
  await app.init();
  const server = app.getHttpAdapter().getInstance();
  await server.ready();
  const own = await prisma.property.create({ data: { name: 'HTTP QR acceptance' } });
  const foreign = await prisma.property.create({ data: { name: 'HTTP foreign hotel' } });
  const outlet = await prisma.outlet.create({
    data: { propertyId: own.id, nameI18n: { en: 'Restaurant' }, type: 'restaurant' },
  });
  const table = await prisma.table.create({ data: { outletId: outlet.id, label: '1' } });
  async function headers(role, propertyId) {
    const user = await prisma.user.create({
      data: {
        name: role,
        propertyId,
        email: `${randomUUID()}@example.invalid`,
        roleAssignments: { create: { propertyId, role, scope: 'hotel' } },
      },
    });
    return {
      authorization: `Bearer ${auth.signJwt({ sub: user.id, type: 'access', av: user.authVersion, mfaAt: Math.floor(Date.now() / 1000) })}`,
    };
  }
  const admin = await headers('group_admin', own.id),
    staffAdmin = await headers('property_admin', own.id),
    waiter = await headers('waiter', own.id),
    other = await headers('property_admin', foreign.id);
  const path = `/api/v1/admin/properties/${own.id}/qr-design`;
  assert.equal((await server.inject({ method: 'GET', url: path })).statusCode, 401);
  for (const user of [waiter, other]) {
    assert.equal(
      (await server.inject({ method: 'GET', url: path, headers: user })).statusCode,
      403,
      'Denied response must be a role failure',
    );
    assert.equal(
      (
        await server.inject({
          method: 'POST',
          url: path,
          headers: user,
          payload: { design: 'sage_retreat', expectedRevision: 0 },
        })
      ).statusCode,
      403,
    );
  }
  assert.equal(
    (await server.inject({ method: 'GET', url: path, headers: staffAdmin })).statusCode,
    200,
  );
  assert.equal(
    (
      await server.inject({
        method: 'POST',
        url: path,
        headers: staffAdmin,
        payload: { design: 'ivory_editorial', expectedRevision: 0 },
      })
    ).statusCode,
    403,
  );
  let response = await server.inject({ method: 'GET', url: path, headers: admin });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().activeDesign, 'signature_evergreen');
  for (const payload of [
    { design: 'unknown', expectedRevision: 0 },
    { design: 'sage_retreat', expectedRevision: 0, propertyId: foreign.id },
  ])
    assert.equal(
      (await server.inject({ method: 'POST', url: path, headers: admin, payload })).statusCode,
      400,
    );
  response = await server.inject({
    method: 'POST',
    url: path,
    headers: admin,
    payload: { design: 'sage_retreat', expectedRevision: 0 },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().revision, 1);
  assert.equal(
    (
      await server.inject({
        method: 'POST',
        url: path,
        headers: admin,
        payload: { design: 'ivory_editorial', expectedRevision: 0 },
      })
    ).statusCode,
    409,
  );
  response = await server.inject({
    method: 'GET',
    url: `${path}/preview?design=midnight_brass&type=table`,
    headers: admin,
  });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['cache-control'], /no-store/);
  assert.match(response.json().svg, /<svg/);
  response = await server.inject({
    method: 'POST',
    url: '/api/v1/admin/qr/generate',
    headers: staffAdmin,
    payload: { outletId: outlet.id, type: 'table', placement: 'table_tent', targetIds: [table.id] },
  });
  assert.equal(response.statusCode, 201);
  const batch = response.json();
  assert.equal(
    (
      await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/pdf?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}`,
        headers: staffAdmin,
      })
    ).statusCode,
    200,
  );
  for (const format of ['pdf', 'png', 'jpeg', 'svg']) {
    const url = `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&format=${format}`;
    for (const user of [waiter, other])
      assert.equal((await server.inject({ method: 'GET', url, headers: user })).statusCode, 403);
    response = await server.inject({ method: 'GET', url, headers: admin });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['x-qr-design'], 'sage_retreat');
    assert.match(response.headers['cache-control'], /no-store/);
    assert.match(response.headers['content-disposition'], /attachment;/);
    if (format === 'pdf') assert.equal(response.headers['x-qr-paper-size'], 'A4');
    if (format === 'png' || format === 'jpeg') {
      const files = Object.values(unzipSync(response.rawPayload));
      assert.equal(files.length, 1);
      const metadata = await sharp(files[0]).metadata();
      assert.equal(metadata.format, format);
      assert.equal(metadata.width, 4961);
      assert.equal(metadata.height, 6993);
      assert.equal(metadata.density, 600);
    }
  }
  for (const endpoint of ['pdf', 'export']) {
    for (const [paperSize, widthMm, heightMm] of [
      ['a4', 210, 297],
      ['a5', 148, 210],
      ['a6', 105, 148],
    ]) {
      response = await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/${endpoint}?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&paperSize=${paperSize}`,
        headers: admin,
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['x-qr-paper-size'], paperSize.toUpperCase());
      assert.match(response.headers['content-disposition'], new RegExp(`-${paperSize}\\.pdf`));
      const pdf = await PDFDocument.load(response.rawPayload);
      assert.equal(pdf.getPageCount(), 1);
      assert(Math.abs((pdf.getPage(0).getWidth() * 25.4) / 72 - widthMm) < 0.001);
      assert(Math.abs((pdf.getPage(0).getHeight() * 25.4) / 72 - heightMm) < 0.001);
    }
  }
  const concurrentExports = await Promise.all(
    [0, 1].map(() =>
      server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&format=jpeg`,
        headers: admin,
      }),
    ),
  );
  assert.deepEqual(concurrentExports.map((result) => result.statusCode).sort(), [200, 503]);
  assert.equal(
    (
      await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&format=svg`,
        headers: admin,
      })
    ).statusCode,
    200,
    'Export slot must be released after completion',
  );
  for (const suffix of ['paperSize=a3', 'paperSize=a4&width=99999']) {
    assert.equal(
      (
        await server.inject({
          method: 'GET',
          url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&${suffix}`,
          headers: admin,
        })
      ).statusCode,
      400,
    );
  }
  let revision = 1;
  for (const design of [
    'cobalt_atelier',
    'dew_afterglow',
    'rose_quartz',
    'monochrome_studio',
    'palm_pavilion',
  ]) {
    response = await server.inject({
      method: 'POST',
      url: path,
      headers: admin,
      payload: { design, expectedRevision: revision },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().activeDesign, design);
    assert.equal(response.json().revision, ++revision);
    response = await server.inject({ method: 'GET', url: path, headers: admin });
    assert.equal(response.json().activeDesign, design);
    for (const type of ['room', 'table']) {
      response = await server.inject({
        method: 'GET',
        url: `${path}/preview?design=${design}&type=${type}`,
        headers: admin,
      });
      assert.equal(response.statusCode, 200);
      assert.match(response.json().svg, /<svg/);
    }
    for (const format of ['pdf', 'png', 'jpeg', 'svg']) {
      response = await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&format=${format}`,
        headers: admin,
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['x-qr-design'], design);
      assert.match(response.headers['content-disposition'], /attachment;/);
    }
    for (const [paperSize, widthMm, heightMm] of [
      ['a4', 210, 297],
      ['a5', 148, 210],
      ['a6', 105, 148],
    ]) {
      response = await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/pdf?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&paperSize=${paperSize}`,
        headers: admin,
      });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers['x-qr-design'], design);
      assert.equal(response.headers['x-qr-paper-size'], paperSize.toUpperCase());
      const doc = await PDFDocument.load(response.rawPayload);
      assert.equal(doc.getPageCount(), 1);
      const page = doc.getPage(0);
      assert(Math.abs((page.getWidth() * 25.4) / 72 - widthMm) < 0.001);
      assert(Math.abs((page.getHeight() * 25.4) / 72 - heightMm) < 0.001);
      const contents = page.node.Contents();
      const streams =
        contents instanceof PDFArray
          ? contents.asArray().map((ref) => doc.context.lookup(ref, PDFRawStream))
          : [contents];
      const operators = streams
        .map((stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString('ascii'))
        .join('\n');
      assert.equal((operators.match(/\bDo\b/g) ?? []).length, 1);
      assert(!/\bS\b/.test(operators));
    }
  }
  assert.equal(
    (
      await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=bad`,
        headers: admin,
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await server.inject({
        method: 'GET',
        url: `/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&propertyId=${foreign.id}`,
        headers: admin,
      })
    ).statusCode,
    400,
  );
  const foreignOutlet = await prisma.outlet.create({
    data: { propertyId: foreign.id, type: 'restaurant', nameI18n: { en: 'Foreign restaurant' } },
  });
  const foreignBatch = await qr.generateBatch({
    outletId: foreignOutlet.id,
    type: 'outlet',
    placement: 'table_tent',
  });
  const actorId = auth.verifyJwt(admin.authorization.slice(7)).sub;
  await prisma.roleAssignment.create({
    data: { userId: actorId, propertyId: foreign.id, role: 'waiter', scope: 'hotel' },
  });
  assert.equal(
    (
      await server.inject({
        method: 'POST',
        url: `/api/v1/admin/qr/rotate?propertyId=${own.id}`,
        headers: admin,
        payload: { outletId: foreignOutlet.id },
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await server.inject({
        method: 'DELETE',
        url: `/api/v1/admin/qr/${foreignBatch.cards[0].id}?propertyId=${own.id}`,
        headers: admin,
      })
    ).statusCode,
    403,
  );
  assert.equal(
    await prisma.qrToken.count({ where: { outletId: foreignOutlet.id, status: 'active' } }),
    1,
  );
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address();
  const startedAt = Date.now();
  const streamed = await globalThis.fetch(
    `http://127.0.0.1:${port}/api/v1/admin/qr/export?outletId=${outlet.id}&tokenIds=${batch.cards[0].id}&format=jpeg`,
    { headers: admin },
  );
  assert.equal(streamed.status, 200);
  assert.equal(streamed.headers.get('content-type'), 'application/zip');
  const reader = streamed.body.getReader();
  const first = await reader.read();
  assert(
    !first.done && first.value.byteLength < 1024,
    'ZIP header must arrive before the rendered image',
  );
  assert.equal(Buffer.from(first.value).subarray(0, 4).toString(), 'PK\u0003\u0004');
  const firstByteMs = Date.now() - startedAt;
  assert(firstByteMs < 5000, `Image export waited ${firstByteMs} ms before sending its header`);
  const chunks = [first.value];
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    chunks.push(next.value);
  }
  const zip = unzipSync(Buffer.concat(chunks));
  assert.equal(Object.keys(zip).length, 1);
  assert.equal((await sharp(Object.values(zip)[0]).metadata()).width, 4961);
  console.log(
    `Real HTTP streamed ZIP: first bytes in ${firstByteMs} ms; complete JPEG archive verified.`,
  );
  console.log(
    'QR HTTP acceptance passed: real JWT/role guards, validation, full-resolution PNG/JPEG/SVG downloads, and persisted designs 11–15 with one full-page design on A4/A5/A6 PDF sheets.',
  );
} finally {
  await app.close();
  await prisma.$disconnect();
}
