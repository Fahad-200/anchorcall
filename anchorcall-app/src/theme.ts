import { StyleSheet } from 'react-native';

export const theme = {
  colors: {
    canvas: '#07110F', surface: '#0E1B18', elevated: '#132520', elevated2: '#192E27',
    ink: '#F2F8F3', muted: '#A1B4AA', subtle: '#6D8278', line: '#294038',
    brand: '#C7FF55', brandDark: '#8BCB2B', mint: '#76E8C2', mintSoft: '#123D32',
    safe: '#65E6AC', safeSoft: '#102F26', warning: '#FFC56B', warningSoft: '#3B2D15',
    danger: '#FF777A', dangerSoft: '#3A1C20', focus: '#FFE17B', white: '#FFFFFF', black: '#020706',
  },
  radius: { card: 24, panel: 18, control: 14, pill: 999 },
  spacing: { xxs: 4, xs: 8, sm: 12, md: 18, lg: 24, xl: 32, xxl: 44 },
  maxWidth: 1480,
  type: { micro: 11, label: 12, body: 15, title: 22, display: 38 },
} as const;

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas },
  page: { width: '100%', maxWidth: theme.maxWidth, alignSelf: 'center', padding: theme.spacing.lg, gap: theme.spacing.lg },
  panel: { backgroundColor: theme.colors.surface, borderColor: theme.colors.line, borderWidth: 1, borderRadius: theme.radius.card, padding: theme.spacing.lg, gap: theme.spacing.md },
  card: { backgroundColor: theme.colors.surface, borderColor: theme.colors.line, borderWidth: 1, borderRadius: theme.radius.card, padding: theme.spacing.lg, gap: theme.spacing.md },
  panelInset: { backgroundColor: theme.colors.elevated, borderColor: theme.colors.line, borderWidth: 1, borderRadius: theme.radius.panel, padding: theme.spacing.md, gap: theme.spacing.sm },
  title: { color: theme.colors.ink, fontSize: theme.type.display, lineHeight: 43, fontWeight: '800', letterSpacing: -1.2 },
  heading: { color: theme.colors.ink, fontSize: theme.type.title, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: theme.colors.muted, fontSize: theme.type.body, lineHeight: 23 },
  label: { color: theme.colors.muted, fontSize: theme.type.label, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  eyebrow: { color: theme.colors.brand, fontSize: theme.type.label, fontWeight: '900', letterSpacing: 1.8 },
  button: { minHeight: 50, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.sm, borderRadius: theme.radius.control, backgroundColor: theme.colors.brand, alignItems: 'center', justifyContent: 'center' },
  buttonSecondary: { backgroundColor: theme.colors.elevated2, borderWidth: 1, borderColor: theme.colors.line },
  buttonDanger: { backgroundColor: theme.colors.dangerSoft, borderWidth: 1, borderColor: '#71353A' },
  buttonText: { color: theme.colors.black, fontSize: 15, fontWeight: '900' },
  buttonTextLight: { color: theme.colors.ink, fontSize: 15, fontWeight: '800' },
  input: { minHeight: 50, borderColor: theme.colors.line, borderWidth: 1, borderRadius: theme.radius.control, paddingHorizontal: 15, paddingVertical: 12, backgroundColor: theme.colors.elevated, color: theme.colors.ink, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.spacing.sm },
  divider: { height: 1, backgroundColor: theme.colors.line },
});
