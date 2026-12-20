import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { luminance, ROOM_LIGHT, roomColour } from '../ui/room';

/** Tailwind's own palette and plain white or black: colours that know nothing of the theme. */
const FIXED =
  /(?:^|[\s'"`:])(?:text|bg|border|divide|outline|ring|fill|stroke|from|to)-(?:white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?![\w-])/;

describe('the theme', () => {
  it('is the only source of colour, so no page is left light on a dark console', () => {
    const files = globSync('src/**/*.tsx').filter((file) => !file.endsWith('.test.tsx'));
    expect(files.length).toBeGreaterThan(50);
    expect(files.filter((file) => FIXED.test(readFileSync(file, 'utf8')))).toEqual([]);
  });
});

const css = readFileSync('src/app/globals.css', 'utf8');
type Colour = readonly [r: number, g: number, b: number, alpha: number];
const parse = (hex: string): Colour => [
  ...([1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]),
  hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1,
];
const tokens = (block: string): Record<string, Colour> => {
  const found: Record<string, Colour> = {};
  for (const [, name = '', hex = ''] of block.matchAll(
    /--color-([a-z-]+):\s*(#(?:[0-9a-f]{8}|[0-9a-f]{6}));/g,
  )) {
    found[name] = parse(hex);
  }
  return found;
};
const screen = tokens(css.slice(0, css.indexOf('@media print')));
const paper = { ...screen, ...tokens(css.slice(css.indexOf('@media print'))) };

/** A veil as it looks over something solid. */
const over = ([r, g, b, alpha]: Colour, [x, y, z]: Colour): Colour => [
  r * alpha + x * (1 - alpha),
  g * alpha + y * (1 - alpha),
  b * alpha + z * (1 - alpha),
  1,
];
const light = ([r, g, b]: Colour): number => luminance([r / 255, g / 255, b / 255]);
function contrast(a: Colour, b: Colour): number {
  const [most = 0, least = 0] = [light(a), light(b)].sort((x, y) => y - x);
  return (most + 0.05) / (least + 0.05);
}

/** One flat picture of each colour: the room it makes is as bright as rooms get. */
const ROOMS = [
  [255, 0, 0],
  [255, 200, 0],
  [0, 255, 0],
  [0, 255, 255],
  [0, 60, 255],
  [255, 0, 200],
].map((pixel) => parse(roomColour([...pixel, 255]) ?? ''));

const PAIRS = [
  ['ink', undefined],
  ['ink', 'panel'],
  ['ink', 'raised'],
  ['ink', 'film'],
  ['muted', undefined],
  ['muted', 'panel'],
  ['muted', 'raised'],
  ['muted', 'film'],
  ['accent', 'accent-soft'],
  ['on-accent', 'accent'],
  ['paper', 'ink'],
  ['paper', 'bad'],
  ['warn', 'warn-soft'],
  ['ok', 'ok-soft'],
  ['bad', 'bad-soft'],
  ['bad', undefined],
] as const;

describe('contrast (WCAG AA for text)', () => {
  const black: Colour = [0, 0, 0, 1];
  const white: Colour = [255, 255, 255, 1];

  it('measures the two ends of the scale', () => {
    expect(contrast(black, white)).toBeCloseTo(21);
    expect(contrast(white, white)).toBe(1);
  });

  it.each(PAIRS)('%s on %s', (text, surface) => {
    const look = (theme: Record<string, Colour>, room: Colour) => {
      const under = over(theme[surface ?? ''] ?? [0, 0, 0, 0], room);
      return contrast(over(theme[text] ?? under, under), under);
    };
    for (const room of [parse('#1a1917'), ...ROOMS]) {
      expect(look(screen, room)).toBeGreaterThanOrEqual(4.5);
    }
    expect(look(paper, white)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the room without work', () => {
  const hex = /--room-default:\s*(#[0-9a-f]{6});/.exec(css)?.[1] ?? '';
  const [r, g, b] = parse(hex);

  it('is a colour, not black or grey', () => {
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(40);
  });

  it('is no brighter than a room lit by work, so every word stays readable on it', () => {
    expect(luminance([r / 255, g / 255, b / 255])).toBeLessThanOrEqual(ROOM_LIGHT);
  });

  it('is what the page and the room fall back to', () => {
    expect(css).toContain('background-color: var(--room, var(--room-brand, var(--room-default)));');
    expect(css).toContain('background: var(--room-default);');
  });
});

describe('a box to tick', () => {
  const rule = (selector: string) =>
    css.slice(css.indexOf(selector), css.indexOf('}', css.indexOf(selector)));

  it('is drawn by the theme, never the system’s dark grey one', () => {
    const base = rule("input[type='checkbox'],\n  input[type='radio'] {\n    appearance");
    expect(base).toContain('appearance: none');
    // Big enough to see and hit: 28 px, with an edge made of the page's own ink.
    expect(base).toContain('inline-size: 1.75rem');
    expect(base).toContain('block-size: 1.75rem');
    expect(base).toContain('border: 2px solid color-mix(in srgb, var(--color-ink)');
  });

  it('turns the accent when on, with a tick in the colour its words use on the accent', () => {
    expect(rule("input[type='checkbox']:checked,\n  input[type='radio']:checked")).toContain(
      'background: var(--color-accent)',
    );
    expect(rule("input[type='checkbox']:checked::after")).toContain('var(--color-on-accent)');
    // That pair is held to 4.5:1 in every room by the contrast test above.
    expect(PAIRS).toContainEqual(['on-accent', 'accent']);
  });

  it('puts its label in a row at least 44 px tall, and has no old class that shrinks it', () => {
    expect(rule("label:has(> input[type='checkbox'])")).toContain('min-block-size: 2.75rem');
    const forms = globSync('src/ui/forms/*.tsx').filter((file) => !file.endsWith('.test.tsx'));
    for (const file of forms) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/type="checkbox"[^>]*className="size-5/);
    }
  });
});
