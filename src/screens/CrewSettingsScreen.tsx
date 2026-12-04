import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Button,
  ColorPicker,
  Field,
  SectionTitle,
  TopBar,
} from '../components/ui';
import { ask } from '../lib/ask';
import type { ScreenProps } from '../navigation/types';
import { leaveGroup, renameGroup, scheduleAnnounce } from '../services/mesh';
import { takenColors, useGroups } from '../state/groups';
import { useRuntime } from '../state/runtime';
import { MEMBER_COLORS, type, useTheme } from '../theme';

/** Crew name (admin renames it for everyone), your colour, leaving. */
export function CrewSettingsScreen({
  navigation,
  route,
}: ScreenProps<'CrewSettings'>) {
  const { groupId } = route.params;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const group = useGroups(s => s.groups[groupId]);
  const setMyColor = useGroups(s => s.setMyColor);
  const meshRunning = useRuntime(s => s.meshStatus === 'running');
  const [name, setName] = useState(group?.name ?? '');
  const [busy, setBusy] = useState<'rename' | 'leave' | null>(null);

  if (!group) {
    return (
      <View style={[styles.flex, { backgroundColor: theme.background }]}>
        <TopBar title="Crew settings" onBack={() => navigation.goBack()} />
      </View>
    );
  }

  const trimmed = name.trim();
  const changed = trimmed.length > 0 && trimmed !== group.name;

  const rename = async () => {
    setBusy('rename');
    try {
      await renameGroup(groupId, trimmed);
      setName(trimmed);
    } catch (error) {
      ask(
        "Couldn't rename the crew",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(null);
    }
  };

  const confirmLeave = () =>
    ask(
      'Leave crew?',
      `You'll stop sharing your location with ${group.name}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            setBusy('leave');
            try {
              await leaveGroup(groupId);
              navigation.popTo('Home');
            } catch (error) {
              setBusy(null);
              ask(
                "Couldn't leave",
                error instanceof Error ? error.message : String(error),
              );
            }
          },
        },
      ],
    );

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title="Crew settings"
        subtitle={group.name}
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <SectionTitle>Crew name</SectionTitle>
        {group.isAdmin ? (
          <>
            <Field
              value={name}
              onChangeText={setName}
              placeholder="Crew name"
              maxLength={40}
              returnKeyType="done"
              onSubmitEditing={() => changed && !busy && rename()}
              style={styles.input}
            />
            <Text style={[type.meta(12), styles.hint, { color: theme.muted }]}>
              Everyone in the crew sees the new name once their phone hears
              about it.
            </Text>
            <Button
              label="Save name"
              size="sm"
              disabled={!changed || !meshRunning}
              loading={busy === 'rename'}
              onPress={rename}
              style={styles.save}
            />
          </>
        ) : (
          <>
            <Text style={[type.display(20), { color: theme.text }]}>
              {group.name}
            </Text>
            <Text style={[type.meta(12), styles.hint, { color: theme.muted }]}>
              Only the person who made the crew can rename it.
            </Text>
          </>
        )}

        <SectionTitle style={styles.section}>Your colour here</SectionTitle>
        <ColorPicker
          colors={MEMBER_COLORS}
          value={group.myColor}
          taken={takenColors(group)}
          onChange={color => {
            setMyColor(groupId, color);
            scheduleAnnounce(groupId);
          }}
        />

        <Button
          label="Leave crew"
          variant="ghostDanger"
          loading={busy === 'leave'}
          onPress={confirmLeave}
          style={styles.leave}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 8 },
  input: { height: 52, fontSize: 17 },
  hint: { marginTop: 8 },
  save: { marginTop: 12, alignSelf: 'flex-start' },
  section: { marginTop: 28 },
  leave: { marginTop: 32 },
});
