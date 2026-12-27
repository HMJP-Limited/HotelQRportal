import { it, expect } from 'vitest';
import { deploymentStatus } from './deployment-status.js';
const release = (v: string, channel = 'pilot') => ({
  version: '1.0.0-rc.48.' + v,
  channel,
  expires: Date.now() / 1000 + 300,
  sha256: 'b'.repeat(64),
  size: 42,
});
const status = deploymentStatus([release('86'), release('86-legacy'), release('85', 'stable')]);
const device = {
  version: release('85').version,
  target: null,
  previous: null,
  channel: 'pilot',
  paused: false,
  status: 'installed',
};
it('separates installation, assignment, channel and edition', () => {
  expect(status(device, false).state).toBe('Other version');
  expect(status({ ...device, channel: 'stable' }, false).state).toBe('Current');
  expect(status({ ...device, version: release('86-legacy').version }, false).state).toBe('Current');
  expect(status({ ...device, target: release('86').version }, true)).toMatchObject({
    offline: true,
    state: 'Pending',
  });
  expect(status({ ...device, version: null }, false).state).toBe('Awaiting setup');
});
it('flags lost rollback, unavailable targets and failures without implying delivery', () => {
  expect(status({ ...device, previous: release('84').version }, false)).toMatchObject({
    state: 'Review',
    problem: true,
  });
  expect(status({ ...device, target: release('86-legacy').version }, false).state).toBe('Review');
  expect(status({ ...device, paused: true }, false).state).toBe('Paused');
  expect(status({ ...device, status: 'failed' }, false).state).toBe('Review');
  expect(deploymentStatus([{ ...release('86'), expires: 1 }])(device, false).state).toBe('Review');
});

it('distinguishes old dispatches from holds and keeps rollback checks independent', () => {
  const at = Date.now();
  const assess = deploymentStatus([release('91'), release('86'), release('85')], at);
  const waiting = {
    ...device,
    status: 'dispatching',
    target: release('91').version,
    version: release('86').version,
    previous: release('85').version,
    seenAt: new Date(at - 120000).toISOString(),
    changedAt: new Date(at - 3600000).toISOString(),
  };
  expect(assess(waiting, false)).toMatchObject({
    stale: true,
    minutes: 2,
    recovery: 'Signed version in catalogue',
    state: 'Pending',
  });
  expect(assess(waiting, false).advice).toContain('diagnostics');
  expect(assess({ ...waiting, hold: 'scheduled' }, false).stale).toBe(false);
  expect(assess({ ...waiting, paused: true }, false).stale).toBe(false);
  expect(assess({ ...waiting, changedAt: undefined, seenAt: null }, true)).toMatchObject({
    stale: false,
    minutes: null,
  });
  expect(assess({ ...waiting, previous: release('85-legacy').version }, false).problem).toBe(true);
});
