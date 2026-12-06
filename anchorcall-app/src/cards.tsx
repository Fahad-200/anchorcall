import React, { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { View, Text, Pressable, type ViewStyle } from 'react-native';
import { useTheme } from './theme';
import type { UiCardEvent } from './uiTypes';

type CardProps = { event: UiCardEvent; onAction?: (action: string) => void };
type CardBoundaryProps = { children: ReactNode; cardStyle: ViewStyle; danger: string };

class CardBoundary extends Component<CardBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AnchorCall card failed', error, info);
  }

  render() {
    return this.state.failed
      ? <View style={this.props.cardStyle} accessibilityRole="alert"><Text style={{ color: this.props.danger }}>This update could not be displayed.</Text></View>
      : this.props.children;
  }
}

const str = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;

function CardBody({ event, onAction }: CardProps) {
  const { theme, styles } = useTheme();
  const [actionFocused, setActionFocused] = useState(false);
  const props = event.props;
  const title = str(props.title, event.component);
  const body = str(props.body, str(props.description));
  const items = Array.isArray(props.items) ? props.items as unknown[] : [];
  const action = str(props.action);

  return <View style={styles.card} accessibilityRole="summary">
    <Text style={{ color: theme.colors.ink, fontFamily: theme.font.body, fontSize: 17, fontWeight: '700' }}>{title}</Text>
    {body ? <Text style={styles.subtitle}>{body}</Text> : null}
    {items.map((item, index) => <Text key={index} style={styles.subtitle}>•  {typeof item === 'string' ? item : JSON.stringify(item)}</Text>)}
    {action ? <Pressable accessibilityRole="button" accessibilityLabel={str(props.label, action)} onPress={() => onAction?.(action)} onFocus={() => setActionFocused(true)} onBlur={() => setActionFocused(false)} style={[styles.button, actionFocused && { borderWidth: 2, borderColor: theme.colors.focus }]}><Text style={styles.buttonText}>{str(props.label, action)}</Text></Pressable> : null}
  </View>;
}

export const GenerativeCard = React.memo(function GenerativeCard({ event, onAction }: CardProps) {
  const { theme, styles } = useTheme();
  if (event.version !== 1) return null;

  let rendered: ReactNode;
  switch (event.component) {
    case 'summary':
    case 'list':
    case 'detail':
    case 'choices':
    case 'confirm':
    case 'result':
    case 'status':
    case 'notice':
      rendered = <CardBody event={event} onAction={onAction} />;
      break;
    default:
      return null;
  }

  return <CardBoundary cardStyle={styles.card} danger={theme.colors.danger}>{rendered}</CardBoundary>;
});
