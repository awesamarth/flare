import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Vibration, View } from 'react-native';
import { sendSos } from '../services/mesh';
import { palette, useTheme } from '../theme';
import { Chip, ChipText } from './ui';
import { ask } from '../lib/ask';

/** Three counted steps, so the chip says how long to hold. */
const STEP_MS = 500;
const STEPS = 3;
const HOLD_MS = STEP_MS * STEPS;
/** How long "Hold it" shows after a tap that was too short. */
const HINT_MS = 2000;

/**
 * Header chip. Hold to raise an SOS (so a pocket tap can't fire it): it
 * counts 3-2-1 and fills while held, and a short tap says to hold it. Once
 * raised it turns ink with a red edge; tap to cancel.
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
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const fill = useRef(new Animated.Value(0)).current;
  const [left, setLeft] = useState<number | null>(null); // steps left while held
  const [hint, setHint] = useState(false);
  const [busy, setBusy] = useState(false);
  const fired = useRef(false);
  // The finger that raised the SOS is still down when the chip turns into
  // "SOS on". Its release must not count as a tap on that chip, so the
  // cancel chip only acts on a press that began on it.
  const pressedOnCancel = useRef(false);

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(() => clearTimers, []);
  // Emptied by an animation on the same native driver: setValue alone
  // doesn't reach a value the native driver has animated.
  const drain = () => {
    fill.stopAnimation();
    Animated.timing(fill, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start();
  };
  // Back to a plain red chip once the SOS is raised or cancelled.
  useEffect(() => {
    drain();
    fired.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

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
        key="sos-on"
        accessibilityLabel="SOS is on. Tap to cancel"
        disabled={busy}
        onPressIn={() => {
          pressedOnCancel.current = true;
        }}
        onPress={() => {
          if (!pressedOnCancel.current) {
            return;
          }
          pressedOnCancel.current = false;
          ask('Cancel your SOS?', 'Your crew will see you are OK.', [
            { text: 'Keep it on', style: 'cancel' },
            { text: "I'm OK", onPress: () => send(false) },
          ]);
        }}
        background={palette.ink}
        borderColor={palette.red}
        shadowColor={palette.red}
        style={styles.chip}
      >
        <View style={[styles.ring, { borderColor: palette.red }]} />
        <ChipText color={palette.red}>SOS on</ChipText>
      </Chip>
    );
  }

  const start = () => {
    clearTimers();
    fired.current = false;
    pressedOnCancel.current = false;
    setHint(false);
    setLeft(STEPS);
    Vibration.vibrate(30);
    fill.setValue(0);
    Animated.timing(fill, {
      toValue: 1,
      duration: HOLD_MS,
      easing: Easing.linear,
      useNativeDriver: true,
    }).start();
    for (let i = 1; i < STEPS; i++) {
      timers.current.push(setTimeout(() => setLeft(STEPS - i), i * STEP_MS));
    }
    timers.current.push(
      setTimeout(() => {
        timers.current = [];
        fired.current = true;
        setLeft(null);
        Vibration.vibrate([0, 250, 120, 250]);
        send(true);
      }, HOLD_MS),
    );
  };

  const end = () => {
    clearTimers();
    setLeft(null);
    if (fired.current) {
      return; // stays full while it sends, then becomes "SOS on"
    }
    drain();
    setHint(true);
    timers.current.push(setTimeout(() => setHint(false), HINT_MS));
  };

  const label =
    left !== null
      ? `Hold ${left}`
      : busy
      ? 'Sending'
      : hint
      ? 'Hold it'
      : 'SOS';

  return (
    <Chip
      key="sos-off"
      accessibilityLabel={`Hold for ${HOLD_MS / 1000} seconds to send SOS`}
      disabled={disabled || busy}
      onPressIn={start}
      onPressOut={end}
      pressed={left !== null}
      background={palette.red}
      borderColor={theme.ink}
      style={styles.chip}
    >
      <View pointerEvents="none" style={styles.clip}>
        <Animated.View
          style={[styles.fill, { transform: [{ scaleX: fill }] }]}
        />
      </View>
      <View style={[styles.ring, styles.white]} />
      <ChipText color="#FFFFFF">{label}</ChipText>
    </Chip>
  );
}

const styles = StyleSheet.create({
  // Wide enough for "Hold 3" and "Sending" so the header doesn't jump.
  chip: { minWidth: 104, justifyContent: 'center' },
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
    right: 0,
    transformOrigin: 'left',
    backgroundColor: palette.ink,
    opacity: 0.6,
  },
  ring: { width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  white: { borderColor: '#FFFFFF' },
});
