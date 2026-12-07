import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { BeaconButton } from '../components/BeaconButton';
import { Icon } from '../components/Icon';
import { MeshStatusPill } from '../components/MeshStatusPill';
import { Radar } from '../components/Radar';
import { SosButton } from '../components/SosButton';
import {
  Avatar,
  BORDER,
  Button,
  Card,
  Count,
  Sticker,
  pressedStyle,
} from '../components/ui';
import {
  bearingDeg,
  compassPoint,
  describeOffset,
  distanceMeters,
  formatDistance,
  relativeDirection,
} from '../lib/geo';
import { formatRange, isFresh, rssiToRange } from '../lib/proximity';
import { formatAgo, shortAddress } from '../lib/time';
import { useGroupRadar } from '../lib/useGroupRadar';
import { useNow } from '../lib/useNow';
import type { ScreenProps } from '../navigation/types';
import { setLocationSharing } from '../services/location';
import { openCode } from '../services/codes';
import { sendPing, startMesh, turnOnBluetooth } from '../services/mesh';
import { scanQr } from '../services/scanner';
import { liveBeacon, useGroups } from '../state/groups';
import { useProfile } from '../state/profile';
import { directConv, groupConv, useMessages } from '../state/messages';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme, type Theme } from '../theme';
import { ask } from '../lib/ask';

export function HomeScreen({ navigation }: ScreenProps<'Home'>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow(1000);

  const groups = useGroups(s => s.groups);
  const activeGroupId = useGroups(s => s.activeGroupId);
  const setActiveGroup = useGroups(s => s.setActiveGroup);
  const unread = useMessages(s => s.unread);
  const meshStatus = useRuntime(s => s.meshStatus);
  const position = useRuntime(s => s.position);
  const locationStatus = useRuntime(s => s.locationStatus);
  const locationWaitSince = useRuntime(s => s.locationWaitSince);
  const heading = useRuntime(s => s.heading);
  const headingAvailable = useRuntime(s => s.headingAvailable);
  const proximity = useRuntime(s => s.proximity);
  const shareLocation = useProfile(s => s.shareLocation);
  const myAddress = useProfile(s => s.address);

  const newest = Object.values(groups).sort(
    (a, b) => b.createdAt - a.createdAt,
  )[0];
  const group = (activeGroupId ? groups[activeGroupId] : undefined) ?? newest;

  useEffect(() => {
    if (group && group.id !== activeGroupId) {
      setActiveGroup(group.id);
    }
  }, [group, activeGroupId, setActiveGroup]);

  const { members, located, radarMembers } = useGroupRadar(
    group,
    now,
    theme.faint,
  );
  const [selected, setSelected] = useState<string | undefined>();
  const [radarSize, setRadarSize] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  const selectedMember = selected ? group?.members[selected] : undefined;
  const selectedLocated = located.find(l => l.member.address === selected);
  const useHeading =
    headingAvailable && !!heading && heading.quality !== 'poor';
  const meshRunning = meshStatus === 'running';
  const meshProblem =
    meshStatus === 'bluetooth_off' ||
    meshStatus === 'permission_denied' ||
    meshStatus === 'error';
  const totalUnread = Object.values(unread).reduce((sum, n) => sum + n, 0);
  const groupUnread = group ? unread[groupConv(group.id)] ?? 0 : 0;
  const requests = group ? Object.keys(group.joinRequests).length : 0;
  const sosMembers = members.filter(m => m.sos?.active);
  // Any SOS in this crew, ours or a friend's: Home turns red until it ends.
  const sosOn = !!group?.mySos || sosMembers.length > 0;
  const sosTitle =
    sosMembers.length > 1
      ? `${sosMembers.length} friends sent an SOS`
      : `${sosMembers[0]?.name ?? 'Someone'} sent an SOS`;
  const paused = members.filter(m => !m.loc && m.locPausedAt).length;
  const unplaced = members.length - located.length - paused;
  const meet = group?.meet ?? undefined;
  const meetWhere =
    meet && position
      ? {
          distance: distanceMeters(position, meet),
          bearing: bearingDeg(position, meet),
        }
      : undefined;
  const beacon = liveBeacon(group, now);
  const myBeacon = !!beacon && beacon.by === myAddress;
  const beaconName = beacon
    ? myBeacon
      ? 'You'
      : group?.members[beacon.by]?.name ?? shortAddress(beacon.by)
    : '';
  const beaconWhere =
    beacon && !myBeacon && position
      ? {
          distance: distanceMeters(position, beacon),
          bearing: bearingDeg(position, beacon),
          name: beaconName,
        }
      : undefined;
  const selectedProx = selected ? proximity[selected] : undefined;
  const bleRange = isFresh(selectedProx, now)
    ? rssiToRange(selectedProx.rssi)
    : undefined;
  // Bluetooth wins when GPS can't resolve the distance (error bigger than
  // it) or claims they're farther than Bluetooth could possibly hear.
  const preferBle =
    !!bleRange &&
    (!selectedLocated ||
      !!selectedLocated.ble ||
      selectedLocated.accuracy > selectedLocated.distance);
  const nameOf = (address: string) =>
    address === myAddress
      ? 'you'
      : group?.members[address]?.name ?? shortAddress(address);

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

  const scan = () =>
    run('scan', async () => {
      const value = await scanQr();
      if (!value) {
        return;
      }
      await openCode(value);
    });

  const toggleSharing = () => {
    if (!shareLocation) {
      setLocationSharing(true).catch(() => {});
      return;
    }
    ask(
      'Pause location sharing?',
      'Your crews stop seeing where you are and your last position is removed from their radar. SOS still sends your location.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pause',
          style: 'destructive',
          onPress: () => setLocationSharing(false).catch(() => {}),
        },
      ],
    );
  };

  const sensorLine = (() => {
    if (!shareLocation) {
      return {
        text: 'Sharing paused · tap to share',
        warn: true,
      };
    }
    if (locationStatus === 'denied') {
      return {
        text: 'Location is off for Flare',
        warn: true,
      };
    }
    if (locationStatus === 'off') {
      return { text: 'Phone location is off · turn it on', warn: true };
    }
    if (!position) {
      // A first fix with no signal can take minutes, and may never come
      // indoors. Say what helps instead of spinning forever.
      const slow =
        locationWaitSince !== undefined && now - locationWaitSince > 45_000;
      return slow
        ? { text: 'No GPS yet · try open sky', warn: true }
        : { text: 'Finding GPS…', warn: false };
    }
    if (headingAvailable && heading?.quality === 'poor') {
      return {
        text: 'Compass: wave in a figure 8',
        warn: true,
      };
    }
    if (position.near) {
      return {
        text: `GPS weak · using ${nameOf(position.near)}'s ±${Math.round(
          position.acc,
        )} m`,
        warn: false,
      };
    }
    const stale = now - position.ts > 60_000;
    return {
      text: `GPS ±${Math.round(position.acc)} m${
        stale ? ` · fix ${formatAgo(position.ts, now)}` : ''
      }${useHeading ? '' : ' · north up'}`,
      warn: stale,
    };
  })();

  const beaconDir =
    beaconWhere && useHeading && heading
      ? beaconWhere.bearing - heading.deg
      : beaconWhere?.bearing;

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: theme.background,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 14,
        },
      ]}
    >
      {/* Two rows: sticker and status chips, then the crew name on its own
          line. One row ran the "Crews" switcher under the SOS chip on
          narrower phones. */}
      <View style={styles.headerTop}>
        <Sticker label="Flare" />
        <View style={styles.headerRight}>
          {group ? (
            <SosButton
              groupId={group.id}
              active={!!group.mySos}
              disabled={!meshRunning}
              compact
            />
          ) : null}
          <MeshStatusPill
            onPress={() =>
              meshStatus === 'bluetooth_off'
                ? turnOnBluetooth()
                : navigation.navigate('Status')
            }
          />
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Crews and chats"
        onPress={() => navigation.navigate('Groups')}
        hitSlop={6}
        style={styles.titleRow}
      >
        <Text
          style={[
            type.display(32),
            styles.title,
            { color: sosOn ? palette.red : theme.text },
          ]}
          numberOfLines={2}
        >
          {group?.name ?? 'No crew yet'}
        </Text>
        <View style={styles.titleSide}>
          <View style={styles.down}>
            <Icon name="chevron" size={18} color={theme.muted} />
          </View>
          <Count count={totalUnread} />
        </View>
      </Pressable>

      {meshProblem ? (
        <Notice
          tone="danger"
          onPress={() =>
            meshStatus === 'bluetooth_off' ? turnOnBluetooth() : startMesh()
          }
          title={
            meshStatus === 'bluetooth_off'
              ? 'Bluetooth is off'
              : meshStatus === 'permission_denied'
              ? 'Flare needs Nearby devices'
              : "Mesh couldn't start"
          }
          body={
            meshStatus === 'bluetooth_off'
              ? 'Tap to turn it on'
              : 'Tap to try again'
          }
        />
      ) : null}
      {beacon && !myBeacon ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${beaconName} is calling the crew`}
          onPress={() =>
            group?.members[beacon.by] ? setSelected(beacon.by) : undefined
          }
          style={({ pressed }) => [
            styles.beacon,
            { borderColor: theme.ink },
            pressedStyle(pressed, theme.ink),
          ]}
        >
          <View style={styles.arrowDisc}>
            {beaconDir === undefined ? (
              <Icon name="beacon" size={18} color={palette.pink} />
            ) : (
              <View style={{ transform: [{ rotate: `${beaconDir}deg` }] }}>
                <Svg width={18} height={18} viewBox="0 0 24 24">
                  <Path d="M12 3l7 16-7-4-7 4z" fill={palette.pink} />
                </Svg>
              </View>
            )}
          </View>
          <View style={styles.flex}>
            <Text
              numberOfLines={1}
              style={[type.label(12.5, 0.01), { color: palette.ink }]}
            >
              {beaconName} wants the crew
            </Text>
            <Text numberOfLines={1} style={[type.meta(11.5), styles.onPink]}>
              {beaconWhere
                ? `Head ${compassWord(beaconWhere.bearing)}`
                : 'Waiting for your GPS'}{' '}
              · {formatAgo(beacon.ts, now)}
            </Text>
          </View>
          {beaconWhere ? (
            <Text style={[type.display(22), { color: palette.ink }]}>
              {beaconWhere.distance <=
              Math.max(10, beacon.acc + (position?.acc ?? 0))
                ? 'HERE'
                : formatDistance(beaconWhere.distance).replace(' ', '')}
            </Text>
          ) : null}
        </Pressable>
      ) : null}
      {group && requests > 0 ? (
        <Notice
          tone="amber"
          onPress={() => navigation.navigate('Group', { groupId: group.id })}
          title={`${requests} ${
            requests === 1 ? 'person wants' : 'people want'
          } in`}
          body="Tap to let them in"
        />
      ) : null}

      <View
        style={styles.hero}
        onLayout={e => {
          const { width, height } = e.nativeEvent.layout;
          setRadarSize(Math.floor(Math.min(width, height, 380)));
        }}
      >
        {radarSize > 0 ? (
          <Radar
            size={radarSize}
            members={radarMembers}
            heading={useHeading ? heading?.deg : undefined}
            selected={selected}
            onSelect={address =>
              setSelected(prev => (prev === address ? undefined : address))
            }
            meet={meetWhere}
            beacon={beaconWhere}
            alarm={sosOn}
            onSelectBeacon={
              beacon && group?.members[beacon.by]
                ? () => setSelected(beacon.by)
                : undefined
            }
            onSelectMeet={
              group
                ? () => navigation.navigate('Meet', { groupId: group.id })
                : undefined
            }
          />
        ) : null}
      </View>
      <Pressable
        accessibilityRole="switch"
        accessibilityState={{ checked: shareLocation }}
        accessibilityLabel="Share my location with my crews"
        onPress={toggleSharing}
        hitSlop={10}
        style={styles.sensorRow}
      >
        <Text
          numberOfLines={1}
          style={[
            type.label(10.5, 0.08),
            { color: sensorLine.warn ? theme.warning : theme.muted },
          ]}
        >
          {sensorLine.text}
        </Text>
        {group && shareLocation ? (
          <>
            <Text style={[type.label(10.5), { color: theme.muted }]}>·</Text>
            <View
              style={[styles.liveDot, { backgroundColor: theme.success }]}
            />
            <Text style={[type.label(10.5, 0.08), { color: theme.text }]}>
              Sharing
            </Text>
          </>
        ) : null}
      </Pressable>

      <Card style={styles.sheet} edge={sosOn ? palette.red : undefined}>
        {!group ? (
          <>
            <Text style={[type.display(19), { color: theme.text }]}>
              Start a crew
            </Text>
            <Text style={[type.body(13), styles.sub, { color: theme.muted }]}>
              Make one and have friends scan your code, or scan a friend's crew
              code to join.
            </Text>
            <View style={styles.actionsGrid}>
              <Button
                label="Scan code"
                icon="scan"
                variant="secondary"
                disabled={!meshRunning}
                loading={busy === 'scan'}
                onPress={scan}
                style={styles.flex}
              />
              <Button
                label="New crew"
                icon="plus"
                disabled={!meshRunning}
                onPress={() => navigation.navigate('NewGroup')}
                style={styles.flex}
              />
            </View>
          </>
        ) : selectedMember ? (
          <>
            <View style={styles.sheetTop}>
              <Avatar
                name={selectedMember.name}
                color={selectedMember.color ?? theme.faint}
                size={46}
              />
              <View style={styles.flex}>
                <Text
                  style={[type.display(20), { color: theme.text }]}
                  numberOfLines={1}
                >
                  {selectedMember.name ?? shortAddress(selectedMember.address)}
                </Text>
                <Text
                  style={[type.meta(12), styles.sub, { color: theme.muted }]}
                  numberOfLines={1}
                >
                  {selectedLocated?.ble
                    ? selectedLocated.ble.high <= 3
                      ? 'Right next to you'
                      : 'Close by · Find shows the way'
                    : selectedMember.loc?.near
                    ? selectedMember.loc.near === myAddress
                      ? 'Weak GPS · placed by yours'
                      : `Weak GPS · placed by ${nameOf(
                          selectedMember.loc.near,
                        )}'s`
                    : selectedLocated && useHeading && heading
                    ? relativeDirection(selectedLocated.bearing - heading.deg)
                    : selectedMember.loc
                    ? 'On the radar'
                    : selectedMember.locPausedAt
                    ? 'Paused location sharing'
                    : 'No location yet'}
                </Text>
              </View>
              {preferBle && bleRange ? (
                <View style={styles.distanceBlock}>
                  <Text style={[type.display(24), { color: theme.text }]}>
                    {formatRange(bleRange)}
                  </Text>
                  <Text style={[type.label(9.5), { color: theme.muted }]}>
                    Bluetooth
                  </Text>
                </View>
              ) : selectedLocated ? (
                <View style={styles.distanceBlock}>
                  <Text style={[type.display(26), { color: theme.text }]}>
                    {formatDistance(selectedLocated.distance)}
                  </Text>
                  <Text style={[type.label(9.5), { color: theme.muted }]}>
                    away
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={[styles.metrics, { borderColor: theme.border }]}>
              <Metric
                theme={theme}
                label="Direction"
                value={
                  selectedLocated?.ble
                    ? 'Close by'
                    : selectedLocated
                    ? `${compassPoint(selectedLocated.bearing)} ${
                        Math.round(selectedLocated.bearing) % 360
                      }°`
                    : '—'
                }
              />
              <Metric
                theme={theme}
                label="Seen"
                value={
                  selectedMember.loc
                    ? formatAgo(selectedMember.loc.ts, now)
                    : '—'
                }
              />
              <Metric
                theme={theme}
                label="Accuracy"
                value={
                  selectedLocated
                    ? `±${formatDistance(selectedLocated.accuracy)}`
                    : '—'
                }
              />
            </View>
            <View style={styles.actionsGrid}>
              <Button
                label="Chat"
                icon="chat"
                variant="secondary"
                onPress={() =>
                  navigation.navigate('Chat', {
                    conv: directConv(selectedMember.address),
                  })
                }
                style={styles.flex}
              />
              <Button
                label="Find"
                icon="find"
                variant="secondary"
                onPress={() =>
                  navigation.navigate('Find', {
                    address: selectedMember.address,
                    groupId: group.id,
                  })
                }
                style={styles.flex}
              />
            </View>
            <Button
              label="Ping their phone"
              icon="bell"
              size="lg"
              disabled={!meshRunning}
              loading={busy === 'ping'}
              onPress={() =>
                run('ping', () => sendPing(group.id, selectedMember.address))
              }
              style={styles.wide}
            />
          </>
        ) : (
          <>
            {sosMembers.length > 0 ? (
              // In place of the crew line, same height: the radar above must
              // not shrink when an SOS arrives.
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${sosTitle}. Show them on the radar`}
                onPress={() => setSelected(sosMembers[0].address)}
                style={({ pressed }) => [
                  styles.sheetTop,
                  styles.sosRow,
                  { borderColor: theme.ink },
                  pressedStyle(pressed, theme.ink),
                ]}
              >
                <View style={styles.flex}>
                  <Text
                    numberOfLines={1}
                    style={[type.label(12.5, 0.03), styles.white]}
                  >
                    {sosTitle}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[type.meta(11.5), styles.soft, styles.white]}
                  >
                    {`${
                      sosMembers[0].sos
                        ? formatAgo(sosMembers[0].sos.ts, now)
                        : ''
                    } · tap to see where`}
                  </Text>
                </View>
                <Icon name="chevron" size={16} color="#FFFFFF" />
              </Pressable>
            ) : group.mySos ? (
              <View
                style={[
                  styles.sheetTop,
                  styles.sosRow,
                  { borderColor: theme.ink },
                ]}
              >
                <View style={styles.flex}>
                  <Text
                    numberOfLines={1}
                    style={[type.label(12.5, 0.03), styles.white]}
                  >
                    Your SOS is on
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[type.meta(11.5), styles.soft, styles.white]}
                  >
                    Your crew sees where you are · tap SOS ON to end it
                  </Text>
                </View>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Crew details"
                onPress={() =>
                  navigation.navigate('Group', { groupId: group.id })
                }
                style={styles.sheetTop}
              >
                <View style={styles.flex}>
                  <Text style={[type.display(18), { color: theme.text }]}>
                    {members.length === 0
                      ? 'Just you so far'
                      : `${members.length + 1} of you, ${located.length} found`}
                  </Text>
                  <Text
                    style={[type.meta(12), styles.sub, { color: theme.muted }]}
                    numberOfLines={1}
                  >
                    {members.length === 0
                      ? 'Invite friends from crew details'
                      : unplaced > 0 || paused > 0
                      ? [
                          unplaced > 0 && `${unplaced} not on the radar yet`,
                          paused > 0 && `${paused} went dark`,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Tap a dot for distance and direction'}
                  </Text>
                </View>
                <Icon name="chevron" size={18} color={theme.muted} />
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => navigation.navigate('Meet', { groupId: group.id })}
              style={[styles.meetRow, { borderColor: theme.border }]}
            >
              <View
                style={[
                  styles.diamond,
                  { borderColor: theme.ink },
                  meet && styles.lime,
                ]}
              />
              <Text
                style={[
                  type.label(11.5, 0.03),
                  styles.flex,
                  { color: theme.text },
                ]}
                numberOfLines={1}
              >
                {meet
                  ? `${meet.label}${meet.when ? ` · ${meet.when}` : ''}`
                  : 'Set a meeting point'}
              </Text>
              {meet && meetWhere ? (
                <Text style={[type.label(11.5, 0.03), { color: theme.muted }]}>
                  {describeOffset(
                    meetWhere.distance,
                    meetWhere.bearing,
                    meet.acc + (position?.acc ?? 0),
                  )}
                </Text>
              ) : null}
            </Pressable>
            <View style={styles.actionsGrid}>
              <Button
                label="Chat"
                icon="chat"
                variant="secondary"
                count={groupUnread}
                onPress={() =>
                  navigation.navigate('Chat', { conv: groupConv(group.id) })
                }
                style={styles.flex}
              />
              <Button
                label="Map"
                icon="map"
                variant="secondary"
                onPress={() =>
                  navigation.navigate('Map', { groupId: group.id })
                }
                style={styles.flex}
              />
            </View>
            <BeaconButton
              groupId={group.id}
              groupName={group.name}
              active={myBeacon}
              since={myBeacon && beacon ? formatAgo(beacon.ts, now) : undefined}
              disabled={!meshRunning}
              style={styles.wide}
            />
          </>
        )}
      </Card>
    </View>
  );
}

const WORDS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
function compassWord(bearing: number) {
  return WORDS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

/** Full-width status strip under the header. */
function Notice({
  title,
  body,
  onPress,
  tone,
}: {
  title: string;
  body?: string;
  onPress?: () => void;
  tone?: 'danger' | 'amber';
}) {
  const theme = useTheme();
  const bg =
    tone === 'danger'
      ? palette.red
      : tone === 'amber'
      ? palette.amber
      : theme.surface;
  const fg = tone === 'danger' ? '#FFFFFF' : tone ? palette.ink : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}${body ? `, ${body}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.notice,
        { backgroundColor: bg, borderColor: theme.ink },
        pressedStyle(pressed, theme.ink),
      ]}
    >
      <View style={styles.flex}>
        <Text numberOfLines={1} style={[type.label(12, 0.02), { color: fg }]}>
          {title}
        </Text>
        {body ? (
          <Text
            numberOfLines={1}
            style={[type.meta(11.5), styles.soft, { color: fg }]}
          >
            {body}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron" size={16} color={fg} />
    </Pressable>
  );
}

function Metric({
  theme,
  label,
  value,
}: {
  theme: Theme;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.metric}>
      <Text style={[type.label(9.5, 0.1), { color: theme.muted }]}>
        {label}
      </Text>
      <Text
        style={[type.title(14), styles.metricValue, { color: theme.text }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

const SHEET_TOP = 48;
const SHEET_ROW = 56;

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 18 },
  flex: { flex: 1, minWidth: 0 },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
  titleSide: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  down: { transform: [{ rotate: '90deg' }] },
  title: { flexShrink: 1 },
  notice: {
    marginTop: 12,
    borderWidth: BORDER,
    borderRadius: 14,
    paddingVertical: 9,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  beacon: {
    marginTop: 14,
    borderWidth: BORDER,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: palette.pink,
  },
  onPink: { color: palette.ink, opacity: 0.8 },
  arrowDisc: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 6,
  },
  sensorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginBottom: 10,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  sheet: { borderRadius: 20 },
  // Both sheet variants (crew / tapped friend) are the same height, so
  // tapping a dot never resizes the radar above.
  sheetTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: SHEET_TOP,
  },
  sub: { marginTop: 4 },
  sosRow: {
    backgroundColor: palette.red,
    borderWidth: BORDER,
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  white: { color: '#FFFFFF' },
  distanceBlock: { alignItems: 'flex-end' },
  metrics: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1.5,
    height: SHEET_ROW,
  },
  metric: { flex: 1 },
  metricValue: { marginTop: 4 },
  meetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1.5,
    height: SHEET_ROW,
  },
  diamond: {
    width: 11,
    height: 11,
    borderWidth: BORDER,
    transform: [{ rotate: '45deg' }],
  },
  actionsGrid: { flexDirection: 'row', gap: 10, marginTop: 14 },
  wide: { marginTop: 10 },
  soft: { opacity: 0.8 },
  lime: { backgroundColor: palette.lime },
});
