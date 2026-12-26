import { describe, it, expect } from 'vitest';
import {
  defaultDeskPolicy,
  deskColours,
  DeskPolicySchema,
  deskThemes,
  styleOptions,
} from '@hotelqr/contracts';
import { effectiveRule } from './desk-style.js';

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((offset) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
function contrast(a: string, b: string) {
  const l = luminance(a) + 0.05,
    r = luminance(b) + 0.05;
  return Math.max(l / r, r / l);
}
describe('hotel display policy', () => {
  it('only applies valid device choices that the current hotel allows', () => {
    const rule = defaultDeskPolicy().themes.accounts;
    const local = { palette: 'teal', mode: 'dark', menu: 'white' } as const;
    expect(effectiveRule(rule, local)).toEqual({ ...rule, mode: 'dark' });
    expect(effectiveRule({ ...rule, allow: [] }, local)).toEqual({ ...rule, allow: [] });
    expect(effectiveRule(rule, { mode: 'bad' } as never)).toEqual(rule);
  });
  it('requires every theme and rejects unrecognised settings and groups', () => {
    const policy = defaultDeskPolicy();
    expect(DeskPolicySchema.parse(policy)).toEqual(policy);
    expect(
      DeskPolicySchema.safeParse({ ...policy, sections: { other: 'technical' } }).success,
    ).toBe(false);
    expect(
      DeskPolicySchema.safeParse({ ...policy, themes: { ...policy.themes, stores: undefined } })
        .success,
    ).toBe(false);
    policy.themes.stores.allow = ['mode', 'mode'];
    expect(DeskPolicySchema.safeParse(policy).success).toBe(false);
  });
  it.each(deskThemes)(
    'maintains text contrast across all menu, header, palette and mode choices for $name',
    ({ id }) => {
      const rule = defaultDeskPolicy().themes[id];
      for (const palette of styleOptions.palette)
        for (const mode of styleOptions.mode)
          for (const header of styleOptions.header)
            for (const menu of styleOptions.menu) {
              const c = deskColours({ ...rule, palette, mode, header, menu });
              const ratios = [
                contrast(c.headerText, c.header),
                contrast(c.menuText, c.menu),
                contrast('#ffffff', c.rail),
                contrast('#ffffff', c.action),
                contrast(c.rail, c.selected),
                ...[c.page, c.paper, c.tint].flatMap((bg) =>
                  [c.ink, c.muted, c.brand].map((text) => contrast(text, bg)),
                ),
              ];
              expect(
                Math.min(...ratios),
                [palette, mode, header, menu].join(' / '),
              ).toBeGreaterThanOrEqual(4.5);
            }
    },
  );
});
