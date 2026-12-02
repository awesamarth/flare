import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRuntime } from '../state/runtime';
import { useTheme } from '../theme';
import { Chip, ChipText } from './ui';

/**
 * Honest mesh status as signal bars: lit only when the mesh runs AND someone
 * is in range. Otherwise it says what's actually going on.
 */
export function MeshStatusPill({ onPress }: { onPress?: () => void }) {
  const theme = useTheme();
  const status = useRuntime(s => s.meshStatus);
  const peers = useRuntime(s => Object.keys(s.neighbors).length);

  let label: string;
  let bars = 0;
  let problem = false;
  switch (status) {
    case 'running':
      label = peers > 0 ? `${peers} near` : 'Looking';
      bars = peers === 0 ? 0 : peers === 1 ? 1 : peers === 2 ? 2 : 3;
      break;
    case 'starting':
      label = 'Starting';
      break;
    case 'bluetooth_off':
      label = 'BT off';
      problem = true;
      break;
    case 'permission_denied':
      label = 'No access';
      problem = true;
      break;
    case 'error':
      label = 'Mesh off';
      problem = true;
      break;
    default:
      label = 'Offline';
  }
  const color = problem ? theme.danger : theme.text;

  return (
    <Chip accessibilityLabel={`Mesh status: ${label}`} onPress={onPress}>
      <View style={styles.bars}>
        {[5, 8, 12].map((h, i) => (
          <View
            key={h}
            style={[
              styles.bar,
              { height: h, backgroundColor: color },
              i >= bars && styles.off,
            ]}
          />
        ))}
      </View>
      <ChipText color={color}>{label}</ChipText>
    </Chip>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 12 },
  bar: { width: 3, borderRadius: 1 },
  off: { opacity: 0.22 },
});
