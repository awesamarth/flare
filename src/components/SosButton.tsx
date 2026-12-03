import React, { useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { sendSos } from '../services/mesh';
import { palette, useTheme } from '../theme';
import { Chip, ChipText } from './ui';
import { ask } from '../lib/ask';

const HOLD_MS = 1200;

/**
 * Header chip. Hold to raise an SOS (so a pocket tap can't fire it); the chip
 * fills while held. Once raised it turns ink with a red edge; tap to cancel.
 */
export function SosButton({
  groupId,
  active,
  disabled,
}: {
  groupId: string;
  active: boolean;
  disabled: boolean;
  /** @deprecated the header chip is the only form now. */
  compact?: boolean;
}) {
  const theme = useTheme();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fill = useRef(new Animated.Value(0)).current;
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async (on: boolean) => {
    setBusy(true);
    try {
      await sendSos(groupId, on);
    } catch (error) {
      ask(
        "SOS didn't send",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  if (active) {
    return (
      <Chip
        accessibilityLabel="SOS is on. Tap to cancel"
        disabled={busy}
        onPress={() =>
          ask('Cancel your SOS?', 'Your crew will see you are OK.', [
            { text: 'Keep it on', style: 'cancel' },
            { text: "I'm OK", onPress: () => send(false) },
          ])
        }
        background={palette.ink}
        borderColor={palette.red}
        shadowColor={palette.red}
      >
        <View style={[styles.ring, { borderColor: palette.red }]} />
        <ChipText color={palette.red}>SOS on</ChipText>
      </Chip>
    );
  }

  const start = () => {
    setHolding(true);
    fill.setValue(0);
    Animated.timing(fill, {
      toValue: 1,
      duration: HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    }).start();
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      send(true);
    }, HOLD_MS);
  };
  const end = () => {
    setHolding(false);
    fill.stopAnimation();
    fill.setValue(0);
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  };

  return (
    <Chip
      accessibilityLabel="Hold to send SOS"
      disabled={disabled || busy}
      onPressIn={start}
      onPressOut={end}
      pressed={holding}
      background={palette.red}
      borderColor={theme.ink}
    >
      <View pointerEvents="none" style={styles.clip}>
        <Animated.View
          style={[
            styles.fill,
            {
              width: fill.interpolate({
                inputRange: [0, 1],
                outputRange: ['0%', '100%'],
              }),
            },
          ]}
        />
      </View>
      <View style={[styles.ring, styles.white]} />
      <ChipText color="#FFFFFF">{holding ? 'Hold' : 'SOS'}</ChipText>
    </Chip>
  );
}

const styles = StyleSheet.create({
  clip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 9,
    overflow: 'hidden',
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(20,20,20,0.35)',
  },
  ring: { width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  white: { borderColor: '#FFFFFF' },
});
