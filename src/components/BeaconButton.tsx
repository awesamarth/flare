import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { sendBeacon } from '../services/mesh';
import { palette, type, useTheme } from '../theme';
import { Icon } from './Icon';
import { BORDER, pressedStyle } from './ui';
import { ask } from '../lib/ask';

/** The main Home action: call the crew to where we're standing, or end it. */
export function BeaconButton({
  groupId,
  groupName,
  active,
  since,
  disabled,
  style,
}: {
  groupId: string;
  groupName: string;
  /** Our own beacon is live in this crew. */
  active: boolean;
  /** "2m ago" while active. */
  since?: string;
  disabled: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);

  const send = async (on: boolean) => {
    setBusy(true);
    try {
      await sendBeacon(groupId, on);
    } catch (error) {
      ask(
        "Beacon didn't send",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    ask(
      'Call the crew to you?',
      `Everyone in ${groupName} gets an alert to come to where you're standing now. It ends on its own after 30 minutes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call the crew', onPress: () => send(true) },
      ],
    );

  // Live: ink with a lime edge, so it reads as "on" from across the screen.
  const bg = disabled ? theme.surfaceAlt : active ? palette.ink : palette.lime;
  const fg = disabled ? theme.faint : active ? palette.lime : palette.ink;
  const edge = disabled ? theme.faint : active ? palette.lime : theme.ink;
  const inactive = disabled || busy;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        active ? 'End beacon' : 'Beacon: call the crew to you'
      }
      accessibilityState={{ disabled: inactive }}
      disabled={inactive}
      onPress={active ? () => send(false) : confirm}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: bg, borderColor: edge },
        disabled ? null : pressedStyle(pressed, edge),
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          <Icon name="beacon" size={22} color={fg} />
          <Text style={[type.label(15, 0.08), { color: fg }]}>
            {active ? 'End beacon' : 'Beacon'}
          </Text>
          {active && since ? (
            <Text style={[type.meta(11.5), styles.soft, { color: fg }]}>
              · {since}
            </Text>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: 12,
    borderWidth: BORDER,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  soft: { opacity: 0.7 },
});
