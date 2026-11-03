import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { defaultResource, resourceFromAttributes } from '@opentelemetry/resources';
import { metrics, NodeSDK } from '@opentelemetry/sdk-node';
import {
  ATTR_DEPLOYMENT_ENVIRONMENT_NAME,
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from '@opentelemetry/semantic-conventions';

/**
 * Starts before Nest and Prisma are imported so HTTP, DB, queue and outbound provider calls
 * share trace context. The SDK is opt-in: local and minimal on-prem installs incur no exporter
 * traffic unless an OTLP endpoint is configured.
 */
export function startTelemetry(): NodeSDK | undefined {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint || process.env.OTEL_SDK_DISABLED === 'true') return undefined;

  const sdk = new NodeSDK({
    resource: defaultResource().merge(
      resourceFromAttributes({
        [ATTR_SERVICE_NAME]: 'hotelqr-api',
        [ATTR_SERVICE_VERSION]:
          process.env.STACK_VERSION ?? process.env.npm_package_version ?? 'dev',
        [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]:
          process.env.DEPLOYMENT_ENVIRONMENT ?? process.env.NODE_ENV ?? 'development',
        'hotel.id': process.env.HOTEL_ID ?? 'unknown',
      }),
    ),
    traceExporter: new OTLPTraceExporter(),
    metricReaders: [
      new metrics.PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis: 30_000,
      }),
    ],
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-http': {
          ignoreIncomingRequestHook: (request) =>
            ['/health', '/health/live', '/api/v1/auth/sso/callback'].includes(
              request.url?.split('?')[0] ?? '',
            ),
        },
      }),
    ],
  });
  sdk.start();
  return sdk;
}
