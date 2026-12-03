// Colour tokens for light and dark mode, used ONLY by tailwind.config.ts.
//
// Brand colours (pine, mint, cream …) are RGB channel variables
// (`--c-pine: 23 77 58`) so `bg-pine/20` keeps working. The light values are
// the original brand hex codes, so light mode renders exactly as before.
// The dark values live in app/globals.css (`.dark { … }`).
//
// Tailwind's light status tints (bg-amber-50, text-red-700, border-sky-200 …)
// are switched here too: in dark mode the pale backgrounds become dark tints,
// the dark text shades become light ones and the borders get darker, so the
// many status boxes and badges stay legible without touching every page.
import colors from 'tailwindcss/colors';

type ColorFn = (args: { opacityValue?: string }) => string;

const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

/** `colors` – used by bg/border/ring/fill/stroke/gradients */
export const brandColors = {
  pine: { DEFAULT: v('pine'), dark: v('pine-dark') },
  sage: v('sage'),
  mint: v('mint'),
  lime: v('lime'),
  cream: v('cream'),
  'warm-cream': v('cream'),
  charcoal: v('charcoal'),
  'muted-grey': v('muted-grey'),
};

/** `text-*` – light in dark mode */
export const brandTextColor = {
  pine: { DEFAULT: v('t-pine'), dark: v('t-pine-dark') },
  sage: v('t-sage'),
  mint: v('t-mint'),
  lime: v('t-lime'),
  cream: v('t-cream'),
  'warm-cream': v('t-cream'),
  charcoal: v('t-charcoal'),
  'muted-grey': v('t-muted-grey'),
};

/**
 * `bg-white` is the card/panel surface. In dark mode it becomes the dark
 * surface colour. Faint white overlays on green panels (`bg-white/10`,
 * `bg-white/15`) stay real white so they keep working on dark backgrounds.
 */
const surface: ColorFn = ({ opacityValue }) => {
  const n = Number(opacityValue);
  if (opacityValue !== undefined && !Number.isNaN(n) && n < 0.5) return `rgb(255 255 255 / ${opacityValue})`;
  return `rgb(var(--c-surface) / ${opacityValue ?? 1})`;
};

export const brandBackgroundColor = { white: surface as unknown as string };

// ---- Tailwind status tints -------------------------------------------------

type Shade = '50' | '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | '950';
type Palette = Record<Shade, string>;

const PALETTES = [
  'gray', 'slate', 'zinc', 'neutral', 'stone',
  'red', 'rose', 'pink', 'orange', 'amber', 'yellow', 'green', 'emerald', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia',
] as const;
const NEUTRALS = new Set<string>(['gray', 'slate', 'zinc', 'neutral', 'stone']);

const BG_SHADES: Shade[] = ['50', '100', '200'];
const TEXT_SHADES: Shade[] = ['500', '600', '700', '800', '900', '950'];
const BORDER_SHADES: Shade[] = ['100', '200', '300', '400'];

/** Dark surface (#16231e) the tints are mixed into */
const DARK_SURFACE: [number, number, number] = [22, 35, 30];

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const channels = (rgb: [number, number, number]) => rgb.map((c) => Math.round(c)).join(' ');
const mix = (hex: string, amount: number) => {
  const c = hexToRgb(hex);
  return channels(c.map((x, i) => x * amount + DARK_SURFACE[i] * (1 - amount)) as [number, number, number]);
};

const palette = (name: string) => (colors as unknown as Record<string, Palette>)[name];

/** Dark-mode value for one tint token */
const darkTint = (kind: 'bg' | 'tx' | 'bd', name: string, shade: Shade) => {
  const p = palette(name);
  const neutral = NEUTRALS.has(name);
  if (kind === 'bg') {
    const amount = { '50': 0.24, '100': 0.32, '200': 0.42 }[shade as '50' | '100' | '200'];
    return mix(neutral ? p['500'] : p['700'], neutral ? amount * 0.8 : amount);
  }
  if (kind === 'tx') {
    const to: Record<string, Shade> = { '500': '400', '600': '300', '700': '300', '800': '200', '900': '200', '950': '100' };
    return channels(hexToRgb(p[to[shade]]));
  }
  const amount = { '100': 0.3, '200': 0.42, '300': 0.52, '400': 0.62 }[shade as '100' | '200' | '300' | '400'];
  return mix(neutral ? p['400'] : p['500'], amount);
};

const tokenName = (kind: string, name: string, shade: string) => `--${kind}-${name}-${shade}`;

const buildMap = (kind: 'bg' | 'tx' | 'bd', shades: Shade[]) =>
  Object.fromEntries(
    PALETTES.map((name) => [name, Object.fromEntries(shades.map((s) => [s, `rgb(var(${tokenName(kind, name, s)}) / <alpha-value>)`]))])
  );

export const tintBackgroundColor = buildMap('bg', BG_SHADES);
export const tintTextColor = buildMap('tx', TEXT_SHADES);
export const tintBorderColor = buildMap('bd', BORDER_SHADES);

const lightVars: Record<string, string> = {};
const darkVars: Record<string, string> = {};
for (const name of PALETTES) {
  const p = palette(name);
  for (const [kind, shades] of [['bg', BG_SHADES], ['tx', TEXT_SHADES], ['bd', BORDER_SHADES]] as const) {
    for (const s of shades) {
      lightVars[tokenName(kind, name, s)] = channels(hexToRgb(p[s]));
      darkVars[tokenName(kind, name, s)] = darkTint(kind, name, s);
    }
  }
}

/** Injected via addBase in tailwind.config.ts */
export const darkModeTokens = { ':root': lightVars, '.dark': darkVars };
