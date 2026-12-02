import { readFileSync } from 'node:fs';
import * as fontkit from 'fontkit';

const assets = new URL('../../assets/staff-id/', import.meta.url);
const fonts = new Map<string, fontkit.Font>();
function localFont(name: string): fontkit.Font {
  let font = fonts.get(name);
  if (!font) {
    font = fontkit.create(readFileSync(new URL(name, assets))) as fontkit.Font;
    fonts.set(name, font);
  }
  return font;
}
const n = (value: number) => Number(value.toFixed(5));

export interface StaffIdTextOptions {
  font?: 'inter' | 'cormorant_garamond';
  serif?: boolean;
  centre?: boolean;
  right?: boolean;
  width?: number;
  medium?: boolean;
  spacing?: number;
}
export interface StaffIdTextBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
export function normaliseStaffIdText(value: string) {
  return Array.from(value)
    .map((character) =>
      character.codePointAt(0)! < 32 || character.codePointAt(0) === 127 ? ' ' : character,
    )
    .join('');
}
function layout(value: string, size: number, options: StaffIdTextOptions) {
  const font = options.font
    ? options.font === 'cormorant_garamond'
      ? options.medium
        ? localFont('cormorant-garamond-500.ttf')
        : localFont('cormorant-garamond-400.ttf')
      : options.medium
        ? localFont('inter-500.ttf')
        : localFont('inter-400.ttf')
    : options.serif
      ? options.medium
        ? localFont('cormorant-garamond-500.ttf')
        : localFont('cormorant-garamond-400.ttf')
      : options.medium
        ? localFont('inter-500.ttf')
        : localFont('inter-400.ttf');
  const run = font.layout(value);
  const spacing = ((options.spacing ?? 0) * font.unitsPerEm) / size;
  const units =
    run.positions.reduce((sum, p) => sum + p.xAdvance, 0) +
    spacing * Math.max(0, run.glyphs.length - 1);
  return { font, run, spacing, units };
}
export function staffIdTextAdvance(value: string, size: number, options: StaffIdTextOptions = {}) {
  const { units, font } = layout(value, size, options);
  return (units * size) / font.unitsPerEm;
}

/** Staff ID outlining primitive; independent of QR and report rendering. */
export function outlineStaffIdText(
  value: string,
  x: number,
  y: number,
  size: number,
  colour: string,
  options: StaffIdTextOptions = {},
) {
  const safe = Array.from(normaliseStaffIdText(value)).slice(0, 100).join('');
  const { font, run, spacing, units } = layout(safe, size, options);
  const scale = Math.min(size / font.unitsPerEm, (options.width ?? 360) / Math.max(1, units));
  const start = options.centre ? x - (units * scale) / 2 : options.right ? x - units * scale : x;
  const actualScale = n(scale),
    baseline = n(y + size * 0.83),
    actualStart = n(start);
  let pen = 0,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const paths = run.glyphs.map((glyph, i) => {
    const p = run.positions[i]!;
    const path = `<path transform="translate(${n(pen + p.xOffset)} ${n(p.yOffset)})" d="${glyph.path.toSVG()}"/>`;
    if (glyph.path.commands.length) {
      const b = glyph.bbox;
      minX = Math.min(minX, actualStart + (pen + p.xOffset + b.minX) * actualScale);
      maxX = Math.max(maxX, actualStart + (pen + p.xOffset + b.maxX) * actualScale);
      minY = Math.min(minY, baseline - (p.yOffset + b.maxY) * actualScale);
      maxY = Math.max(maxY, baseline - (p.yOffset + b.minY) * actualScale);
    }
    pen += p.xAdvance;
    if (spacing) pen += spacing;
    return path;
  });
  return {
    svg: `<g fill="${colour}" transform="translate(${n(start)} ${baseline}) scale(${actualScale} ${n(-scale)})">${paths.join('')}</g>`,
    value: safe,
    fontSize: actualScale * font.unitsPerEm,
    fontName: font.postscriptName,
    missingGlyphs: run.glyphs.filter((g) => g.id === 0).length,
    bounds: Number.isFinite(minX)
      ? { minX, minY, maxX, maxY }
      : { minX: x, minY: y, maxX: x, maxY: y },
  };
}
export function staffIdText(
  value: string,
  x: number,
  y: number,
  size: number,
  colour: string,
  options: StaffIdTextOptions = {},
) {
  return outlineStaffIdText(value, x, y, size, colour, options).svg;
}
