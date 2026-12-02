import { useColorScheme, type TextStyle } from 'react-native';

/**
 * "Wristband" look: festival flyer / sticker sheet. Paper and ink, hard
 * shadows, acid lime as the action colour. See design/mockups/.
 */
export type Theme = {
  dark: boolean;
  /** Page. */
  background: string;
  /** Cards and controls. */
  surface: string;
  /** Inputs, quiet fills. */
  surfaceAlt: string;
  text: string;
  muted: string;
  faint: string;
  /** Hairline separators. */
  border: string;
  /** Strong outlines and hard shadows. */
  ink: string;
  /** Main action fill (lime). Text on it is `onPrimary`. */
  primary: string;
  primarySoft: string;
  onPrimary: string;
  /** Coloured text links. */
  link: string;
  danger: string;
  dangerSoft: string;
  success: string;
  warning: string;
  ring: string;
};

/** Brand colours, the same in both modes. */
export const palette = {
  ink: '#141414',
  paper: '#F2ECDF',
  lime: '#C8FF1A',
  pink: '#FF5CB8',
  amber: '#FFB81F',
  cobalt: '#3150FF',
  sky: '#8FE9FF',
  orange: '#FF6A3D',
  red: '#FF2F4E',
  green: '#18C46B',
} as const;

const dark: Theme = {
  dark: true,
  background: '#121211',
  surface: '#1D1D1B',
  surfaceAlt: '#282826',
  text: '#F2ECDF',
  muted: 'rgba(242,236,223,0.62)',
  faint: 'rgba(242,236,223,0.38)',
  border: 'rgba(242,236,223,0.13)',
  ink: '#F2ECDF',
  primary: palette.lime,
  primarySoft: 'rgba(200,255,26,0.14)',
  onPrimary: palette.ink,
  link: palette.lime,
  danger: '#FF4560',
  dangerSoft: 'rgba(255,47,78,0.18)',
  success: '#2BD67B',
  warning: palette.amber,
  ring: 'rgba(242,236,223,0.13)',
};

const light: Theme = {
  dark: false,
  background: palette.paper,
  surface: '#FFFDF8',
  surfaceAlt: '#E8E1D2',
  text: palette.ink,
  muted: 'rgba(20,20,20,0.62)',
  faint: 'rgba(20,20,20,0.38)',
  border: 'rgba(20,20,20,0.12)',
  ink: palette.ink,
  primary: palette.lime,
  primarySoft: 'rgba(200,255,26,0.45)',
  onPrimary: palette.ink,
  link: palette.cobalt,
  danger: '#E8183F',
  dangerSoft: 'rgba(255,47,78,0.14)',
  success: '#0E9F55',
  warning: '#A86A00',
  ring: 'rgba(20,20,20,0.1)',
};

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? dark : light;
}

/** Bundled font files (assets/fonts). Never combine with fontWeight. */
export const fonts = {
  display: 'ArchivoBlack-Regular',
  heavy: 'Archivo-Heavy',
  extraBold: 'Archivo-ExtraBold',
  bold: 'Archivo-Bold',
  semiBold: 'Archivo-SemiBold',
  medium: 'Archivo-Medium',
} as const;

/** Type presets. Colour is left to the caller. */
export const type = {
  /** Big poster titles. */
  display: (size: number): TextStyle => ({
    fontFamily: fonts.display,
    fontSize: size,
    lineHeight: Math.round(size * 1.02),
    textTransform: 'uppercase',
    letterSpacing: -size * 0.015,
  }),
  /** Small all-caps labels: buttons, section headers, tags. */
  label: (size = 12, spacing = 0.06): TextStyle => ({
    fontFamily: fonts.heavy,
    fontSize: size,
    textTransform: 'uppercase',
    letterSpacing: size * spacing,
  }),
  /** Names, row titles. */
  title: (size = 14): TextStyle => ({
    fontFamily: fonts.heavy,
    fontSize: size,
  }),
  body: (size = 14): TextStyle => ({
    fontFamily: fonts.semiBold,
    fontSize: size,
    lineHeight: Math.round(size * 1.38),
  }),
  meta: (size = 11.5): TextStyle => ({
    fontFamily: fonts.bold,
    fontSize: size,
  }),
} as const;

/** Hard offset shadow, the signature of the look. */
export function hardShadow(color: string, offset = 3) {
  return { boxShadow: `${offset}px ${offset}px 0px ${color}` } as const;
}

/** Colors a member can pick. Unique within a group. */
export const MEMBER_COLORS = [
  palette.lime,
  palette.pink,
  palette.amber,
  palette.cobalt,
  palette.sky,
  palette.orange,
  '#A970FF',
  palette.green,
  '#FFB4A2',
  '#FFFFFF',
] as const;

/**
 * Pre-redesign palette mapped to the closest new colour, one to one so no two
 * people in a crew end up sharing a colour after the update.
 */
const OLD_TO_NEW: Record<string, string> = {
  '#00D084': palette.green,
  '#4C8DFF': palette.cobalt,
  '#FF4FA3': palette.pink,
  '#FFD447': palette.amber,
  '#A970FF': '#A970FF',
  '#00C2D1': palette.sky,
  '#FF5C5C': '#FFB4A2',
  '#8BD346': palette.lime,
  '#FF9F1C': palette.orange,
  '#C9A27E': '#FFFFFF',
};

/** Map a colour from the old palette to its new counterpart. */
export function migrateColor(color: string): string {
  return OLD_TO_NEW[color.toUpperCase()] ?? color;
}

/** Ink or white, whichever reads better on the given hex color. */
export function textOn(hex: string): string {
  const value = hex.replace('#', '');
  if (value.length < 6) {
    return palette.ink;
  }
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.42 ? palette.ink : '#FFFFFF';
}
