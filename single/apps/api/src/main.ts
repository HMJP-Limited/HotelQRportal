import { startTelemetry } from './telemetry/instrumentation.js';

const telemetry = startTelemetry();

void import('./application.js')
  .then(({ bootstrap }) => bootstrap())
  .catch(async (error: unknown) => {
    console.error('API bootstrap failed', error);
    await telemetry?.shutdown().catch(() => undefined);
    process.exitCode = 1;
  });

process.once('beforeExit', () => {
  void telemetry?.shutdown().catch(() => undefined);
});
