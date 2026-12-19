import { describe, it, expect, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { registerOutput, type OutputSource } from './register.js';

function setup(legacy = false) {
  const ids = new Set<string>();
  const auditLog = {
    findFirst: vi.fn(async () => (legacy ? { id: 'old' } : null)),
    createMany: vi.fn(async ({ data }: { data: [{ id: string }] }) => {
      if (ids.has(data[0].id)) return { count: 0 };
      ids.add(data[0].id);
      return { count: 1 };
    }),
    create: vi.fn(async () => ({})),
  };
  const claim = (source: OutputSource, marked = false, kind = 'check', outlet = 'pool') =>
    registerOutput(
      { auditLog } as unknown as PrismaClient,
      source + '-actor',
      'hotel',
      outlet,
      { id: 'id', number: 'REF' },
      kind,
      source,
      marked,
    );
  return { claim, auditLog };
}
describe('outlet print register', () => {
  it('serializes competing outputs by order and document, across operators and channels', async () => {
    const { claim, auditLog } = setup();
    const results = await Promise.all([
      claim('web'),
      claim('desktop'),
      claim('save'),
      claim('share'),
      claim('mobile'),
    ]);
    expect(results.filter((x) => !x.repeat)).toHaveLength(1);
    expect(auditLog.create).toHaveBeenCalledTimes(4);
    expect(await claim('mobile', false, 'sales')).toEqual({ repeat: false });
    expect(await claim('mobile', false, 'check', 'garden')).toEqual({ repeat: false });
  });
  it('records an explicit copy separately and recognizes a previously submitted job', async () => {
    const { claim, auditLog } = setup();
    expect(await claim('web', true)).toEqual({ repeat: true });
    expect(auditLog.createMany).not.toHaveBeenCalled();
    expect(await claim('mobile')).toEqual({ repeat: false });
    const old = setup(true);
    expect(await old.claim('desktop')).toEqual({ repeat: true });
    expect(old.auditLog.createMany).not.toHaveBeenCalled();
  });
  it('does not silently allow output after a database failure', async () => {
    const { claim, auditLog } = setup();
    auditLog.createMany.mockRejectedValueOnce(Error('database unavailable'));
    await expect(claim('save')).rejects.toThrow('database unavailable');
  });
});
