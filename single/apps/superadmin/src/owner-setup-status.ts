import { StaffSuperAdminSetupStatusSchema } from '@hotelqr/contracts';

const schema = StaffSuperAdminSetupStatusSchema.pick({
  setupAvailable: true,
  setupConfigured: true,
  hotelName: true,
});

export async function loadOwnerSetupStatus(signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  if (signal.aborted) cancel();
  else signal.addEventListener('abort', cancel, { once: true });
  const deadline = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch('/api/v1/auth/setup/status', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Could not verify hotel ownership state');
    return schema.parse(await response.json());
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener('abort', cancel);
  }
}
