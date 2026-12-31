import type { FastifyInstance } from 'fastify';

export function configureBrandUploadLimit(server: FastifyInstance) {
  // Base64 expands a 5 MiB raster to about 7 MiB. Other API routes retain the default limit.
  server.addHook('onRoute', (route) => {
    if (route.method === 'POST' && route.url === '/api/v1/staff/reception/register/:propertyId')
      route.bodyLimit = 6 * 1024 * 1024;
    if (
      route.method === 'POST' &&
      route.url === '/api/v1/admin/properties/:propertyId/brand/assets/:kind'
    )
      route.bodyLimit = 7 * 1024 * 1024;
  });
}
