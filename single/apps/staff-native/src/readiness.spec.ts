import { describe, it, expect } from 'vitest';
import { stats, printerHealth, rollAdvice } from './readiness';
import type { Job } from './printing';

describe('workstation diagnostics', () => {
  it('distinguishes confirmed, blocked and unknown without exporting addresses', () => {
    const report = printerHealth('kitchen', 'Paper out · ESC/POS · 58 mm', 'Online');
    expect(report).toMatchObject({ route: 'kitchen', primary: 'check', backup: 'online' });
    expect(JSON.stringify(report)).not.toContain('ESC/POS');
    for (const s of [
      'Cover open',
      'Offline',
      'Check connection',
      'USB disconnected or ambiguous',
      'Check pairing',
    ])
      expect(printerHealth('bar', s, 'No backup').primary).toBe('check');
    expect(
      printerHealth('receipt', 'Bluetooth paired · print a test', 'Connected · status unavailable'),
    ).toMatchObject({ primary: 'unverified', backup: 'unverified' });
  });
  it('warns only when known roll is too narrow', () => {
    expect(rollAdvice('Online · ESC/POS · 58 mm · 384 dots', '76mm')).toContain('wider than roll');
    expect(rollAdvice('Online · ESC/POS · 80 mm · 576 dots', '76mm')).toContain('Narrow');
    expect(rollAdvice('System dialog', 'a4')).toBe('');
  });
  it('uses nearest rank and ignores untimed jobs', () => {
    const jobs = Array.from(
      { length: 20 },
      (_, i) => ({ elapsedMs: 20 - i, state: 'Submitted' }) as Job,
    );
    expect(stats([...jobs, { state: 'Failed' } as Job])).toEqual({
      samples: 20,
      medianMs: 10,
      p95Ms: 19,
      unresolved: 1,
    });
    expect(stats([]).p95Ms).toBeUndefined();
  });
});
