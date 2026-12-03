export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  mode: ThemeMode;
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentText: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
}

export const lightPalette: ThemePalette = {
  mode: 'light',
  background: '#F6F8FB',
  surface: '#FFFFFF',
  surfaceElevated: '#FFFFFF',
  surfaceMuted: '#EEF2F7',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  textPrimary: '#0F172A',
  textSecondary: '#334155',
  textMuted: '#64748B',
  accent: '#0284C7',
  accentHover: '#0369A1',
  accentSoft: '#E0F2FE',
  accentText: '#FFFFFF',
  success: '#059669',
  successSoft: '#D1FAE5',
  warning: '#D97706',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
  info: '#0891B2',
  infoSoft: '#CFFAFE',
};

export const darkPalette: ThemePalette = {
  mode: 'dark',
  background: '#090E17',
  surface: '#111827',
  surfaceElevated: '#162032',
  surfaceMuted: '#1E293B',
  border: '#233044',
  borderStrong: '#334155',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  accent: '#38BDF8',
  accentHover: '#0EA5E9',
  accentSoft: 'rgba(56, 189, 248, 0.14)',
  accentText: '#082F49',
  success: '#10B981',
  successSoft: 'rgba(16, 185, 129, 0.14)',
  warning: '#F59E0B',
  warningSoft: 'rgba(245, 158, 11, 0.14)',
  danger: '#F87171',
  dangerSoft: 'rgba(248, 113, 113, 0.14)',
  info: '#22D3EE',
  infoSoft: 'rgba(34, 211, 238, 0.14)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  xl: 18,
  full: 9999,
} as const;

export const typography = {
  fontFamilySans: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  fontFamilyMono: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, monospace",
  sizes: {
    xs: 12,
    sm: 14,
    md: 16,
    lg: 18,
    xl: 22,
    xxl: 28,
    hero: 44,
  },
} as const;

export const buttonSizes = {
  sm: { height: 36, paddingHorizontal: 12, fontSize: 13 },
  md: { height: 44, paddingHorizontal: 18, fontSize: 15 },
  lg: { height: 52, paddingHorizontal: 24, fontSize: 16 },
} as const;
