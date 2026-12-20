import { Colors, Type } from '@/constants/theme';

/** WCAG 2.1 contrast, https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio, on `#rrggbb` and `rgba(r, g, b, a)`. */
type Rgb = [number, number, number];

function parse(color: string): { rgb: Rgb; alpha: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!rgba) throw new Error(`Unknown colour ${color}`);
  const [r, g, b, a = '1'] = rgba[1].split(',').map((part) => part.trim());
  return { rgb: [Number(r), Number(g), Number(b)], alpha: Number(a) };
}

/** What the eye sees when `color` is drawn over a solid `background`. */
function over(color: string, background: string): Rgb {
  const { rgb, alpha } = parse(color);
  const behind = parse(background).rgb;
  return rgb.map((c, i) => c * alpha + behind[i] * (1 - alpha)) as Rgb;
}

function luminance([r, g, b]: Rgb) {
  const [lr, lg, lb] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

function contrast(foreground: string, background: Rgb | string) {
  const a = luminance(over(foreground, '#000000'));
  const b = luminance(typeof background === 'string' ? over(background, '#000000') : background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const TextColors = [
  'text',
  'textSecondary',
  'tint',
  'accent',
  'highlight',
  'danger',
  'success',
] as const;

describe.each([
  ['light', Colors.light],
  ['dark', Colors.dark],
] as const)('%s theme contrast', (_name, theme) => {
  // The surfaces text sits on. The input fill is translucent, so it is drawn over the page and over a card.
  const surfaces: Record<string, Rgb> = {
    page: over(theme.background, '#000000'),
    card: over(theme.backgroundElement, '#000000'),
    selected: over(theme.backgroundSelected, '#000000'),
    'input on the page': over(theme.inputFill, theme.background),
    'input on a card': over(theme.inputFill, theme.backgroundElement),
    'time box on a card': over(theme.timeFill, theme.backgroundElement),
    'time box on the page': over(theme.timeFill, theme.background),
  };

  describe.each(TextColors)('%s text', (color) => {
    it.each(Object.keys(surfaces))('reads on the %s (at least 4.5:1, WCAG AA)', (surface) => {
      expect(contrast(theme[color], surfaces[surface])).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('reads on a main action: the text on a button is at least 4.5:1', () => {
    expect(contrast(theme.onTint, theme.tint)).toBeGreaterThanOrEqual(4.5);
  });

  it('shows the off state of a switch against the card: the track is at least 3:1', () => {
    // The dark mode switch draws its off track in this colour. WCAG asks 3:1 for the parts of a control.
    expect(contrast(theme.textSecondary, surfaces.card)).toBeGreaterThanOrEqual(3);
  });
});

describe('the type scale', () => {
  it.each(Object.entries(Type))(
    '%s has a line at least as tall as its letters, so nothing is cut off',
    (_name, style) => {
      expect(style.lineHeight).toBeGreaterThanOrEqual(style.fontSize);
    },
  );

  it.each(['display', 'headlineLg', 'headlineMd'] as const)(
    'gives the poster capitals in %s room above the letters when a title wraps',
    (name) => {
      const { fontSize, lineHeight } = Type[name];
      expect(lineHeight / fontSize).toBeGreaterThanOrEqual(1.1);
    },
  );
});
