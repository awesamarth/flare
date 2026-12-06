import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import notifee from 'react-native-notify-kit';
import { Icon } from '../components/Icon';
import { BORDER, Card, TopBar } from '../components/ui';
import { ask } from '../lib/ask';
import { usePrep, type PrepKey } from '../lib/prep';
import type { ScreenProps } from '../navigation/types';
import { requestPocketMode } from '../services/location';
import { useGroups } from '../state/groups';
import { palette, type, useTheme } from '../theme';

const COPY: Record<PrepKey, { title: string; body: string; action: string }> = {
  crew: {
    title: 'Get everyone in the crew',
    body: "Do it while you're together. Joining needs the admin's phone nearby.",
    action: 'Invite',
  },
  meet: {
    title: 'Agree on a meeting point',
    body: 'Where everyone goes if you lose each other and nothing gets through. The one thing that always works.',
    action: 'Set it',
  },
  map: {
    title: 'Save the venue map offline',
    body: 'So the map and the meeting point open with no signal.',
    action: 'Open map',
  },
  pocket: {
    title: 'Keep sharing from your pocket',
    body: 'Allow location all the time, so your crew sees you with the phone locked.',
    action: 'Allow',
  },
  notifications: {
    title: 'Turn on notifications',
    body: "Or SOS and pings can't reach you while the phone is in your pocket.",
    action: 'Settings',
  },
  backup: {
    title: 'Share live location in Google Maps or Find My too',
    body: "A backup outside Flare. It updates whenever a friend's phone catches a bit of signal, even far away.",
    action: 'Done',
  },
};

/** "Before the gig": a checklist that makes losing someone recoverable. */
export function PrepScreen({ navigation, route }: ScreenProps<'Prep'>) {
  const { groupId } = route.params;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const group = useGroups(s => s.groups[groupId]);
  const upsertGroup = useGroups(s => s.upsertGroup);
  const items = usePrep(group);
  const done = items.filter(i => i.done).length;

  const act = (key: PrepKey) => {
    switch (key) {
      case 'crew':
        navigation.navigate('ShareCode', { groupId });
        break;
      case 'meet':
        navigation.navigate('Meet', { groupId });
        break;
      case 'map':
        navigation.navigate('Map', { groupId });
        break;
      case 'pocket':
        requestPocketMode().catch(e =>
          ask('Could not ask', e instanceof Error ? e.message : String(e)),
        );
        break;
      case 'notifications':
        notifee.openNotificationSettings().catch(() => {});
        break;
      case 'backup':
        upsertGroup({ id: groupId, backupShared: !group?.backupShared });
        break;
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title="Before the gig"
        subtitle={`${group?.name ?? 'Crew'} · ${done} of ${items.length} ready`}
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <Text style={[type.body(13.5), styles.lead, { color: theme.muted }]}>
          In a big crowd, Bluetooth only reaches so far. Do these at home, so
          losing someone is a short walk, not the rest of the night.
        </Text>
        {items.map(({ key, done: ok }, index) => {
          const copy = COPY[key];
          return (
            <Card key={key} style={[styles.item, ok && styles.itemDone]}>
              <View style={styles.row}>
                <View
                  style={[
                    styles.check,
                    { borderColor: theme.ink },
                    ok && { backgroundColor: palette.lime },
                  ]}
                >
                  {ok ? (
                    <Icon name="check" size={16} color={palette.ink} />
                  ) : (
                    <Text style={[type.label(12), { color: theme.text }]}>
                      {index + 1}
                    </Text>
                  )}
                </View>
                <View style={styles.flex}>
                  <Text style={[type.label(13, 0.02), { color: theme.text }]}>
                    {copy.title}
                  </Text>
                  <Text
                    style={[
                      type.body(12.5),
                      styles.body,
                      { color: theme.muted },
                    ]}
                  >
                    {copy.body}
                  </Text>
                </View>
              </View>
              {!ok || key === 'backup' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${copy.title}: ${
                    ok ? 'Undo' : copy.action
                  }`}
                  onPress={() => act(key)}
                  hitSlop={8}
                  style={styles.action}
                >
                  <Text style={[styles.link, { color: theme.link }]}>
                    {ok ? 'Undo' : copy.action}
                  </Text>
                </Pressable>
              ) : null}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  lead: { marginBottom: 16 },
  item: { marginBottom: 12 },
  itemDone: { opacity: 0.7 },
  row: { flexDirection: 'row', gap: 12 },
  check: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { marginTop: 4 },
  action: { alignSelf: 'flex-end', marginTop: 8 },
  link: { ...type.label(12, 0.05) },
});
