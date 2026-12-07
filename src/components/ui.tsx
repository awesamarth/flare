import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fonts,
  hardShadow,
  palette,
  textOn,
  type,
  useTheme,
  type Theme,
} from '../theme';
import { Icon, type IconName } from './Icon';

/**
 * One control language: 2 px ink border, 3 px hard shadow, 12 px corners.
 * Pressing sinks a control into its shadow.
 */
export const BORDER = 2;
const SHADOW = 3;

/** `black` / `white` are fixed colours for use on bright cards (pink, amber). */
type Variant =
  | 'primary'
  | 'secondary'
  | 'danger'
  | 'ghost'
  | 'ink'
  | 'black'
  | 'white'
  | 'ghostDanger';
type Size = 'sm' | 'md' | 'lg';

function colorsFor(theme: Theme, variant: Variant) {
  switch (variant) {
    case 'primary':
      return { bg: palette.lime, fg: palette.ink, border: theme.ink };
    case 'danger':
      return { bg: palette.red, fg: '#FFFFFF', border: theme.ink };
    case 'ink':
      return { bg: theme.ink, fg: theme.background, border: theme.ink };
    case 'black':
      return { bg: palette.ink, fg: palette.lime, border: palette.ink };
    case 'white':
      return { bg: '#FFFFFF', fg: palette.ink, border: palette.ink };
    case 'ghost':
      return { bg: 'transparent', fg: theme.text, border: 'transparent' };
    case 'ghostDanger':
      return { bg: 'transparent', fg: theme.danger, border: 'transparent' };
    default:
      return { bg: theme.surface, fg: theme.text, border: theme.ink };
  }
}

/** Sinks on press. Shared by buttons, chips and anything tappable that's raised. */
export function pressedStyle(
  pressed: boolean,
  shadow: string,
  offset = SHADOW,
) {
  return pressed
    ? { transform: [{ translateX: offset }, { translateY: offset }] }
    : hardShadow(shadow, offset);
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: IconName;
  /** Unread or pending count shown as a small ink chip. */
  count?: number;
  variant?: Variant;
  size?: Size;
  /** @deprecated use size="sm" */
  compact?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export function Button({
  label,
  onPress,
  icon,
  count,
  variant = 'primary',
  size,
  compact,
  disabled,
  loading,
  style,
  accessibilityLabel,
}: ButtonProps) {
  const theme = useTheme();
  const inactive = !!(disabled || loading);
  // Disabled reads as switched off (flat grey), not as a faded colour.
  const ghost = variant === 'ghost' || variant === 'ghostDanger';
  const c = disabled
    ? {
        bg: ghost ? 'transparent' : theme.surfaceAlt,
        fg: theme.faint,
        border: ghost ? 'transparent' : theme.faint,
      }
    : colorsFor(theme, variant);
  const resolved: Size = size ?? (compact ? 'sm' : 'md');
  const flat = ghost || inactive;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: inactive }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        sizeStyles[resolved],
        { backgroundColor: c.bg, borderColor: c.border },
        flat || disabled
          ? null
          : pressedStyle(
              pressed,
              variant === 'black' || variant === 'white'
                ? palette.ink
                : theme.ink,
            ),
        loading && styles.inactive,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={c.fg} />
      ) : (
        <>
          {icon ? (
            <Icon name={icon} color={c.fg} size={resolved === 'lg' ? 22 : 18} />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              type.label(
                resolved === 'lg' ? 15 : resolved === 'sm' ? 11.5 : 12.5,
              ),
              { color: c.fg },
            ]}
          >
            {label}
          </Text>
          {count ? <Count count={count} inverted={variant === 'ink'} /> : null}
        </>
      )}
    </Pressable>
  );
}

/** Square icon-only control (back, close, more). */
export function IconButton({
  icon,
  onPress,
  accessibilityLabel,
  variant = 'secondary',
  size = 40,
  style,
}: {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  variant?: Variant;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const c = colorsFor(theme, variant);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.iconButton,
        {
          width: size,
          height: size,
          backgroundColor: c.bg,
          borderColor: c.border,
        },
        variant === 'ghost' ? null : pressedStyle(pressed, theme.ink),
        style,
      ]}
    >
      <Icon name={icon} color={c.fg} size={Math.round(size * 0.48)} />
    </Pressable>
  );
}

/** Small header pill. Same language as buttons, shorter. */
export function Chip({
  children,
  onPress,
  onPressIn,
  onPressOut,
  disabled,
  accessibilityLabel,
  background,
  borderColor,
  shadowColor,
  pressed: forcePressed,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
  background?: string;
  borderColor?: string;
  shadowColor?: string;
  /** Hold-to-confirm controls stay sunk while held. */
  pressed?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      hitSlop={6}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: background ?? theme.surface,
          borderColor: borderColor ?? theme.ink,
        },
        pressedStyle(pressed || !!forcePressed, shadowColor ?? theme.ink),
        disabled && styles.inactive,
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

export function ChipText({
  children,
  color,
}: {
  children: React.ReactNode;
  color: string;
}) {
  return (
    <Text numberOfLines={1} style={[type.label(11.5, 0.07), { color }]}>
      {children}
    </Text>
  );
}

/** Count chip: unread messages, requests. Ink square, never a red blob. */
export function Count({
  count,
  inverted,
}: {
  count: number;
  /** On an ink background. */
  inverted?: boolean;
}) {
  const theme = useTheme();
  if (count <= 0) {
    return null;
  }
  return (
    <View
      style={[
        styles.count,
        { backgroundColor: inverted ? theme.background : palette.ink },
      ]}
    >
      <Text
        style={[
          styles.countText,
          { color: inverted ? theme.text : palette.paper },
        ]}
      >
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  );
}

/** @deprecated name kept for older call sites. */
export const Badge = Count;

export function Avatar({
  name,
  color,
  size = 40,
  dimmed,
}: {
  name?: string;
  color: string;
  size?: number;
  dimmed?: boolean;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
          borderColor: theme.ink,
        },
        dimmed && styles.dimmed,
      ]}
    >
      <Text
        style={{
          fontFamily: fonts.display,
          color: textOn(color),
          fontSize: Math.round(size * 0.42),
        }}
      >
        {(name ?? '?').slice(0, 1).toUpperCase()}
      </Text>
    </View>
  );
}

export function ColorPicker({
  colors,
  value,
  taken,
  onChange,
}: {
  colors: readonly string[];
  value: string;
  taken?: Set<string>;
  onChange: (color: string) => void;
}) {
  const theme = useTheme();
  return (
    <View style={styles.colorRow}>
      {colors.map(color => {
        const selected = color === value;
        const unavailable = taken?.has(color) && !selected;
        return (
          <Pressable
            key={color}
            accessibilityRole="radio"
            accessibilityState={{ selected, disabled: unavailable }}
            accessibilityLabel={`Color ${color}${unavailable ? ', taken' : ''}`}
            disabled={unavailable}
            onPress={() => onChange(color)}
            hitSlop={4}
            style={[
              styles.swatch,
              { backgroundColor: color, borderColor: theme.ink },
              selected && {
                boxShadow: `0 0 0 3px ${theme.background}, 0 0 0 5px ${theme.ink}`,
              },
              unavailable && styles.unavailable,
            ]}
          />
        );
      })}
    </View>
  );
}

export function Card({
  children,
  style,
  flat,
  background,
  edge,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** No hard shadow, for cards inside cards or long lists. */
  flat?: boolean;
  background?: string;
  /** Border and shadow colour, e.g. red while an SOS is on. */
  edge?: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: background ?? theme.surface,
          borderColor: edge ?? theme.ink,
        },
        flat ? null : hardShadow(edge ?? theme.ink, 4),
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function SectionTitle({
  children,
  style,
}: {
  children: string;
  style?: StyleProp<TextStyle>;
}) {
  const theme = useTheme();
  return (
    <Text style={[styles.section, { color: theme.muted }, style]}>
      {children}
    </Text>
  );
}

/** Tilted lime label. Decoration only, never on something tappable. */
export function Sticker({
  label,
  color = palette.lime,
  rotate = -4,
}: {
  label: string;
  color?: string;
  rotate?: number;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.sticker,
        {
          backgroundColor: color,
          borderColor: theme.ink,
          transform: [{ rotate: `${rotate}deg` }],
        },
      ]}
    >
      <Text style={[type.label(10.5, 0.16), { color: palette.ink }]}>
        {label}
      </Text>
    </View>
  );
}

/** Screen header: square back button, poster title, optional right control. */
export function TopBar({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: React.ReactNode;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 10 }]}>
      {onBack ? (
        <IconButton icon="back" onPress={onBack} accessibilityLabel="Back" />
      ) : null}
      <View style={styles.flex}>
        <Text
          numberOfLines={1}
          style={[type.display(21), { color: theme.text }]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            style={[type.meta(11.5), styles.subtitle, { color: theme.muted }]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** Text field in the same language (flat: fields don't need a shadow). */
export const Field = React.forwardRef<TextInput, TextInputProps>(function Field(
  { style, ...props },
  ref,
) {
  const theme = useTheme();
  return (
    <TextInput
      ref={ref}
      placeholderTextColor={theme.faint}
      selectionColor={theme.dark ? palette.lime : palette.cobalt}
      {...props}
      style={[
        styles.field,
        {
          color: theme.text,
          backgroundColor: theme.surface,
          borderColor: theme.ink,
        },
        style,
      ]}
    />
  );
});

/** A row inside a card, separated by hairlines. */
export function Row({
  children,
  onPress,
  onLongPress,
  last,
  accessibilityLabel,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  onLongPress?: () => void;
  last?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const base = [
    styles.row,
    !last && { borderBottomWidth: 1.5, borderBottomColor: theme.border },
    style,
  ];
  if (!onPress) {
    return <View style={base}>{children}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [base, pressed && { opacity: 0.6 }]}
    >
      {children}
    </Pressable>
  );
}

const sizeStyles = StyleSheet.create({
  sm: { height: 40, paddingHorizontal: 12 },
  md: { height: 48, paddingHorizontal: 16 },
  lg: { height: 56, paddingHorizontal: 20 },
});

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  dimmed: { opacity: 0.45 },
  unavailable: { opacity: 0.22 },
  inactive: { opacity: 0.45 },
  button: {
    borderWidth: BORDER,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  iconButton: {
    borderWidth: BORDER,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chip: {
    height: 34,
    paddingHorizontal: 11,
    borderWidth: BORDER,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  count: {
    minWidth: 20,
    height: 20,
    borderRadius: 6,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { fontFamily: fonts.heavy, fontSize: 11 },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: BORDER,
  },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  swatch: { width: 36, height: 36, borderRadius: 18, borderWidth: BORDER },
  card: { borderRadius: 18, borderWidth: BORDER, padding: 15 },
  section: { ...type.label(10.5, 0.14), marginBottom: 9 },
  sticker: {
    alignSelf: 'flex-start',
    borderWidth: BORDER,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  field: {
    minHeight: 48,
    borderWidth: BORDER,
    borderRadius: 12,
    paddingHorizontal: 13,
    fontFamily: fonts.semiBold,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
  },
  subtitle: { marginTop: 2 },
});
