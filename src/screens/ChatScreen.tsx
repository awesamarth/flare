import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  launchCamera,
  launchImageLibrary,
  type ImagePickerResponse,
} from 'react-native-image-picker';
import { keyboardBehavior } from '../lib/keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getMedia } from '../lib/media';
import { formatClock, shortAddress } from '../lib/time';
import type { ScreenProps } from '../navigation/types';
import { sendChat, sendPhoto, setActiveConversation } from '../services/mesh';
import { useGroups } from '../state/groups';
import { useMessages, type ChatMessage } from '../state/messages';
import { useRuntime } from '../state/runtime';
import { Icon, type IconName } from '../components/Icon';
import {
  BORDER,
  Field,
  IconButton,
  TopBar,
  pressedStyle,
} from '../components/ui';
import { hardShadow, palette, type, useTheme, type Theme } from '../theme';

const EMPTY: ChatMessage[] = [];

export function ChatScreen({ navigation, route }: ScreenProps<'Chat'>) {
  const { conv } = route.params;
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const isGroup = conv.startsWith('g:');
  const target = conv.slice(2);

  const messages = useMessages(s => s.conversations[conv] ?? EMPTY);
  const directPeer = useMessages(s =>
    isGroup ? undefined : s.directPeers[target],
  );
  const group = useGroups(s => (isGroup ? s.groups[target] : undefined));
  const knownMember = useGroups(s => {
    if (isGroup) {
      return undefined;
    }
    for (const g of Object.values(s.groups)) {
      if (g.members[target]) {
        return g.members[target];
      }
    }
    return undefined;
  });
  const meshRunning = useRuntime(s => s.meshStatus === 'running');
  const [draft, setDraft] = useState('');
  const [viewing, setViewing] = useState<string | null>(null);

  const pickPhoto = () => {
    // Small and compressed: photos crawl over Bluetooth (a few KB/s).
    const options = {
      mediaType: 'photo' as const,
      maxWidth: 1280,
      maxHeight: 1280,
      quality: 0.6 as const,
      includeBase64: true,
    };
    const handle = (result: ImagePickerResponse) => {
      const asset = result.assets?.[0];
      if (result.didCancel || !asset?.base64) {
        if (result.errorMessage) {
          Alert.alert("Couldn't get the photo", result.errorMessage);
        }
        return;
      }
      sendPhoto(conv, {
        base64: asset.base64,
        mime: asset.type ?? 'image/jpeg',
        width: asset.width,
        height: asset.height,
      }).catch(e =>
        Alert.alert(
          "Photo didn't send",
          e instanceof Error ? e.message : String(e),
        ),
      );
    };
    Alert.alert(
      'Send a photo',
      'It may take a while if you are only connected over Bluetooth.',
      [
        { text: 'Camera', onPress: () => launchCamera(options).then(handle) },
        {
          text: 'Gallery',
          onPress: () => launchImageLibrary(options).then(handle),
        },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  const title = isGroup
    ? group?.name ?? 'Crew chat'
    : knownMember?.name ?? directPeer?.name ?? shortAddress(target);

  useFocusEffect(
    useCallback(() => {
      setActiveConversation(conv);
      return () => setActiveConversation(null);
    }, [conv]),
  );

  // Mark anything that arrives while we're looking as read.
  useEffect(() => {
    useMessages.getState().markRead(conv);
  }, [conv, messages.length]);

  const inverted = useMemo(() => messages.slice().reverse(), [messages]);

  const senderInfo = (address: string) => {
    const member = group?.members[address];
    return {
      name: member?.name ?? shortAddress(address),
      color: member?.color ?? theme.muted,
    };
  };

  const send = () => {
    const text = draft.trim();
    if (!text) {
      return;
    }
    setDraft('');
    sendChat(conv, text);
  };

  const memberCount = group ? Object.keys(group.members).length : 0;
  const near = useRuntime(s =>
    isGroup && group
      ? Object.keys(group.members).filter(a => s.neighbors[a]).length
      : s.neighbors[target]
      ? 1
      : 0,
  );
  const subtitle = isGroup
    ? `${memberCount + 1} of you · ${near} in range`
    : near
    ? 'In range · end-to-end encrypted'
    : 'Not in range · messages wait and retry';

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { backgroundColor: theme.background }]}
      behavior={keyboardBehavior}
    >
      <TopBar
        title={title}
        subtitle={subtitle}
        onBack={() => navigation.goBack()}
        right={
          messages.length > 0 ? (
            <IconButton
              icon="trash"
              accessibilityLabel="Clear chat"
              onPress={() =>
                Alert.alert(
                  'Clear this chat?',
                  'Removes the messages from this phone only.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Clear',
                      style: 'destructive',
                      onPress: () =>
                        useMessages.getState().removeConversation(conv),
                    },
                  ],
                )
              }
            />
          ) : undefined
        }
      />
      {inverted.length === 0 ? (
        // Outside the list: an inverted FlatList mirrors its empty component.
        <View style={[styles.flex, styles.emptyWrap]}>
          <Text style={[type.body(13), styles.empty, { color: theme.muted }]}>
            {isGroup
              ? 'Messages hop phone to phone, so they can take a while when the crowd thins out.'
              : 'Say hi. Messages are end-to-end encrypted.'}
          </Text>
        </View>
      ) : null}
      <FlatList
        style={inverted.length === 0 ? styles.hidden : undefined}
        data={inverted}
        inverted
        keyExtractor={m => m.id}
        contentContainerStyle={styles.list}
        renderItem={({ item, index }) => {
          // Inverted: the next-older message is at index + 1.
          const older = inverted[index + 1];
          const showSender =
            isGroup &&
            !item.mine &&
            (!older ||
              older.from !== item.from ||
              older.kind !== item.kind ||
              item.ts - older.ts > 5 * 60_000);
          return (
            <MessageRow
              message={item}
              theme={theme}
              showSender={showSender}
              sender={item.mine ? undefined : senderInfo(item.from)}
              onRetry={() => sendChat(conv, item.text, item.id)}
              onOpenPhoto={setViewing}
            />
          );
        }}
      />
      {isGroup && group && memberCount === 0 ? (
        <Text style={[type.meta(12), styles.notice, { color: theme.muted }]}>
          It's just you in this crew. Invite friends to chat.
        </Text>
      ) : null}
      {!meshRunning ? (
        <Text style={[type.meta(12), styles.notice, { color: theme.warning }]}>
          Mesh isn't running, so nothing will send until it starts.
        </Text>
      ) : null}
      <View
        style={[
          styles.composer,
          { paddingBottom: Math.max(insets.bottom, 10) + 4 },
        ]}
      >
        <IconButton
          icon="plus"
          accessibilityLabel="Send a photo"
          onPress={meshRunning ? pickPhoto : () => {}}
          size={48}
          style={!meshRunning && styles.dim}
        />
        <Field
          value={draft}
          onChangeText={setDraft}
          placeholder={isGroup ? 'Message the crew' : 'Message'}
          multiline
          maxLength={2000}
          style={styles.input}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send"
          disabled={!draft.trim()}
          onPress={send}
          style={({ pressed }) => [
            styles.send,
            draft.trim()
              ? [{ borderColor: theme.ink }, pressedStyle(pressed, theme.ink)]
              : { backgroundColor: theme.surfaceAlt, borderColor: theme.faint },
          ]}
        >
          <Icon
            name="send"
            size={20}
            color={draft.trim() ? palette.ink : theme.faint}
          />
        </Pressable>
      </View>
      <Modal
        visible={!!viewing}
        transparent
        animationType="fade"
        onRequestClose={() => setViewing(null)}
      >
        <Pressable style={styles.viewer} onPress={() => setViewing(null)}>
          {viewing ? (
            <Image
              source={{ uri: viewing }}
              style={styles.viewerImage}
              resizeMode="contain"
            />
          ) : null}
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function statusLabel(message: ChatMessage): string {
  const group = (message.recipients ?? 1) > 1;
  switch (message.status) {
    case 'sending':
      return 'Sending';
    case 'sent':
      return group ? `0 of ${message.recipients} so far` : 'Waiting for them';
    case 'delivered':
      return group
        ? `${message.delivered ?? 0} of ${message.recipients} got it`
        : 'Delivered';
    case 'failed':
      return 'Not delivered · tap to retry';
    case 'nobody':
      return 'No one else here yet';
    default:
      return '';
  }
}

function Meta({
  message,
  theme,
  failedLabel,
}: {
  message: ChatMessage;
  theme: Theme;
  failedLabel?: string;
}) {
  const failed = message.status === 'failed';
  const done =
    message.status === 'delivered' &&
    (message.delivered ?? 0) >= (message.recipients ?? 1);
  return (
    <View style={styles.metaRow}>
      <Text
        style={[
          type.meta(10.5),
          { color: failed ? theme.danger : theme.faint },
        ]}
      >
        {formatClock(message.ts)}
        {message.mine && message.status
          ? ` · ${failed && failedLabel ? failedLabel : statusLabel(message)}`
          : ''}
      </Text>
      {message.mine && done ? (
        <Icon name="check" size={13} color={theme.muted} strokeWidth={2.6} />
      ) : null}
    </View>
  );
}

function SenderLabel({
  sender,
  theme,
}: {
  sender: { name: string; color: string };
  theme: Theme;
}) {
  return (
    <View style={styles.sender}>
      <View
        style={[
          styles.senderDot,
          { backgroundColor: sender.color, borderColor: theme.ink },
        ]}
      />
      <Text style={[type.label(10, 0.08), { color: theme.text }]}>
        {sender.name}
      </Text>
    </View>
  );
}

function MessageRow({
  message,
  theme,
  showSender,
  sender,
  onRetry,
  onOpenPhoto,
}: {
  message: ChatMessage;
  theme: Theme;
  showSender: boolean;
  sender?: { name: string; color: string };
  onRetry: () => void;
  onOpenPhoto: (uri: string) => void;
}) {
  if (message.kind === 'photo') {
    const uri = message.mediaId ? getMedia(message.mediaId) : undefined;
    const ratio =
      message.width && message.height ? message.width / message.height : 4 / 3;
    return (
      <View
        style={[styles.messageWrap, message.mine ? styles.mine : styles.theirs]}
      >
        {showSender && sender ? (
          <SenderLabel sender={sender} theme={theme} />
        ) : null}
        {uri ? (
          <Pressable
            accessibilityRole="imagebutton"
            accessibilityLabel="Open photo"
            onPress={() => onOpenPhoto(uri)}
          >
            <Image
              source={{ uri }}
              style={[
                styles.photo,
                message.mine ? styles.cornerMine : styles.cornerTheirs,
                {
                  borderColor: theme.ink,
                  aspectRatio: Math.min(2, Math.max(0.5, ratio)),
                },
              ]}
            />
          </Pressable>
        ) : (
          <View
            style={[
              styles.photo,
              styles.photoGone,
              message.mine ? styles.cornerMine : styles.cornerTheirs,
              { backgroundColor: theme.surface, borderColor: theme.ink },
            ]}
          >
            <Text style={[type.meta(12), { color: theme.faint }]}>
              Photo no longer on this phone
            </Text>
          </View>
        )}
        <Meta message={message} theme={theme} failedLabel="Not sent" />
      </View>
    );
  }
  if (message.kind !== 'chat') {
    // An SOS or beacon being switched off is news, not an alarm.
    const ended = message.id.endsWith(':off');
    const tone: { bg: string; fg: string; icon?: IconName } = ended
      ? {
          bg: theme.surfaceAlt,
          fg: theme.muted,
          icon: message.kind === 'beacon' ? 'beacon' : undefined,
        }
      : message.kind === 'sos'
      ? { bg: palette.red, fg: '#FFFFFF' }
      : message.kind === 'beacon'
      ? { bg: palette.pink, fg: palette.ink, icon: 'beacon' }
      : message.kind === 'ping'
      ? { bg: theme.surface, fg: theme.text, icon: 'bell' }
      : { bg: theme.surfaceAlt, fg: theme.muted };
    return (
      <View
        style={[
          styles.system,
          { backgroundColor: tone.bg, borderColor: theme.ink },
        ]}
      >
        {tone.icon ? <Icon name={tone.icon} size={14} color={tone.fg} /> : null}
        <Text style={[type.label(10.5, 0.04), { color: tone.fg }]}>
          {message.text}
        </Text>
        <Text style={[type.meta(10), styles.soft, { color: tone.fg }]}>
          · {formatClock(message.ts)}
        </Text>
      </View>
    );
  }

  const mine = message.mine;
  return (
    <View style={[styles.messageWrap, mine ? styles.mine : styles.theirs]}>
      {showSender && sender ? (
        <SenderLabel sender={sender} theme={theme} />
      ) : null}
      <Pressable
        accessibilityRole={message.status === 'failed' ? 'button' : undefined}
        accessibilityLabel={
          message.status === 'failed' ? 'Retry sending' : undefined
        }
        disabled={message.status !== 'failed'}
        onPress={onRetry}
        style={[
          styles.bubble,
          { borderColor: theme.ink },
          mine
            ? [
                styles.cornerMine,
                { backgroundColor: palette.lime },
                hardShadow(theme.ink),
              ]
            : [styles.cornerTheirs, { backgroundColor: theme.surface }],
        ]}
      >
        <Text
          style={[type.body(15), { color: mine ? palette.ink : theme.text }]}
        >
          {message.text}
        </Text>
      </Pressable>
      <Meta message={message} theme={theme} />
    </View>
  );
}

const styles = StyleSheet.create({
  emptyWrap: { justifyContent: 'flex-end', paddingBottom: 12 },
  hidden: { flexGrow: 0, height: 0 },
  flex: { flex: 1 },
  list: { paddingHorizontal: 18, paddingVertical: 12 },
  empty: {
    textAlign: 'center',
    marginHorizontal: 24,
  },
  notice: { textAlign: 'center', paddingVertical: 6, paddingHorizontal: 18 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 9,
    paddingHorizontal: 18,
    paddingTop: 8,
  },
  input: {
    flex: 1,
    maxHeight: 120,
    paddingTop: 12,
    paddingBottom: 12,
  },
  send: {
    width: 52,
    height: 48,
    borderRadius: 12,
    borderWidth: BORDER,
    backgroundColor: palette.lime,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dim: { opacity: 0.4 },
  photo: { width: 230, borderWidth: BORDER },
  photoGone: { height: 120, alignItems: 'center', justifyContent: 'center' },
  viewer: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
  },
  viewerImage: { width: '100%', height: '100%' },
  messageWrap: { marginVertical: 5, maxWidth: '80%' },
  mine: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  theirs: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  sender: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 5,
    marginLeft: 2,
  },
  senderDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5 },
  bubble: {
    borderWidth: BORDER,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  cornerMine: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 4,
  },
  cornerTheirs: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderBottomRightRadius: 14,
    borderBottomLeftRadius: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 5,
    marginHorizontal: 3,
  },
  system: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginVertical: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: BORDER,
    maxWidth: '92%',
  },
  soft: { opacity: 0.7 },
});
