import { it, expect, vi } from 'vitest';
import type { Client } from './client';
import { api, bindPrintSession } from './print-api';

it('uses only the signed-in session for outlet print rules and rejects stale responses', async () => {
  const path = '/api/v1/staff/mobile/printing/inner-bar/rules';
  await expect(api(path)).rejects.toThrow();
  const call = vi.fn(async () => []);
  const unbind = bindPrintSession({ api: call } as unknown as Client);
  await expect(api('/api/v1/admin/properties')).rejects.toThrow();
  expect(call).not.toHaveBeenCalled();
  await expect(api(path)).resolves.toEqual([]);
  expect(call).toHaveBeenCalledWith('/staff/mobile/printing/inner-bar/rules');
  const stale = api(path);
  unbind();
  await expect(stale).rejects.toThrow('session changed');
  await expect(api(path)).rejects.toThrow();
});
