import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, type ViewStyle } from 'react-native';

export type ThemeMode = 'light' | 'dark';

const palettes = {
  dark: {
    canvas: '#111714', surface: 'rgba(31, 41, 36, 0.86)', elevated: 'rgba(42, 54, 47, 0.82)', elevated2: '#344239',
    ink: '#F1F0E9', muted: '#C1C7BE', subtle: '#9BA69C', line: 'rgba(224, 233, 222, 0.14)',
    brand: '#D2B88A', brandDark: '#B5996B', mint: '#B6CABC', mintSoft: 'rgba(134, 171, 145, 0.16)',
    safe: '#9BC7A7', safeSoft: 'rgba(89, 145, 103, 0.18)', warning: '#E4C184', warningSoft: 'rgba(173, 126, 48, 0.18)',
    danger: '#E7A29A', dangerSoft: 'rgba(173, 75, 68, 0.2)', focus: '#EAD19F', white: '#FFFFFF', black: '#131813',
    glow: 'rgba(205, 183, 139, 0.09)',
  },
  light: {
    canvas: '#F2F0E9', surface: 'rgba(255, 255, 252, 0.78)', elevated: 'rgba(247, 246, 239, 0.92)', elevated2: '#E8E5DB',
    ink: '#202720', muted: '#56625A', subtle: '#68746A', line: 'rgba(45, 57, 47, 0.14)',
    brand: '#806A48', brandDark: '#685435', mint: '#456B55', mintSoft: 'rgba(85, 133, 99, 0.11)',
    safe: '#34764E', safeSoft: 'rgba(69, 133, 88, 0.12)', warning: '#8A621F', warningSoft: 'rgba(171, 124, 43, 0.12)',
    danger: '#A34A43', dangerSoft: 'rgba(183, 75, 65, 0.1)', focus: '#88672A', white: '#FFFFFF', black: '#172019',
    glow: 'rgba(147, 124, 83, 0.08)',
  },
} as const;

export function createTheme(mode: ThemeMode) {
  const colors = palettes[mode];
  return {
    mode,
    colors,
    radius: { card: 26, panel: 19, control: 14, pill: 999 },
    spacing: { xxs: 4, xs: 8, sm: 12, md: 18, lg: 24, xl: 32, xxl: 44 },
    maxWidth: 1540,
    type: { micro: 11, label: 12, body: 15, title: 23, display: 42 },
    font: {
      body: Platform.select({ web: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', default: 'sans-serif' }) || 'sans-serif',
      display: Platform.select({ web: '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, serif', default: 'serif' }) || 'serif',
    },
  } as const;
}

export type AppTheme = ReturnType<typeof createTheme>;

export function createStyles(theme: AppTheme) {
  const { colors } = theme;
  const webBoxSizing = Platform.OS === 'web' ? { boxSizing: 'border-box' } as unknown as ViewStyle : {};
  const webGlass = Platform.OS === 'web'
    ? { backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as unknown as ViewStyle
    : {};
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.canvas, overflow: 'hidden' },
    glowTop: { position: 'absolute', top: -210, right: -110, width: 430, height: 430, borderRadius: 215, backgroundColor: colors.glow },
    glowBottom: { position: 'absolute', bottom: -250, left: -140, width: 470, height: 470, borderRadius: 235, backgroundColor: colors.glow },
    page: { ...webBoxSizing, width: '100%', maxWidth: theme.maxWidth, alignSelf: 'center', paddingVertical: theme.spacing.lg, gap: theme.spacing.lg },
    fullWidth: { ...webBoxSizing, alignSelf: 'stretch' },
    panel: { ...webBoxSizing, ...webGlass, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: theme.radius.card, padding: theme.spacing.lg, gap: theme.spacing.md, shadowColor: colors.black, shadowOpacity: theme.mode === 'dark' ? 0.2 : 0.08, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 4 },
    card: { ...webBoxSizing, ...webGlass, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: theme.radius.card, padding: theme.spacing.lg, gap: theme.spacing.md, shadowColor: colors.black, shadowOpacity: 0.06, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 2 },
    panelInset: { ...webBoxSizing, ...webGlass, backgroundColor: colors.elevated, borderColor: colors.line, borderWidth: 1, borderRadius: theme.radius.panel, padding: theme.spacing.md, gap: theme.spacing.sm },
    title: { color: colors.ink, fontFamily: theme.font.display, fontSize: theme.type.display, lineHeight: 48, fontWeight: '600', letterSpacing: -1.2 },
    heading: { color: colors.ink, fontFamily: theme.font.body, fontSize: theme.type.title, fontWeight: '700', letterSpacing: -0.35 },
    subtitle: { color: colors.muted, fontFamily: theme.font.body, fontSize: theme.type.body, lineHeight: 23 },
    label: { color: colors.subtle, fontFamily: theme.font.body, fontSize: theme.type.label, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
    eyebrow: { color: colors.brand, fontFamily: theme.font.body, fontSize: theme.type.label, fontWeight: '800', letterSpacing: 1.6 },
    button: { minHeight: 50, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderRadius: theme.radius.control, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
    buttonSecondary: { backgroundColor: colors.elevated2, borderWidth: 1, borderColor: colors.line },
    buttonDanger: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.danger },
    buttonText: { color: colors.black, fontFamily: theme.font.body, fontSize: 15, fontWeight: '800' },
    buttonTextLight: { color: colors.ink, fontFamily: theme.font.body, fontSize: 15, fontWeight: '700' },
    input: { minHeight: 50, borderColor: colors.line, borderWidth: 1, borderRadius: theme.radius.control, paddingHorizontal: 15, paddingVertical: 12, backgroundColor: colors.elevated, color: colors.ink, fontFamily: theme.font.body, fontSize: 15 },
    row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
    divider: { height: 1, backgroundColor: colors.line },
    themeToggle: { minHeight: 46, paddingHorizontal: 15, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  });
}

type ThemeContextValue = { mode: ThemeMode; theme: AppTheme; styles: ReturnType<typeof createStyles>; toggleTheme: () => void };
const ThemeContext = createContext<ThemeContextValue | null>(null);
const THEME_STORAGE_KEY = 'anchorcall.theme-mode';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>('dark');

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(THEME_STORAGE_KEY).then((saved) => {
      if (mounted && (saved === 'light' || saved === 'dark')) setMode(saved);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  const toggleTheme = useCallback(() => {
    setMode((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      void AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => undefined);
      return next;
    });
  }, []);

  const value = useMemo(() => {
    const theme = createTheme(mode);
    return { mode, theme, styles: createStyles(theme), toggleTheme };
  }, [mode, toggleTheme]);

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('ThemeProvider missing');
  return value;
}
