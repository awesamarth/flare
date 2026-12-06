import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, Field, SectionTitle, TopBar } from '../components/ui';
import type { ScreenProps } from '../navigation/types';
import { createGroup } from '../services/mesh';
import { useGroups } from '../state/groups';
import { type, useTheme } from '../theme';
import { ask } from '../lib/ask';

export function NewGroupScreen({ navigation }: ScreenProps<'NewGroup'>) {
  const theme = useTheme();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();

  const create = async () => {
    setBusy(true);
    try {
      const groupId = await createGroup(trimmed);
      useGroups.getState().setActiveGroup(groupId);
      // Straight to the checklist: a new crew is when people plan the gig.
      navigation.popTo('Home');
      navigation.navigate('Prep', { groupId });
    } catch (error) {
      ask(
        "Couldn't start the crew",
        error instanceof Error ? error.message : String(error),
      );
      setBusy(false);
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar title="New crew" onBack={() => navigation.goBack()} />
      <View style={styles.body}>
        <SectionTitle>Crew name</SectionTitle>
        <Field
          value={name}
          onChangeText={setName}
          placeholder="e.g. Pit crew"
          maxLength={40}
          autoFocus
          returnKeyType="done"
          onSubmitEditing={() => trimmed && !busy && create()}
          style={styles.input}
        />
        <Text style={[type.body(13), styles.hint, { color: theme.muted }]}>
          You'll run it. Friends join by scanning your crew code and you let
          each one in. Messages and locations are end-to-end encrypted.
        </Text>
        <Button
          label="Start the crew"
          icon="plus"
          size="lg"
          onPress={create}
          loading={busy}
          disabled={!trimmed}
          style={styles.cta}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { paddingHorizontal: 18, paddingTop: 8 },
  input: { height: 52, fontSize: 17 },
  hint: { marginTop: 12 },
  cta: { marginTop: 24 },
});
