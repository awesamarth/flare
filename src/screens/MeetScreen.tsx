import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BORDER,
  Button,
  Card,
  Field,
  SectionTitle,
  TopBar,
} from '../components/ui';
import {
  bearingDeg,
  compassPoint,
  distanceMeters,
  formatDistance,
  relativeDirection,
} from '../lib/geo';
import { formatAgo, shortAddress } from '../lib/time';
import { useNow } from '../lib/useNow';
import type { ScreenProps } from '../navigation/types';
import { clearMeet, setMeetHere } from '../services/meet';
import { useGroups } from '../state/groups';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme } from '../theme';
import { Icon } from '../components/Icon';
import { ask } from '../lib/ask';

/** See, set or clear the group's meeting point. Anyone in the group can. */
export function MeetScreen({ navigation, route }: ScreenProps<'Meet'>) {
  const { groupId, at } = route.params;
  const theme = useTheme();
  const now = useNow(2000);
  const meet = useGroups(s => s.groups[groupId]?.meet ?? null);
  const position = useRuntime(s => s.position);
  const heading = useRuntime(s => s.heading);
  const meshRunning = useRuntime(s => s.meshStatus === 'running');
  const [label, setLabel] = useState(meet?.label ?? '');
  const [when, setWhen] = useState(meet?.when ?? '');
  const [busy, setBusy] = useState<string | null>(null);

  const insets = useSafeAreaInsets();

  const run = async (key: string, task: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await task();
    } catch (error) {
      ask(
        "Couldn't update",
        error instanceof Error ? error.message : String(error),
      );
    } finally {
      setBusy(null);
    }
  };

  const where =
    meet && position
      ? {
          distance: distanceMeters(position, meet),
          bearing: bearingDeg(position, meet),
        }
      : undefined;

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title="Meeting point"
        subtitle="Anyone in the crew can move it"
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
        keyboardShouldPersistTaps="always"
      >
        {meet ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${meet.label}. Open it on the map`}
            onPress={() =>
              navigation.navigate('Map', {
                groupId,
                focus: { lat: meet.lat, lon: meet.lon },
              })
            }
            style={({ pressed }) => pressed && styles.sunk}
          >
            <Card background={palette.lime}>
              <View style={styles.row}>
                <View style={[styles.diamond, { borderColor: palette.ink }]} />
                <Text
                  style={[
                    type.display(22),
                    styles.flex,
                    { color: palette.ink },
                  ]}
                >
                  {meet.label}
                </Text>
              </View>
              {meet.when ? (
                <Text
                  style={[type.label(13, 0.04), styles.when, styles.onLime]}
                >
                  {meet.when}
                </Text>
              ) : null}
              {where ? (
                <Text style={[type.display(18), styles.where, styles.onLime]}>
                  {where.distance <=
                  Math.max(10, meet.acc + (position?.acc ?? 0))
                    ? "You're about here"
                    : `${formatDistance(where.distance)} ${
                        heading
                          ? relativeDirection(where.bearing - heading.deg)
                          : compassPoint(where.bearing)
                      }`}
                </Text>
              ) : null}
              <Text style={[type.meta(12), styles.meta, styles.onLimeSoft]}>
                Set by {meet.byName ?? shortAddress(meet.by)}{' '}
                {formatAgo(meet.ts, now)} · pinned ±{formatDistance(meet.acc)}
              </Text>
              <View style={[styles.openMap, { borderColor: palette.ink }]}>
                <Icon name="map" size={16} color={palette.ink} />
                <Text
                  style={[type.label(12, 0.06), styles.flex, styles.onLime]}
                >
                  Open map
                </Text>
                <Icon name="chevron" size={16} color={palette.ink} />
              </View>
            </Card>
          </Pressable>
        ) : (
          <Text style={[type.body(14), { color: theme.muted }]}>
            No meeting point yet. Stand at the spot and pin it, so anyone who
            loses the crew knows where to go, even if they were out of range
            when you set it.
          </Text>
        )}

        <SectionTitle style={styles.section}>
          {meet ? 'Move it here' : 'Pin it here'}
        </SectionTitle>
        <Field
          value={label}
          onChangeText={setLabel}
          placeholder="Where, e.g. Left of Gate 3"
          maxLength={60}
          style={styles.input}
        />
        <Field
          value={when}
          onChangeText={setWhen}
          placeholder="When (optional), e.g. 11:30 pm"
          maxLength={30}
          style={styles.input}
        />
        <Text style={[type.meta(12), { color: theme.muted }]}>
          {at
            ? 'Uses the spot you picked on the map.'
            : position
            ? `Uses where you're standing now (GPS ±${Math.round(
                position.acc,
              )} m).`
            : 'Waiting for GPS. Or pick the spot on the map.'}
        </Text>
        {at ? (
          <Button
            label="Pin the spot from the map"
            icon="pin"
            size="lg"
            disabled={!meshRunning}
            loading={busy === 'set'}
            onPress={() =>
              run('set', async () => {
                await setMeetHere(groupId, label, when, at);
                navigation.goBack();
              })
            }
            style={styles.cta}
          />
        ) : null}
        <Button
          label="Pin where I'm standing"
          icon="pin"
          size="lg"
          variant={at ? 'secondary' : 'primary'}
          disabled={!position || !meshRunning}
          loading={busy === 'set' && !at}
          onPress={() => run('set', () => setMeetHere(groupId, label, when))}
          style={styles.cta}
        />
        {at ? null : (
          <Button
            label="Pick a spot on the map"
            icon="map"
            variant="secondary"
            onPress={() => navigation.navigate('Map', { groupId })}
            style={styles.cta}
          />
        )}
        {meet ? (
          <Button
            label="Clear meeting point"
            variant="ghostDanger"
            disabled={!meshRunning}
            loading={busy === 'clear'}
            onPress={() => run('clear', () => clearMeet(groupId))}
            style={styles.clear}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  diamond: {
    width: 14,
    height: 14,
    borderWidth: BORDER,
    backgroundColor: palette.paper,
    transform: [{ rotate: '45deg' }],
  },
  when: { marginTop: 8 },
  where: { marginTop: 12 },
  meta: { marginTop: 8 },
  onLime: { color: palette.ink },
  onLimeSoft: { color: palette.ink, opacity: 0.7 },
  openMap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1.5,
  },
  sunk: { transform: [{ translateX: 2 }, { translateY: 2 }] },
  section: { marginTop: 24 },
  input: { marginBottom: 10 },
  cta: { marginTop: 16 },
  clear: { marginTop: 8 },
});
