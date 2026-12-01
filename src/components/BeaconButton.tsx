import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
} from 'react-native';
import { sendBeacon } from '../services/mesh';
import { useTheme } from '../theme';

/** Call the group to where we're standing, or end our beacon. */
export function BeaconButton({
  groupId,
  groupName,
  active,
  disabled,
}: {
  groupId: string;
  groupName: string;
  /** Our own beacon is live in this group. */
  active: boolean;
  disabled: boolean;
}) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);

  const send = async (on: boolean) => {
    setBusy(true);
    try {
      await sendBeacon(groupId, on);
    } catch (error) {
      Alert.alert(
        "Beacon didn't send",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert(
      'Call everyone to you?',
      `Everyone in ${groupName} gets an alert to come to where you're standing now. It ends on its own after 30 minutes.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Call everyone', onPress: () => send(true) },
      ],
    );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        active ? 'End beacon' : 'Beacon: call everyone to you'
      }
      disabled={disabled || busy}
      onPress={active ? () => send(false) : confirm}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: theme.primary,
          backgroundColor: active ? theme.primary : theme.primarySoft,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={active ? theme.onPrimary : theme.primary} />
      ) : (
        <Text
          style={[
            styles.label,
            { color: active ? theme.onPrimary : theme.primary },
          ]}
        >
          {active ? 'End beacon' : 'Beacon'}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minWidth: 96,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  label: { fontSize: 15, fontWeight: '900' },
});
