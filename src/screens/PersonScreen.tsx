import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Avatar, Button, Card, SectionTitle, TopBar } from '../components/ui';
import { shortAddress } from '../lib/time';
import type { ScreenProps } from '../navigation/types';
import { addMember } from '../services/mesh';
import { useGroups } from '../state/groups';
import { directConv } from '../state/messages';
import { type, useTheme } from '../theme';
import { ask } from '../lib/ask';

/** What to do with someone's personal code: message them or add them. */
export function PersonScreen({ navigation, route }: ScreenProps<'Person'>) {
  const { address, name } = route.params;
  const theme = useTheme();
  const groups = useGroups(s => s.groups);
  const [busy, setBusy] = useState<string | null>(null);
  const display = name ?? shortAddress(address);
  const adminGroups = Object.values(groups).filter(
    g => g.isAdmin && !g.members[address],
  );

  const add = async (groupId: string) => {
    setBusy(groupId);
    try {
      await addMember(groupId, address, name);
      navigation.replace('Group', { groupId });
    } catch (error) {
      ask(
        "Couldn't add",
        error instanceof Error ? error.message : String(error),
      );
      setBusy(null);
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar title={display} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={styles.card}>
          <Avatar name={display} color={theme.faint} size={52} />
          <View style={styles.flex}>
            <Text
              numberOfLines={1}
              style={[type.display(20), { color: theme.text }]}
            >
              {display}
            </Text>
            <Text
              selectable
              numberOfLines={1}
              ellipsizeMode="middle"
              style={[type.meta(11), { color: theme.muted }]}
            >
              {address}
            </Text>
          </View>
        </Card>

        <Button
          label="Send a message"
          icon="chat"
          size="lg"
          onPress={() =>
            navigation.replace('Chat', { conv: directConv(address) })
          }
          style={styles.cta}
        />

        {adminGroups.length > 0 ? (
          <>
            <SectionTitle style={styles.section}>
              Add to a crew you run
            </SectionTitle>
            {adminGroups.map(group => (
              <Button
                key={group.id}
                label={`Add to ${group.name}`}
                icon="plus"
                variant="secondary"
                loading={busy === group.id}
                disabled={busy !== null}
                onPress={() => add(group.id)}
                style={styles.groupButton}
              />
            ))}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 40 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  cta: { marginTop: 18 },
  section: { marginTop: 26 },
  groupButton: { marginBottom: 10 },
});
