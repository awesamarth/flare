import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { BORDER, Button, Card, TopBar } from '../components/ui';
import {
  bearingDeg,
  compassPoint,
  distanceMeters,
  formatDistance,
  relativeDirection,
} from '../lib/geo';
import {
  formatRange,
  isFresh,
  rssiToRange,
  signalStrength,
} from '../lib/proximity';
import { formatAgo, shortAddress } from '../lib/time';
import { useNow } from '../lib/useNow';
import type { ScreenProps } from '../navigation/types';
import { sendPing } from '../services/mesh';
import { useGroups } from '../state/groups';
import { directConv } from '../state/messages';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme } from '../theme';
import { ask } from '../lib/ask';

/**
 * Close-range finder. GPS gets you to the right area; Bluetooth signal does
 * the last stretch, where GPS error is bigger than the distance itself.
 */
export function FindScreen({ navigation, route }: ScreenProps<'Find'>) {
  const { groupId, address } = route.params;
  const theme = useTheme();
  const now = useNow(500);
  const member = useGroups(s =>
    groupId ? s.groups[groupId]?.members[address] : undefined,
  );
  const proximity = useRuntime(s => s.proximity[address]);
  const position = useRuntime(s => s.position);
  const heading = useRuntime(s => s.heading);
  const meshRunning = useRuntime(s => s.meshStatus === 'running');
  const [haptics, setHaptics] = useState(true);

  const name = member?.name ?? shortAddress(address);
  const fresh = isFresh(proximity, now);
  const range = fresh ? rssiToRange(proximity.rssi) : undefined;

  // Pulse faster the closer they are, like a metal detector.
  const strength = fresh ? signalStrength(proximity.rssi) : 0;
  useEffect(() => {
    if (!haptics || !fresh) {
      return;
    }
    const interval = Math.round(1600 - strength * 1300);
    const id = setInterval(() => Vibration.vibrate(30), interval);
    return () => clearInterval(id);
  }, [haptics, fresh, strength]);
  useEffect(() => () => Vibration.cancel(), []);

  const gps =
    position && member?.loc
      ? {
          distance: distanceMeters(position, member.loc),
          bearing: bearingDeg(position, member.loc),
          accuracy: position.acc + member.loc.acc,
        }
      : undefined;

  const insets = useSafeAreaInsets();
  const heat = !fresh
    ? { word: 'No signal', bg: theme.surfaceAlt, fg: theme.muted }
    : strength > 0.75
    ? { word: 'Hot', bg: palette.red, fg: '#FFFFFF' }
    : strength > 0.5
    ? { word: 'Getting warm', bg: palette.orange, fg: palette.ink }
    : strength > 0.25
    ? { word: 'Cool', bg: palette.sky, fg: palette.ink }
    : { word: 'Cold', bg: palette.cobalt, fg: '#FFFFFF' };
  const trend = !fresh
    ? null
    : proximity.trend === 'closer'
    ? { title: 'Warmer', body: 'Keep going this way', rotate: 0 }
    : proximity.trend === 'farther'
    ? { title: 'Colder', body: 'Turn around', rotate: 180 }
    : { title: 'Steady', body: 'Try another direction', rotate: 90 };
  const lit = Math.round(strength * METER.length);

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title={`Find ${name}`}
        subtitle={fresh ? 'Bluetooth · live' : 'Bluetooth · not in range'}
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        <Card style={styles.hero}>
          <View
            style={[
              styles.state,
              { backgroundColor: heat.bg, borderColor: theme.ink },
            ]}
          >
            <Text style={[type.label(11, 0.14), { color: heat.fg }]}>
              {heat.word}
            </Text>
          </View>
          <Text
            style={[
              type.display(range ? 56 : 30),
              styles.rangeText,
              range ? styles.lowerUnit : null,
              { color: theme.text },
            ]}
          >
            {range ? formatRange(range) : 'Out of range'}
          </Text>
          <Text style={[type.meta(12), styles.center, { color: theme.muted }]}>
            {range
              ? `Rough range from ${name}'s phone signal`
              : `${name} isn't in direct Bluetooth range (roughly 10 to 30 m). Use GPS below to get closer.`}
          </Text>
          <View style={styles.meter}>
            {METER.map((color, i) => (
              <View
                key={i}
                style={[
                  styles.cell,
                  { height: `${30 + i * 7}%`, borderColor: theme.ink },
                  i < lit && { backgroundColor: color },
                  i >= lit && styles.cellOff,
                ]}
              />
            ))}
          </View>
          <View style={styles.meterLabels}>
            <Text style={[type.label(9.5, 0.1), { color: theme.muted }]}>
              Cold
            </Text>
            <Text style={[type.label(9.5, 0.1), { color: theme.muted }]}>
              Hot
            </Text>
          </View>
        </Card>

        {trend ? (
          <Card style={styles.trend}>
            <View style={[styles.arrow, { borderColor: theme.ink }]}>
              <View style={{ transform: [{ rotate: `${trend.rotate}deg` }] }}>
                <Icon
                  name="arrowUp"
                  size={20}
                  color={palette.ink}
                  strokeWidth={2.6}
                />
              </View>
            </View>
            <View style={styles.flex}>
              <Text style={[type.label(13, 0.02), { color: theme.text }]}>
                {trend.title}
              </Text>
              <Text style={[type.meta(11.5), { color: theme.muted }]}>
                {trend.body} · {formatAgo(proximity.at, now)}
              </Text>
            </View>
          </Card>
        ) : null}

        <Card style={styles.trend}>
          <View
            style={[
              styles.arrow,
              { borderColor: theme.ink, backgroundColor: theme.surfaceAlt },
            ]}
          >
            {gps ? (
              <View
                style={{
                  transform: [
                    {
                      rotate: `${gps.bearing - (heading ? heading.deg : 0)}deg`,
                    },
                  ],
                }}
              >
                <Icon
                  name="arrowUp"
                  size={20}
                  color={theme.text}
                  strokeWidth={2.6}
                />
              </View>
            ) : (
              <Icon name="location" size={20} color={theme.muted} />
            )}
          </View>
          <View style={styles.flex}>
            <Text style={[type.label(13, 0.02), { color: theme.text }]}>
              {gps
                ? `GPS · ${formatDistance(gps.distance)} ${
                    heading
                      ? relativeDirection(gps.bearing - heading.deg)
                      : compassPoint(gps.bearing)
                  }`
                : 'GPS'}
            </Text>
            <Text style={[type.meta(11.5), { color: theme.muted }]}>
              {gps
                ? `±${formatDistance(gps.accuracy)} · their fix ${formatAgo(
                    member?.loc?.ts ?? 0,
                    now,
                  )}${
                    gps.accuracy > gps.distance ? ' · too close for GPS' : ''
                  }`
                : member?.loc
                ? 'Waiting for your GPS…'
                : `${name} hasn't shared a location yet`}
            </Text>
          </View>
        </Card>

        <Text style={[type.meta(11.5), styles.hint, { color: theme.muted }]}>
          Bodies and walls block Bluetooth, so the range jumps around. Walk
          slowly and watch which way it moves.
        </Text>

        <View style={styles.row}>
          <Button
            label="Chat"
            icon="chat"
            variant="secondary"
            onPress={() =>
              navigation.navigate('Chat', { conv: directConv(address) })
            }
            style={styles.flex}
          />
          <Button
            label={haptics ? 'Buzz on' : 'Buzz off'}
            icon="radar"
            variant="secondary"
            accessibilityLabel={`Vibration pulses ${haptics ? 'on' : 'off'}`}
            onPress={() => setHaptics(h => !h)}
            style={styles.flex}
          />
        </View>
        {groupId ? (
          <Button
            label={`Ping ${name}'s phone`}
            icon="bell"
            size="lg"
            disabled={!meshRunning}
            onPress={() =>
              sendPing(groupId, address).catch(e =>
                ask(
                  "Ping didn't send",
                  e instanceof Error ? e.message : String(e),
                ),
              )
            }
            style={styles.ping}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}

/** Cold to hot. */
const METER = [
  palette.cobalt,
  palette.cobalt,
  palette.sky,
  palette.sky,
  palette.amber,
  palette.amber,
  palette.orange,
  palette.orange,
  palette.red,
  palette.red,
];

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  hero: { alignItems: 'center', paddingTop: 18 },
  state: {
    borderWidth: BORDER,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  rangeText: { marginTop: 14, textAlign: 'center' },
  lowerUnit: { textTransform: 'none' },
  center: { textAlign: 'center', marginTop: 6, paddingHorizontal: 8 },
  meter: {
    marginTop: 16,
    alignSelf: 'stretch',
    height: 44,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  cell: { flex: 1, borderWidth: 1.5, borderRadius: 4 },
  cellOff: { opacity: 0.35 },
  meterLabels: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
  },
  trend: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  arrow: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: BORDER,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { textAlign: 'center', marginTop: 14, paddingHorizontal: 10 },
  row: { flexDirection: 'row', gap: 10, marginTop: 18 },
  ping: { marginTop: 10 },
});
