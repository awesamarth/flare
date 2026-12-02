import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BORDER, Button, Sticker, TopBar } from '../components/ui';
import type { ScreenProps } from '../navigation/types';
import { groupInviteLink, personalLink } from '../services/mesh';
import { useGroups } from '../state/groups';
import { useProfile } from '../state/profile';
import { hardShadow, palette, type, useTheme } from '../theme';

export function ShareCodeScreen({
  navigation,
  route,
}: ScreenProps<'ShareCode'>) {
  const { groupId } = route.params;
  const theme = useTheme();
  const group = useGroups(s => (groupId ? s.groups[groupId] : undefined));
  const name = useProfile(s => s.name);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const insets = useSafeAreaInsets();

  useEffect(() => {
    let active = true;
    (groupId ? groupInviteLink(groupId) : personalLink())
      .then(value => active && setLink(value))
      .catch(
        e => active && setError(e instanceof Error ? e.message : String(e)),
      );
    return () => {
      active = false;
    };
  }, [groupId]);

  return (
    <View style={[styles.flex, { backgroundColor: theme.background }]}>
      <TopBar
        title={groupId ? 'Invite' : 'My code'}
        subtitle={groupId ? group?.name ?? 'Crew' : name ?? undefined}
        onBack={() => navigation.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 28 },
        ]}
      >
        <Text style={[type.body(14), styles.lead, { color: theme.muted }]}>
          {groupId
            ? group?.isAdmin
              ? "Friends scan this to ask to join. You let each one in, so stay close till they're in."
              : 'Friends scan this to ask the crew admin to let them in.'
            : 'Someone running a crew can scan this to add you straight in.'}
        </Text>

        <View style={styles.ticketWrap}>
          <View
            style={[
              styles.ticket,
              { borderColor: theme.ink },
              hardShadow(theme.ink, 5),
            ]}
          >
            <View style={styles.ticketTop}>
              <Sticker label={groupId ? 'Crew pass' : 'Flare'} />
              <Text
                numberOfLines={1}
                style={[type.display(17), styles.ticketName]}
              >
                {groupId ? group?.name ?? 'Crew' : name}
              </Text>
            </View>
            <View style={styles.qr}>
              {link ? (
                // Always dark-on-white: scanners read that most reliably.
                <QRCode
                  value={link}
                  size={236}
                  color="#000000"
                  backgroundColor="#FFFFFF"
                  quietZone={12}
                />
              ) : error ? (
                <Text style={[type.meta(13), styles.error]}>{error}</Text>
              ) : (
                <ActivityIndicator color={palette.ink} />
              )}
            </View>
          </View>
        </View>

        {link ? (
          <Button
            label="Share as link"
            icon="share"
            variant="secondary"
            onPress={() => Share.share({ message: link })}
            style={styles.share}
          />
        ) : null}
        <Text style={[type.meta(12), styles.hint, { color: theme.muted }]}>
          Scanning in person is safest. A link works too, but only send it to
          people you trust.
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 18, paddingTop: 4 },
  lead: { textAlign: 'center', paddingHorizontal: 6 },
  ticketWrap: { alignItems: 'center', marginTop: 22 },
  ticket: {
    width: 282,
    borderRadius: 22,
    borderWidth: BORDER,
    backgroundColor: '#FFFFFF',
    paddingTop: 14,
    paddingBottom: 10,
    alignItems: 'center',
  },
  ticketTop: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  ticketName: { flex: 1, color: palette.ink },
  qr: {
    width: 262,
    height: 262,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { padding: 16, textAlign: 'center', color: palette.red },
  share: { marginTop: 26 },
  hint: { marginTop: 14, textAlign: 'center' },
});
