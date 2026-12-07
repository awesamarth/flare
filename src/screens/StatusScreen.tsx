import React, { useEffect, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, SectionTitle, TopBar } from '../components/ui';
import type { ScreenProps } from '../navigation/types';
import { formatAgo, shortAddress } from '../lib/time';
import { useNow } from '../lib/useNow';
import { formatRange, isFresh, rssiToRange } from '../lib/proximity';
import {
  getMeshDiagnostics,
  restartMesh,
  startMesh,
  turnOnBluetooth,
} from '../services/mesh';
import { useProfile } from '../state/profile';
import { useRuntime } from '../state/runtime';
import { palette, type, useTheme } from '../theme';
import { ask } from '../lib/ask';
import {
  DEMO_GROUP,
  clearDemo,
  demoBeacon,
  demoIncoming,
  demoSos,
  seedDemo,
} from '../lib/demo';
import { useGroups } from '../state/groups';

const STATUS_WORDS: Record<string, string> = {
  idle: 'Not started',
  starting: 'Starting',
  running: 'Running',
  bluetooth_off: 'Bluetooth off',
  permission_denied: 'Needs permission',
  error: 'Error',
};

/** What's actually working right now. For users and for us when debugging. */
export function StatusScreen({ navigation }: ScreenProps<'Status'>) {
  const demoOn = useGroups(s => !!s.groups[DEMO_GROUP]);
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow(2000);
  const address = useProfile(s => s.address);
  const advertiseNodeHash = useProfile(s => s.advertiseNodeHash);
  const setAdvertiseNodeHash = useProfile(s => s.setAdvertiseNodeHash);
  const runtime = useRuntime();
  const [diag, setDiag] =
    useState<Awaited<ReturnType<typeof getMeshDiagnostics>>>(null);

  useEffect(() => {
    let active = true;
    const load = () =>
      getMeshDiagnostics()
        .then(d => active && setDiag(d))
        .catch(() => {});
    load();
    const id = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [runtime.meshStatus]);

  const neighbors = Object.values(runtime.neighbors).sort(
    (a, b) => b.seenAt - a.seenAt,
  );

  const row = (label: string, value: string, tone?: string) => (
    <View style={styles.row} key={label}>
      <Text
        style={[type.label(10.5, 0.08), styles.label, { color: theme.muted }]}
      >
        {label}
      </Text>
      <Text
        style={[type.title(13.5), styles.value, { color: tone ?? theme.text }]}
        selectable
      >
        {value}
      </Text>
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title="Status"
        subtitle="What's actually working right now"
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <SectionTitle>Mesh</SectionTitle>
        <Card>
          {row(
            'Status',
            STATUS_WORDS[runtime.meshStatus] ?? runtime.meshStatus,
            runtime.meshStatus === 'running' ? theme.success : theme.warning,
          )}
          {runtime.meshError
            ? row('Error', runtime.meshError, theme.danger)
            : null}
          {row('Your address', address ?? 'not ready')}
          {row('Transports', diag?.transports.join(', ') || '—')}
          {row('Bluetooth peers', diag?.blePeers?.toString() ?? '—')}
          {runtime.transport ? row('Current route', runtime.transport) : null}
          {row(
            'Battery (to mesh)',
            runtime.battery
              ? `${Math.round(runtime.battery.level)}%${
                  runtime.battery.charging ? ' · charging' : ''
                } · ${formatAgo(runtime.battery.at, now)}`
              : 'not reported',
          )}
          {runtime.meshStatus !== 'running' &&
          runtime.meshStatus !== 'starting' ? (
            <Button
              label={
                runtime.meshStatus === 'bluetooth_off'
                  ? 'Turn on Bluetooth'
                  : 'Start mesh'
              }
              size="sm"
              onPress={() =>
                runtime.meshStatus === 'bluetooth_off'
                  ? turnOnBluetooth()
                  : startMesh()
              }
              style={styles.button}
            />
          ) : null}
        </Card>

        <SectionTitle style={styles.section}>
          {`Nearby devices · ${neighbors.length}`}
        </SectionTitle>
        <Card>
          {neighbors.length === 0 ? (
            <Text style={[type.body(13), { color: theme.muted }]}>
              No Flare phones in Bluetooth range right now. Range is roughly 10
              to 30 m per hop.
            </Text>
          ) : (
            neighbors.map(n => {
              const prox = runtime.proximity[n.id];
              const live = isFresh(prox, now)
                ? ` · ${Math.round(prox.rssi)} dBm (${formatRange(
                    rssiToRange(prox.rssi),
                  )})`
                : n.rssi !== undefined
                ? ` · ${n.rssi} dBm`
                : '';
              return row(
                shortAddress(n.id),
                `${n.transport}${live} · ${formatAgo(n.seenAt, now)}`,
              );
            })
          )}
        </Card>

        {Platform.OS === 'android' ? (
          <>
            <SectionTitle style={styles.section}>Privacy</SectionTitle>
            <Card>
              <View style={styles.switchRow}>
                <Text
                  style={[
                    type.label(12.5, 0.02),
                    styles.flex,
                    { color: theme.text },
                  ]}
                >
                  Let iPhones measure distance to me
                </Text>
                <Switch
                  value={advertiseNodeHash}
                  trackColor={{ true: palette.lime, false: theme.surfaceAlt }}
                  thumbColor={advertiseNodeHash ? palette.ink : theme.faint}
                  onValueChange={on => {
                    setAdvertiseNodeHash(on);
                    restartMesh().catch(e =>
                      ask(
                        'Mesh restart failed',
                        e instanceof Error ? e.message : String(e),
                      ),
                    );
                  }}
                />
              </View>
              <Text
                style={[type.body(12.5), styles.hint, { color: theme.muted }]}
              >
                Android changes its Bluetooth address often, so iPhones lose
                track of which signal is you. This adds a fixed tag to your
                Bluetooth broadcast so they can. The cost: anyone scanning
                nearby can follow your phone by that tag. Turn it on at the
                event, off after.
              </Text>
            </Card>
          </>
        ) : null}

        {__DEV__ ? (
          <>
            <SectionTitle style={styles.section}>
              Demo crew · debug only
            </SectionTitle>
            <Card>
              <Text style={[type.body(12.5), { color: theme.muted }]}>
                Five made-up friends around you, for screenshots. Stays on this
                phone, nothing goes over the mesh.
              </Text>
              <View style={styles.demoGrid}>
                {(
                  [
                    [demoOn ? 'Reset demo' : 'Start demo', seedDemo],
                    ['Message', () => demoIncoming()],
                    ['Beacon on', () => demoBeacon(true)],
                    ['Beacon off', () => demoBeacon(false)],
                    ['SOS on', () => demoSos(true)],
                    ['SOS off', () => demoSos(false)],
                    ['Remove demo', clearDemo],
                  ] as const
                ).map(([label, action]) =>
                  !demoOn && label !== 'Start demo' ? null : (
                    <Button
                      key={label}
                      label={label}
                      size="sm"
                      variant={
                        label === 'Start demo' || label === 'Reset demo'
                          ? 'primary'
                          : 'secondary'
                      }
                      onPress={() => action()}
                    />
                  ),
                )}
              </View>
            </Card>
          </>
        ) : null}

        <SectionTitle style={styles.section}>Sensors</SectionTitle>
        <Card>
          {row('Location', runtime.locationStatus)}
          {runtime.position
            ? row(
                'Last fix',
                `±${Math.round(runtime.position.acc)} m · ${formatAgo(
                  runtime.position.ts,
                  now,
                )}`,
              )
            : null}
          {row(
            'Compass',
            !runtime.headingAvailable
              ? 'not available'
              : runtime.heading
              ? `${Math.round(runtime.heading.deg)}° · ${
                  runtime.heading.quality
                }`
              : 'starting',
          )}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  demoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  section: { marginTop: 22 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
    gap: 12,
  },
  label: { flexShrink: 0 },
  value: { flexShrink: 1, textAlign: 'right' },
  button: { marginTop: 12, alignSelf: 'flex-start' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  hint: { marginTop: 8 },
});
