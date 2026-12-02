import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackActions } from '@react-navigation/native';
import { navigationRef } from '../navigation/types';
import { useGroups } from '../state/groups';
import { directConv } from '../state/messages';
import { useRuntime, type Alert } from '../state/runtime';
import { hardShadow, palette, type, useTheme } from '../theme';
import { Icon } from './Icon';
import { BORDER } from './ui';

const INFO_TIMEOUT_MS = 6000;

/** In-app banners for pings, SOS, join requests and messages. */
export function AlertHost() {
  const alerts = useRuntime(s => s.alerts);
  const current = alerts[alerts.length - 1];
  if (!current) {
    return null;
  }
  return <Banner key={current.id} alert={current} />;
}

function Banner({ alert }: { alert: Alert }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const dismiss = useRuntime(s => s.dismissAlert);
  const danger = alert.tone === 'danger';
  const beacon = alert.key?.startsWith('beacon:') ?? false;
  const ping = alert.key?.startsWith('ping:') ?? false;
  const bg = danger
    ? palette.red
    : beacon
    ? palette.pink
    : ping
    ? palette.lime
    : theme.surface;
  const fg = danger ? '#FFFFFF' : beacon || ping ? palette.ink : theme.text;
  // Plain banners use the theme ink, so they keep an edge in dark mode.
  const edge = danger || beacon || ping ? palette.ink : theme.ink;

  useEffect(() => {
    if (danger) {
      return;
    }
    const id = setTimeout(() => dismiss(alert.id), INFO_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [alert.id, danger, dismiss]);

  const open = () => {
    dismiss(alert.id);
    if (!navigationRef.isReady()) {
      return;
    }
    if (alert.target?.groupId) {
      // Show that group on the radar.
      useGroups.getState().setActiveGroup(alert.target.groupId);
      navigationRef.dispatch(StackActions.popTo('Home'));
    } else if (alert.target?.address) {
      navigationRef.navigate('Chat', {
        conv: directConv(alert.target.address),
      });
    }
  };

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrap, { top: insets.top + 8 }]}
    >
      <Pressable
        accessibilityRole="alert"
        onPress={open}
        style={[
          styles.banner,
          { backgroundColor: bg, borderColor: edge },
          hardShadow(edge, 4),
        ]}
      >
        {beacon || danger || ping ? (
          <View style={styles.badge}>
            <Icon
              name={beacon ? 'beacon' : 'bell'}
              size={18}
              color={beacon ? palette.pink : ping ? palette.lime : palette.red}
            />
          </View>
        ) : null}
        <View style={styles.textBox}>
          <Text style={[type.label(13, 0.02), { color: fg }]}>
            {alert.title}
          </Text>
          {alert.body ? (
            <Text
              numberOfLines={2}
              style={[type.meta(12), styles.body, { color: fg }]}
            >
              {alert.body}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          hitSlop={12}
          onPress={() => dismiss(alert.id)}
        >
          <Icon name="close" size={18} color={fg} />
        </Pressable>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 14,
    right: 14,
  },
  banner: {
    borderRadius: 16,
    borderWidth: BORDER,
    paddingVertical: 11,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  badge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBox: { flex: 1 },
  body: { marginTop: 2, opacity: 0.85 },
});
