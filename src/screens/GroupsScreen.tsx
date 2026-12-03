import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import {
  Avatar,
  BORDER,
  Button,
  Card,
  Count,
  Row,
  SectionTitle,
  TopBar,
  pressedStyle,
} from '../components/ui';
import { shortAddress } from '../lib/time';
import type { ScreenProps } from '../navigation/types';
import { openCode } from '../services/codes';
import { scanQr } from '../services/scanner';
import { useGroups } from '../state/groups';
import { groupConv, useMessages, type ConversationId } from '../state/messages';
import { useProfile } from '../state/profile';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme } from '../theme';
import { ask } from '../lib/ask';

/** Switch groups, open direct chats, create/join, edit profile. */
export function GroupsScreen({ navigation }: ScreenProps<'Groups'>) {
  const theme = useTheme();
  const profile = useProfile();
  const groups = useGroups(s => s.groups);
  const activeGroupId = useGroups(s => s.activeGroupId);
  const setActiveGroup = useGroups(s => s.setActiveGroup);
  const pendingJoins = useGroups(s => s.pendingJoins);
  const removePendingJoin = useGroups(s => s.removePendingJoin);
  const conversations = useMessages(s => s.conversations);
  const unread = useMessages(s => s.unread);
  const directPeers = useMessages(s => s.directPeers);
  const running = useRuntime(s => s.meshStatus === 'running');
  const [scanning, setScanning] = useState(false);
  const insets = useSafeAreaInsets();

  const groupList = Object.values(groups).sort(
    (a, b) => b.createdAt - a.createdAt,
  );
  const directList = Object.keys(conversations)
    .filter(c => c.startsWith('d:'))
    .map(conv => ({
      conv,
      last: conversations[conv]?.[conversations[conv].length - 1],
    }))
    .filter(item => item.last)
    .sort((a, b) => (b.last?.ts ?? 0) - (a.last?.ts ?? 0));

  const showOnRadar = (groupId: string) => {
    setActiveGroup(groupId);
    navigation.popTo('Home');
  };

  const scan = async () => {
    setScanning(true);
    try {
      const value = await scanQr();
      if (!value) {
        return;
      }
      await openCode(value);
    } catch (error) {
      ask(
        'Scan failed',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setScanning(false);
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title="Crews"
        subtitle="Switch crew, chats, your code"
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Edit name and colour"
          onPress={() => navigation.navigate('Onboarding', { edit: true })}
          style={({ pressed }) => [
            styles.me,
            { backgroundColor: theme.surface, borderColor: theme.ink },
            pressedStyle(pressed, theme.ink, 4),
          ]}
        >
          <Avatar name={profile.name ?? '?'} color={profile.color} size={44} />
          <View style={styles.flex}>
            <Text style={[type.display(19), { color: theme.text }]}>
              {profile.name}
            </Text>
            <Text style={[type.meta(12), { color: theme.muted }]}>
              That's you · tap to edit
            </Text>
          </View>
          <Icon name="edit" size={18} color={theme.muted} />
        </Pressable>

        <View style={styles.actions}>
          <Button
            label="Scan code"
            icon="scan"
            variant="secondary"
            disabled={!running}
            loading={scanning}
            onPress={scan}
            style={styles.flex}
          />
          <Button
            label="My code"
            icon="qr"
            variant="secondary"
            disabled={!running}
            onPress={() => navigation.navigate('ShareCode', {})}
            style={styles.flex}
          />
        </View>
        <Button
          label="New crew"
          icon="plus"
          size="lg"
          disabled={!running}
          onPress={() => navigation.navigate('NewGroup')}
          style={styles.wide}
        />

        {Object.values(pendingJoins).map(join => (
          <Card
            key={join.groupId}
            background={join.status === 'rejected' ? undefined : palette.amber}
            style={styles.pending}
          >
            <Text
              style={[
                type.label(13, 0.02),
                {
                  color: join.status === 'rejected' ? theme.text : palette.ink,
                },
              ]}
            >
              {join.status === 'rejected' ? 'Not let in: ' : 'Waiting to join '}
              {join.groupName}
            </Text>
            <Text
              style={[
                type.meta(12),
                styles.sub,
                {
                  color: join.status === 'rejected' ? theme.muted : palette.ink,
                },
              ]}
            >
              {join.status === 'rejected'
                ? 'The admin said not now.'
                : 'The admin has to let you in. Works best close to them.'}
            </Text>
            <Button
              label={join.status === 'rejected' ? 'Dismiss' : 'Cancel request'}
              variant={join.status === 'rejected' ? 'secondary' : 'white'}
              size="sm"
              onPress={() => removePendingJoin(join.groupId)}
              style={styles.start}
            />
          </Card>
        ))}

        <SectionTitle style={styles.section}>Your crews</SectionTitle>
        {groupList.length === 0 ? (
          <Text style={[type.body(13), { color: theme.muted }]}>
            No crews yet. Start one or scan a friend's code.
          </Text>
        ) : (
          <Card style={styles.list}>
            {groupList.map((group, index) => {
              const conv = groupConv(group.id);
              const people = Object.keys(group.members).length + 1;
              const sos = Object.values(group.members).some(m => m.sos?.active);
              const active = group.id === activeGroupId;
              return (
                <Row
                  key={group.id}
                  last={index === groupList.length - 1}
                  accessibilityLabel={`Show ${group.name} on the radar`}
                  onPress={() => showOnRadar(group.id)}
                >
                  <View
                    style={[
                      styles.mark,
                      {
                        borderColor: theme.ink,
                        backgroundColor: sos
                          ? palette.red
                          : active
                          ? palette.lime
                          : 'transparent',
                      },
                    ]}
                  />
                  <View style={styles.flex}>
                    <Text
                      numberOfLines={1}
                      style={[type.label(13.5, 0.02), { color: theme.text }]}
                    >
                      {group.name}
                    </Text>
                    <Text
                      style={[
                        type.meta(11.5),
                        { color: sos ? theme.danger : theme.muted },
                      ]}
                    >
                      {sos ? 'Someone needs help' : `${people} of you`}
                      {active ? ' · on the radar' : ''}
                    </Text>
                  </View>
                  <Count count={unread[conv] ?? 0} />
                  <Icon name="chevron" size={16} color={theme.muted} />
                </Row>
              );
            })}
          </Card>
        )}

        {directList.length > 0 ? (
          <>
            <SectionTitle style={styles.section}>Direct messages</SectionTitle>
            <Card style={styles.list}>
              {directList.map(({ conv, last }, index) => {
                const address = conv.slice(2);
                const peer = directPeers[address];
                const name = peer?.name ?? shortAddress(address);
                return (
                  <Row
                    key={conv}
                    last={index === directList.length - 1}
                    accessibilityLabel={`Chat with ${name}`}
                    onPress={() =>
                      navigation.navigate('Chat', {
                        conv: conv as ConversationId,
                      })
                    }
                  >
                    <Avatar
                      name={name}
                      color={peer?.color ?? theme.faint}
                      size={32}
                    />
                    <View style={styles.flex}>
                      <Text
                        numberOfLines={1}
                        style={[type.label(13, 0.02), { color: theme.text }]}
                      >
                        {name}
                      </Text>
                      <Text
                        style={[type.meta(11.5), { color: theme.muted }]}
                        numberOfLines={1}
                      >
                        {last?.mine ? 'You: ' : ''}
                        {last?.kind === 'photo' ? 'Photo' : last?.text}
                      </Text>
                    </View>
                    <Count count={unread[conv] ?? 0} />
                  </Row>
                );
              })}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  me: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: BORDER,
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  wide: { marginTop: 10 },
  pending: { marginTop: 14 },
  sub: { marginTop: 3 },
  start: { alignSelf: 'flex-start', marginTop: 12 },
  section: { marginTop: 24 },
  list: { paddingVertical: 2 },
  mark: {
    width: 12,
    height: 12,
    borderWidth: BORDER,
    transform: [{ rotate: '45deg' }],
    marginHorizontal: 3,
  },
});
