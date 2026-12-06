import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Avatar,
  Button,
  Card,
  Field,
  IconButton,
  Row,
  SectionTitle,
  TopBar,
} from '../components/ui';
import { compassPoint, formatDistance } from '../lib/geo';
import { formatRange, isFresh, rssiToRange } from '../lib/proximity';
import { formatAgo, shortAddress } from '../lib/time';
import { STALE_MS, useGroupRadar } from '../lib/useGroupRadar';
import { useNow } from '../lib/useNow';
import { usePrep } from '../lib/prep';
import { Icon } from '../components/Icon';
import type { ScreenProps } from '../navigation/types';
import {
  approveJoin,
  declineJoin,
  handleScan,
  deleteGroup,
  leaveGroup,
  nextAdmin,
  removeMember,
  renameGroup,
  sendPing,
} from '../services/mesh';
import { scanQr } from '../services/scanner';
import { useGroups } from '../state/groups';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme } from '../theme';
import { ask } from '../lib/ask';

/** Crew details: join requests, people, admin tools. Your colour is in the profile. */
export function GroupScreen({ navigation, route }: ScreenProps<'Group'>) {
  const { groupId } = route.params;
  const theme = useTheme();
  const now = useNow(5000);
  const group = useGroups(s => s.groups[groupId]);
  const meshRunning = useRuntime(s => s.meshStatus === 'running');
  const proximity = useRuntime(s => s.proximity);
  const { members, located } = useGroupRadar(group, now, theme.faint);
  const prep = usePrep(group);
  const [busy, setBusy] = useState<string | null>(null);
  // Admin only: the SDK refuses a rename from anyone else.
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const insets = useSafeAreaInsets();

  if (!group) {
    return (
      <View style={[styles.flex, { backgroundColor: theme.background }]}>
        <TopBar title="Crew" onBack={() => navigation.goBack()} />
        <View style={styles.center}>
          <Text style={[type.body(14), { color: theme.muted }]}>
            This crew is no longer on this phone.
          </Text>
        </View>
      </View>
    );
  }

  const run = async (key: string, task: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await task();
    } catch (error) {
      ask(
        'Something went wrong',
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(null);
    }
  };

  const addByScan = () =>
    run('scan', async () => {
      const value = await scanQr();
      if (!value) {
        return;
      }
      const outcome = await handleScan(value, groupId);
      if (outcome.kind === 'added') {
        ask(
          'Added',
          `${outcome.name ?? 'They'} will show up once their phone confirms.`,
        );
      } else {
        ask(
          'That was a crew code',
          'To add someone, scan their personal code.',
        );
      }
    });

  const startRename = () => {
    setNameDraft(group.name);
    setEditingName(true);
  };
  const newName = nameDraft.trim();
  const saveName = () =>
    run('rename', async () => {
      if (newName && newName !== group.name) {
        await renameGroup(groupId, newName);
      }
      setEditingName(false);
    });

  const confirmLeave = () =>
    run('leave', async () => {
      // An admin hands the crew to someone first; name them in the prompt.
      const successor = group.isAdmin ? await nextAdmin(groupId) : null;
      const heir = successor
        ? group.members[successor]?.name ?? 'Someone in the crew'
        : null;
      ask(
        'Leave crew?',
        `You'll stop sharing your location with ${group.name}.${
          heir ? ` ${heir} becomes the admin.` : ''
        }`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Leave',
            style: 'destructive',
            onPress: () =>
              run('leave', async () => {
                await leaveGroup(groupId, successor);
                navigation.popTo('Home');
              }),
          },
        ],
      );
    });

  const confirmDelete = () =>
    ask(
      `Delete ${group.name}?`,
      members.length > 0
        ? "It's gone for everyone: they're removed and lose the crew's chat and map. Anyone out of range finds out when they're back."
        : 'The crew and its chat are removed from this phone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            run('delete', async () => {
              await deleteGroup(groupId);
              navigation.popTo('Home');
            }),
        },
      ],
    );

  const confirmRemove = (address: string, name: string) =>
    ask(
      `Remove ${name}?`,
      `They leave ${group.name} and stop seeing the crew's locations and chat.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => run('remove', () => removeMember(groupId, address)),
        },
      ],
    );

  const distanceOf = (address: string) =>
    located.find(l => l.member.address === address)?.distance;
  const sorted = members
    .slice()
    .sort(
      (a, b) =>
        (distanceOf(a.address) ?? Infinity) -
        (distanceOf(b.address) ?? Infinity),
    );

  const requests = Object.values(group.joinRequests);
  const located_ = (address: string) =>
    located.find(l => l.member.address === address);

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title={group.name}
        subtitle={`${group.isAdmin ? 'You made this' : 'You joined'} · ${
          members.length + 1
        } of you`}
        onBack={() => navigation.goBack()}
        right={
          group.isAdmin && !editingName ? (
            <IconButton
              icon="edit"
              accessibilityLabel="Rename the crew"
              onPress={startRename}
            />
          ) : undefined
        }
      />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        {editingName ? (
          <Card style={styles.rename}>
            <SectionTitle>Crew name</SectionTitle>
            <Field
              value={nameDraft}
              onChangeText={setNameDraft}
              placeholder="Crew name"
              maxLength={40}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => newName && saveName()}
            />
            <Text style={[type.meta(12), { color: theme.muted }]}>
              Everyone in the crew gets the new name.
            </Text>
            <View style={styles.renameActions}>
              <Button
                label="Save"
                size="sm"
                disabled={!newName || !meshRunning}
                loading={busy === 'rename'}
                onPress={saveName}
                style={styles.flex}
              />
              <Button
                label="Cancel"
                variant="secondary"
                size="sm"
                onPress={() => setEditingName(false)}
                style={styles.flex}
              />
            </View>
          </Card>
        ) : null}

        <Button
          label="Invite to the crew"
          icon="qr"
          size="lg"
          disabled={!meshRunning}
          onPress={() => navigation.navigate('ShareCode', { groupId })}
        />
        <Card style={styles.prep}>
          <Row
            last
            accessibilityLabel="Before the gig checklist"
            onPress={() => navigation.navigate('Prep', { groupId })}
          >
            <View style={styles.flex}>
              <Text style={[type.label(13, 0.02), { color: theme.text }]}>
                Before the gig
              </Text>
              <Text style={[type.meta(11.5), { color: theme.muted }]}>
                {`${prep.filter(i => i.done).length} of ${
                  prep.length
                } ready · meeting point, offline map, backups`}
              </Text>
            </View>
            <Icon name="chevron" size={16} color={theme.muted} />
          </Row>
        </Card>

        {requests.length > 0 ? (
          <>
            <SectionTitle style={styles.section}>
              {`Wants in · ${requests.length}`}
            </SectionTitle>
            {requests.map(request => (
              <Card
                key={request.address}
                background={palette.pink}
                style={styles.request}
              >
                <View style={styles.row}>
                  <Avatar name={request.name} color={request.color} size={34} />
                  <View style={styles.flex}>
                    <Text
                      style={[type.label(13, 0.02), { color: palette.ink }]}
                    >
                      {request.name}
                    </Text>
                    <Text style={[type.meta(11.5), styles.onPinkSoft]}>
                      Asked {formatAgo(request.requestedAt, now)} · stay close
                      till they're in
                    </Text>
                  </View>
                </View>
                <View style={styles.requestActions}>
                  <Button
                    label="Let them in"
                    variant="black"
                    size="sm"
                    loading={busy === `approve:${request.address}`}
                    onPress={() =>
                      run(`approve:${request.address}`, () =>
                        approveJoin(groupId, request.address),
                      )
                    }
                    style={styles.flex}
                  />
                  <Button
                    label="Not now"
                    variant="white"
                    size="sm"
                    onPress={() => declineJoin(groupId, request.address)}
                    style={styles.flex}
                  />
                </View>
              </Card>
            ))}
          </>
        ) : null}

        <SectionTitle style={styles.section}>
          {`Crew · ${members.length + 1}`}
        </SectionTitle>
        {sorted.length === 0 ? (
          <Text style={[type.body(13), { color: theme.muted }]}>
            Just you. Share the invite code, or scan someone's personal code to
            add them.
          </Text>
        ) : (
          <Card style={styles.people}>
            {sorted.map((member, index) => {
              const where = located_(member.address);
              const prox = proximity[member.address];
              const ble = isFresh(prox, now)
                ? formatRange(rssiToRange(prox.rssi))
                : undefined;
              const old = !!member.loc && now - member.loc.ts > STALE_MS;
              const quiet =
                !member.lastHeardAt || now - member.lastHeardAt > STALE_MS;
              return (
                <Row
                  key={member.address}
                  last={index === sorted.length - 1}
                  accessibilityLabel={`Find ${member.name ?? 'them'}`}
                  onPress={() =>
                    navigation.navigate('Find', {
                      address: member.address,
                      groupId,
                    })
                  }
                  onLongPress={
                    group.isAdmin
                      ? () =>
                          confirmRemove(member.address, member.name ?? 'them')
                      : undefined
                  }
                  style={quiet && styles.quiet}
                >
                  <Avatar
                    name={member.name}
                    color={member.color ?? theme.faint}
                    size={32}
                  />
                  <View style={styles.flex}>
                    <View style={styles.nameRow}>
                      <Text
                        numberOfLines={1}
                        style={[type.label(13, 0.02), { color: theme.text }]}
                      >
                        {member.name ?? shortAddress(member.address)}
                      </Text>
                      {member.sos?.active ? (
                        <Tag label="SOS" color={palette.red} fg="#FFFFFF" />
                      ) : member.locPausedAt ? (
                        <Tag label="Loc off" />
                      ) : null}
                    </View>
                    <Text style={[type.meta(11.5), { color: theme.muted }]}>
                      {member.lastHeardAt
                        ? `Heard ${formatAgo(member.lastHeardAt, now)}`
                        : 'Not heard from yet'}
                    </Text>
                  </View>
                  <View style={styles.distance}>
                    <Text style={[type.display(15), { color: theme.text }]}>
                      {ble ??
                        (where
                          ? formatDistance(where.distance).replace(' ', '')
                          : '—')}
                    </Text>
                    <Text
                      style={[type.label(9.5, 0.06), { color: theme.muted }]}
                    >
                      {ble
                        ? 'Bluetooth'
                        : where
                        ? `${compassPoint(where.bearing)}${old ? ' · old' : ''}`
                        : member.locPausedAt
                        ? 'hidden'
                        : 'no fix'}
                    </Text>
                  </View>
                </Row>
              );
            })}
          </Card>
        )}
        {group.isAdmin && sorted.length > 0 ? (
          <Text style={[type.meta(12), styles.hint, { color: theme.muted }]}>
            Tap someone to find them. Hold to remove them from the crew.
          </Text>
        ) : null}

        <View style={styles.actions}>
          {group.isAdmin ? (
            <Button
              label="Add by code"
              icon="scan"
              variant="secondary"
              loading={busy === 'scan'}
              disabled={!meshRunning}
              onPress={addByScan}
              style={styles.flex}
            />
          ) : null}
          <Button
            label="Ping all"
            icon="bell"
            variant="secondary"
            loading={busy === 'pingall'}
            disabled={!meshRunning || members.length === 0}
            onPress={() => run('pingall', () => sendPing(groupId))}
            style={styles.flex}
          />
        </View>
        <Button
          label="Leave crew"
          variant="ghostDanger"
          loading={busy === 'leave'}
          disabled={!meshRunning}
          onPress={confirmLeave}
          style={styles.leave}
        />
        {group.isAdmin ? (
          <Button
            label="Delete crew"
            variant="ghostDanger"
            loading={busy === 'delete'}
            disabled={!meshRunning}
            onPress={confirmDelete}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

function Tag({
  label,
  color,
  fg,
}: {
  label: string;
  color?: string;
  fg?: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.tag,
        { borderColor: theme.ink, backgroundColor: color ?? 'transparent' },
      ]}
    >
      <Text style={[type.label(9, 0.08), { color: fg ?? theme.text }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  section: { marginTop: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  request: { marginBottom: 10, gap: 12 },
  requestActions: { flexDirection: 'row', gap: 9 },
  people: { paddingVertical: 2 },
  quiet: { opacity: 0.55 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hint: { marginTop: 8 },
  distance: { alignItems: 'flex-end' },
  tag: {
    borderWidth: 1.5,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  actions: { flexDirection: 'row', gap: 10, marginTop: 26 },
  leave: { marginTop: 10 },
  rename: { gap: 10, marginBottom: 14 },
  prep: { marginTop: 14, paddingVertical: 2 },
  renameActions: { flexDirection: 'row', gap: 9 },
  onPinkSoft: { color: palette.ink, opacity: 0.75 },
});
