import { AppState, Linking, Platform, Vibration } from 'react-native';
import { FlareNative } from './native';
import { isDemoGroup } from '../lib/demo';
import {
  ContentType,
  MessagePriority,
  OfflineProtocol,
  type GroupInfoEvent,
  type GroupMemberAddedEvent,
  type GroupMemberRemovedEvent,
  type GroupMessageReceivedEvent,
  type MessageReceivedEvent,
  type ProtocolConfig,
  type ProtocolEvent,
} from '@offline-protocol/mesh-sdk';
import {
  bearingDeg,
  compassPoint,
  distanceMeters,
  formatDistance,
} from '../lib/geo';
import { putMedia } from '../lib/media';
import { BleWatchdog, isStallDiagnostic } from '../lib/bleWatchdog';
import { isFresh, RssiSmoother } from '../lib/proximity';
import { shortAddress, makeId } from '../lib/time';
import {
  decodeDirect,
  decodeGroup,
  decodePhotoCaption,
  encodeDirect,
  encodeGroup,
  encodePhotoCaption,
  type LocationFix,
} from '../protocol/envelope';
import { buildGroupLink, buildPersonLink, parseLink } from '../protocol/links';
import {
  BEACON_TTL_MS,
  takenColors,
  useGroups,
  type Group,
} from '../state/groups';
import {
  directConv,
  groupConv,
  useMessages,
  type ConversationId,
} from '../state/messages';
import { useProfile } from '../state/profile';
import { useRuntime } from '../state/runtime';
import { MEMBER_COLORS } from '../theme';
import { startBatteryReporting, stopBatteryReporting } from './battery';
import {
  isEventMapDoc,
  loadAllEventMaps,
  loadEventMap,
  onAttachmentReceived,
  onAttachmentRequested,
  onAttachmentUnavailable,
  retryMissingEventMaps,
} from './eventmap';
import { loadAllMeets, loadMeet, MEET_DOC } from './meet';
import { clearNotification, notifySystem } from './notify';
import { requestAndroidPermissions } from './permissions';

function buildConfig(): ProtocolConfig {
  return {
    appId: 'flare',
    profile: 'main',
    transports: {
      ble: {
        enabled: true,
        advertiseNodeHash: useProfile.getState().advertiseNodeHash,
      },
      // Android: Wi-Fi Direct groups formed without a system dialog. iOS: the
      // local network and AWDL. Faster than Bluetooth when it's available.
      // Fast links: a Wi-Fi network between two phones for photos. Both sides
      // must agree. Android shows no prompt, so it accepts any; iOS shows a
      // join prompt each time, so it only takes links it asked for.
      wifiDirect: {
        enabled: true,
        autoAccept: true,
        fastLink: Platform.OS === 'android' ? 'any' : 'requestedOnly',
      },
    },
    // Defaults keep an undelivered message for 7 days with 10 retries. Every
    // location update is a message per crew-mate, so one friend out of range
    // piled up thousands, and their retries filled the Bluetooth link until
    // chat to people right next to us waited minutes. A night out needs
    // hours, not days: chat still reaches someone who wanders off and comes
    // back, and stale locations die quickly.
    // An entry's lifetime restarts with every resend and is capped at 4x
    // from the first send, so 30 min here keeps a message for up to 2 h.
    reliability: {
      retry: {
        maxRetries: 5,
        maxDelayMs: 5 * 60_000,
        outboxMaxLifetimeMs: 30 * 60_000,
        pendingMessageMaxLifetimeMs: 30 * 60_000,
      },
    },
  };
}

const smoothers = new Map<string, RssiSmoother>();
const lastProximityPush = new Map<string, number>();

let protocol: OfflineProtocol | null = null;
let starting: Promise<void> | null = null;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let watchdog: BleWatchdog | null = null;
let watchdogTimer: ReturnType<typeof setInterval> | null = null;
let activeConversation: ConversationId | null = null;

const announceTimers = new Map<string, ReturnType<typeof setTimeout>>();

const me = () => useProfile.getState().address;
const runtime = () => useRuntime.getState();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Lets the chat screen suppress unread counts for what's on screen. */
export function setActiveConversation(conv: ConversationId | null) {
  activeConversation = conv;
  if (conv) {
    useMessages.getState().markRead(conv);
    clearNotification(chatKey(conv));
  }
}

/** Battery level (0-100) for the SDK's relay and transport decisions. */
function reportBattery(level: number, charging: boolean) {
  if (protocol && isMeshRunning()) {
    protocol
      .setBatteryState(Math.round(Math.min(100, Math.max(0, level))), charging)
      .then(() =>
        runtime().set({ battery: { level, charging, at: Date.now() } }),
      )
      .catch(() => {});
  }
}

export function isMeshRunning(): boolean {
  return protocol !== null && runtime().meshStatus === 'running';
}

function requireProtocol(): OfflineProtocol {
  if (!protocol || runtime().meshStatus !== 'running') {
    throw new Error('Mesh is not running yet.');
  }
  return protocol;
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

let askedBluetoothOnce = false;
let askBluetooth = false;

/** System dialog, then wait for the radio to actually come up. */
async function askToEnableBluetooth(p: OfflineProtocol): Promise<boolean> {
  const allowed = await FlareNative?.requestEnableBluetooth?.().catch(
    () => false,
  );
  if (!allowed) {
    return false;
  }
  for (let i = 0; i < 20; i++) {
    if (await p.isBluetoothEnabled().catch(() => false)) {
      return true;
    }
    await new Promise<void>(r => setTimeout(r, 250));
  }
  return false;
}

/**
 * Follow the Bluetooth switch while Flare runs (Android): stop the mesh and
 * say "BT off" when it's turned off, start again when it's back, e.g. from
 * quick settings.
 */
let bluetoothTimer: ReturnType<typeof setInterval> | null = null;
function watchBluetooth() {
  if (
    Platform.OS !== 'android' ||
    bluetoothTimer ||
    !FlareNative?.isBluetoothOn
  ) {
    return;
  }
  const isOn = FlareNative.isBluetoothOn;
  bluetoothTimer = setInterval(async () => {
    const btOn = await isOn().catch(() => null);
    const status = runtime().meshStatus;
    if (btOn === false && status === 'running') {
      await stopMesh();
      runtime().set({ meshStatus: 'bluetooth_off' });
    } else if (btOn === true && status === 'bluetooth_off' && !starting) {
      startMesh().catch(() => {});
    }
  }, 4000);
}

/** "Bluetooth is off" tapped: ask to turn it on, then start the mesh. */
export function turnOnBluetooth(): Promise<void> {
  if (Platform.OS !== 'android') {
    return Linking.openSettings();
  }
  askBluetooth = true;
  return startMesh();
}

export function startMesh(): Promise<void> {
  if (starting) {
    return starting;
  }
  if (isMeshRunning()) {
    return Promise.resolve();
  }
  watchBluetooth();
  starting = (async () => {
    runtime().set({ meshStatus: 'starting', meshError: undefined });

    const permissions = await requestAndroidPermissions();
    if (!permissions.bluetooth) {
      runtime().set({ meshStatus: 'permission_denied' });
      return;
    }

    if (!protocol) {
      protocol = new OfflineProtocol(buildConfig());
      attachListeners(protocol);
      if (__DEV__) {
        traceTraffic(protocol);
      }
    }

    // iOS reports Bluetooth state asynchronously and can't enable it for us,
    // so only gate on it on Android. The system dialog shows once per launch
    // on its own (or "Deny" would bring it straight back); after that only
    // when the user taps "Bluetooth is off".
    if (Platform.OS === 'android') {
      const p = protocol;
      const enabled = await p.isBluetoothEnabled().catch(() => true);
      const ask = !enabled && (askBluetooth || !askedBluetoothOnce);
      askBluetooth = false;
      if (ask) {
        askedBluetoothOnce = true;
      }
      if (!enabled && (!ask || !(await askToEnableBluetooth(p)))) {
        runtime().set({ meshStatus: 'bluetooth_off' });
        return;
      }
    }

    await protocol.start();
    const address = await protocol.localAddress();
    if (address) {
      useProfile.getState().setAddress(address);
    }
    runtime().set({ meshStatus: 'running' });
    startBatteryReporting(reportBattery);

    await syncGroupsFromMesh();
    await loadAllMeets();
    await loadAllEventMaps();
    for (const groupId of Object.keys(useGroups.getState().groups)) {
      scheduleAnnounce(groupId);
    }
    if (!syncTimer) {
      syncTimer = setInterval(() => {
        syncGroupsFromMesh().catch(() => {});
      }, 30_000);
    }
    watchdog = new BleWatchdog(Date.now());
    watchdogTimer ??= setInterval(() => {
      checkBleLinks().catch(() => {});
    }, 15_000);
  })()
    .catch(error => {
      runtime().set({ meshStatus: 'error', meshError: errorMessage(error) });
    })
    .finally(() => {
      starting = null;
    });
  return starting;
}

/** Stop the mesh and every timer it owns. */
export async function stopMesh(): Promise<void> {
  if (starting) {
    await starting;
  }
  if (syncTimer) {
    clearInterval(syncTimer);
    syncTimer = null;
  }
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
  watchdog = null;
  for (const timer of announceTimers.values()) {
    clearTimeout(timer);
  }
  announceTimers.clear();
  stopBatteryReporting();
  const old = protocol;
  protocol = null;
  runtime().set({ meshStatus: 'idle', neighbors: {}, proximity: {} });
  if (old) {
    await old.stop().catch(() => {});
    await old.destroy().catch(() => {});
  }
}

/** Tear down and start again, e.g. after a config setting changed. */
export async function restartMesh(): Promise<void> {
  await stopMesh();
  await startMesh();
}

// ---------------------------------------------------------------------------
// Event handling
// ---------------------------------------------------------------------------

type EventOf<K extends ProtocolEvent['type']> = Extract<
  ProtocolEvent,
  { type: K }
>;

function on<K extends ProtocolEvent['type']>(
  p: OfflineProtocol,
  type: K,
  handler: (event: EventOf<K>) => void | Promise<void>,
) {
  p.on<EventOf<K>>(type, event => {
    Promise.resolve(handler(event)).catch(error => {
      console.warn(`[flare] ${type} handler failed`, error);
    });
  });
}

/**
 * Restart Bluetooth when a nearby peer's link is wedged: it's still heard
 * advertising, but nothing has come from it for over a minute and our sends
 * to it keep stalling. See lib/bleWatchdog.
 */
async function checkBleLinks() {
  if (!protocol || !watchdog || !isMeshRunning()) {
    return;
  }
  const now = Date.now();
  const ble = Object.values(runtime().neighbors)
    .filter(n => /ble/i.test(n.transport))
    .map(n => n.id);
  const wedged = watchdog.check(ble, now);
  if (wedged.length === 0) {
    return;
  }
  watchdog.kicked(now);
  console.warn('[flare] Bluetooth link stuck, restarting BLE', wedged);
  const p = protocol;
  await p.disableTransport('ble').catch(() => {});
  await new Promise<void>(resolve => setTimeout(() => resolve(), 1500));
  if (protocol === p && isMeshRunning()) {
    await p
      .enableTransport('ble')
      .catch(error => console.warn('[flare] BLE restart failed', error));
  }
}

/** DEV: log every app-level send and receive with its kind and size. */
function traceTraffic(p: OfflineProtocol) {
  const kindOf = (content: string) => {
    try {
      return JSON.parse(content).k ?? '?';
    } catch {
      return 'text';
    }
  };
  const group = p.meshSendGroupMessage.bind(p);
  p.meshSendGroupMessage = (async (
    id: string,
    content: string,
    ...rest: unknown[]
  ) => {
    console.log('[trace] out group', kindOf(content), content.length);
    return (group as any)(id, content, ...rest);
  }) as typeof p.meshSendGroupMessage;
  const direct = p.sendMessage.bind(p);
  p.sendMessage = (async (params: { content: string }) => {
    console.log(
      '[trace] out direct',
      kindOf(params.content),
      params.content.length,
    );
    return (direct as any)(params);
  }) as typeof p.sendMessage;
  p.on('group_message_received', (e: any) =>
    console.log('[trace] in group', kindOf(e.content), e.content?.length),
  );
  p.on('message_received', (e: any) =>
    console.log('[trace] in direct', kindOf(e.content), e.content?.length),
  );
  for (const t of [
    'data_changed',
    'data_attachment_requested',
    'data_attachment_received',
    'data_attachment_unavailable',
    'media_sent',
    'file_received',
    'message_retrying',
    'message_deferred',
    'message_relayed',
    'message_failed',
    'message_undeliverable',
    'ack_evicted',
    'fragment_assembly_evicted',
    'group_message_partial_failure',
    'group_message_delivery_report',
    'group_epoch_fork_detected',
    'welcome_send_attempted',
    'welcome_send_failed',
    'convergence_diag',
    'group_relay_sync_changed',
    'presence_updated',
    'network_metrics',
  ] as const) {
    p.on(t as any, (e: any) =>
      console.log('[trace] event', t, JSON.stringify(e).slice(0, 240)),
    );
  }
}

function attachListeners(p: OfflineProtocol) {
  // Feed the stuck-link watchdog (needs the SDK's own diagnostics).
  on(p, 'diagnostic', event => {
    const now = Date.now();
    if (isStallDiagnostic(event.message)) {
      const pending = event.context?.pending;
      watchdog?.stalled(now, typeof pending === 'number' ? pending : undefined);
    } else if (event.message === 'Fragment received from BLE') {
      const sender = event.context?.senderId;
      if (typeof sender === 'string') {
        watchdog?.heard(sender, now);
      }
    }
  });
  if (__DEV__) {
    // SDK transport logs (LAN dials, streams, Wi-Fi Direct). Debug level is
    // per-BLE-advert noise, so it's left out.
    on(p, 'diagnostic', event => {
      if (event.level !== 'debug') {
        console.log(
          '[flare] sdk',
          event.level,
          event.message,
          event.context ?? '',
        );
      }
    });
  }
  on(p, 'identity_ready', event => {
    useProfile.getState().setAddress(event.address);
  });
  on(p, 'neighbor_discovered', event => {
    if (!runtime().neighbors[event.peer_id]) {
      retryMissingEventMaps();
    }
    runtime().upsertNeighbor({
      id: event.peer_id,
      transport: event.transport,
      // Typed optional, but native sends null when there is no reading.
      rssi: typeof event.rssi === 'number' ? event.rssi : undefined,
      seenAt: Date.now(),
    });
  });
  on(p, 'neighbor_lost', event => {
    runtime().removeNeighbor(event.peer_id);
    smoothers.delete(event.peer_id);
  });
  // Live Bluetooth signal to linked peers; only emitted while we listen.
  on(p, 'peer_rssi', event => {
    const now = Date.now();
    let smoother = smoothers.get(event.peer_id);
    if (!smoother) {
      smoother = new RssiSmoother();
      smoothers.set(event.peer_id, smoother);
    }
    const reading = smoother.push(event.rssi, now);
    // Up to 4 readings a second per peer; the UI needs ~2.
    if (now - (lastProximityPush.get(event.peer_id) ?? 0) >= 450) {
      lastProximityPush.set(event.peer_id, now);
      runtime().setProximity(event.peer_id, reading);
    }
  });
  on(p, 'data_changed', event => {
    if (event.doc_id === MEET_DOC) {
      return loadMeet(event.space_id);
    }
    if (isEventMapDoc(event.doc_id)) {
      return loadEventMap(event.space_id);
    }
  });
  on(p, 'data_attachment_requested', event =>
    onAttachmentRequested(event.space_id, event.peer_id, event.hash),
  );
  on(p, 'data_attachment_received', event =>
    onAttachmentReceived(event.space_id, event.hash, event.data),
  );
  on(p, 'data_attachment_unavailable', event =>
    onAttachmentUnavailable(event.space_id, event.hash),
  );
  on(p, 'data_doc_removed', event => {
    if (
      event.doc_id === MEET_DOC &&
      useGroups.getState().groups[event.space_id]
    ) {
      useGroups.getState().upsertGroup({ id: event.space_id, meet: null });
    }
  });
  on(p, 'transport_switched', event => runtime().set({ transport: event.to }));
  on(p, 'mesh_stopped_by_user', () => runtime().set({ meshStatus: 'idle' }));

  on(p, 'message_received', handleDirectMessage);
  on(p, 'group_message_received', handleGroupMessage);

  on(p, 'group_created', event => refreshGroup(event.group_id, event.name));
  on(p, 'group_member_added', (event: GroupMemberAddedEvent) =>
    refreshGroup(event.group_id, event.group_name),
  );
  on(p, 'group_member_removed', handleMemberRemoved);
  on(p, 'group_info', (event: GroupInfoEvent) => {
    const groups = useGroups.getState();
    if (!groups.groups[event.group_id]) {
      return;
    }
    groups.upsertGroup({ id: event.group_id, name: event.name });
    groups.syncMembers(
      event.group_id,
      event.members.map(m => m.user_id),
      me(),
    );
  });
  // A new admin (the old one left): our role may have changed.
  on(p, 'group_role_changed', event =>
    refreshGroup(event.group_id).catch(() => {}),
  );
  on(p, 'group_renamed', event =>
    useGroups
      .getState()
      .upsertGroup({ id: event.group_id, name: event.new_name }),
  );

  on(p, 'message_delivered', event =>
    useMessages.getState().onMeshDelivered(event.message_id),
  );
  on(p, 'message_failed', event =>
    useMessages.getState().onMeshFailed(event.message_id),
  );
  on(p, 'message_undeliverable', event =>
    useMessages.getState().onMeshFailed(event.message_id),
  );
  // Photos: media_sent means every chunk was acked by the recipient.
  on(p, 'media_sent', event =>
    useMessages.getState().onMeshDelivered(event.file_id),
  );
  on(p, 'media_send_failed', event =>
    useMessages.getState().onMeshFailed(event.file_id),
  );
  on(p, 'file_received', event => {
    const sender = event.sender;
    if (
      !sender ||
      sender === me() ||
      !event.content_type?.startsWith('image')
    ) {
      return;
    }
    const caption = decodePhotoCaption(event.caption);
    const groups = useGroups.getState().groups;
    // A group photo only lands in the group if the sender is actually in it.
    const groupId =
      caption?.g && groups[caption.g]?.members[sender] ? caption.g : undefined;
    const conv = groupId ? groupConv(groupId) : directConv(sender);
    const id = `${sender}:${caption?.id ?? event.file_id}`;
    const mime = event.media_metadata?.mime_type ?? 'image/jpeg';
    putMedia(id, event.file_data, mime);
    useMessages.getState().add(
      conv,
      {
        id,
        from: sender,
        text: 'Photo',
        ts: clampTs(caption?.ts ?? event.timestamp ?? Date.now()),
        mine: false,
        kind: 'photo',
        mediaId: id,
        width: event.media_metadata?.width,
        height: event.media_metadata?.height,
      },
      !viewing(conv),
    );
    if (!viewing(conv)) {
      alert(
        `${nameFor(sender, groupId)} sent a photo`,
        '',
        'info',
        groupId ? { groupId } : { address: sender },
        chatKey(conv),
      );
    }
  });
}

function alert(
  title: string,
  body: string,
  tone: 'info' | 'danger',
  target?: { groupId?: string; address?: string },
  key?: string,
) {
  // Pings and Beacon always reach the phone's notifications (sound, shade),
  // even with Flare open. Messages and SOS show in the app while Flare is on
  // screen (SOS also on Home itself) and as a notification when it isn't.
  const urgent = !!key && /^(ping|beacon):/.test(key);
  const inApp = () => {
    runtime().pushAlert({ id: makeId(), title, body, tone, target, key });
    Vibration.vibrate(tone === 'danger' ? [0, 500, 200, 500, 200, 500] : 250);
  };
  if (!urgent && AppState.currentState === 'active') {
    inApp();
    return;
  }
  if (!urgent) {
    // Waiting on screen for when they come back. The notification buzzes, so
    // no Vibration here (it would double it).
    runtime().pushAlert({ id: makeId(), title, body, tone, target, key });
    notifySystem(title, body, tone, target, key).catch(() => {});
    return;
  }
  // Ping/Beacon use only the system notification so they don't show twice.
  notifySystem(title, body, tone, target, key)
    .then(shown => {
      if (!shown) {
        inApp(); // e.g. notifications turned off: fall back to the banner
      }
    })
    .catch(inApp);
}

/** Is the user looking at this chat right now? Then it needs no alert. */
function viewing(conv: ConversationId): boolean {
  return activeConversation === conv && AppState.currentState === 'active';
}

/** One notification per chat; the newest message replaces the last. */
const chatKey = (conv: ConversationId) => `msg:${conv}`;

/** Never trust a remote timestamp from the future. */
const clampTs = (ts: number) => Math.min(ts, Date.now());

function nameFor(address: string, groupId?: string): string {
  const groups = useGroups.getState().groups;
  if (groupId) {
    const name = groups[groupId]?.members[address]?.name;
    if (name) {
      return name;
    }
  }
  for (const group of Object.values(groups)) {
    const name = group.members[address]?.name;
    if (name) {
      return name;
    }
  }
  return (
    useMessages.getState().directPeers[address]?.name ?? shortAddress(address)
  );
}

async function handleGroupMessage(event: GroupMessageReceivedEvent) {
  const sender = event.sender;
  if (!sender || sender === me()) {
    return;
  }
  watchdog?.heard(sender, Date.now());
  const payload = decodeGroup(event.content);
  if (!payload) {
    return;
  }
  const groupId = event.group_id;
  if (!useGroups.getState().groups[groupId]) {
    await refreshGroup(groupId);
    if (!useGroups.getState().groups[groupId]) {
      return;
    }
  }
  const groups = useGroups.getState();
  const now = Date.now();
  const firstContact = !groups.groups[groupId]?.members[sender]?.lastHeardAt;
  groups.updateMember(groupId, sender, { lastHeardAt: now });
  if (firstContact) {
    // They may have joined after our last announce (or missed it while the
    // group welcome was in flight), so tell them who we are.
    scheduleAnnounce(groupId);
  }
  const conv = groupConv(groupId);
  const messages = useMessages.getState();

  switch (payload.k) {
    case 'chat':
      messages.add(
        conv,
        {
          id: `${sender}:${payload.id}`,
          from: sender,
          text: payload.text,
          ts: clampTs(payload.ts),
          mine: false,
          kind: 'chat',
        },
        !viewing(conv),
      );
      if (!viewing(conv)) {
        const crew = groups.groups[groupId]?.name;
        alert(
          crew
            ? `${nameFor(sender, groupId)} · ${crew}`
            : nameFor(sender, groupId),
          payload.text.slice(0, 200),
          'info',
          { groupId },
          chatKey(conv),
        );
      }
      break;

    case 'loc':
      applyLocation(groupId, sender, payload);
      break;

    case 'loc_off': {
      const ts = clampTs(payload.ts);
      const member = groups.groups[groupId]?.members[sender];
      if (!member?.loc || ts >= member.loc.ts) {
        groups.updateMember(groupId, sender, {
          loc: undefined,
          locPausedAt: ts,
        });
      }
      break;
    }

    case 'profile':
      groups.updateMember(groupId, sender, {
        name: payload.name,
        color: payload.color,
      });
      resolveColorClash(groupId, sender, payload.color);
      break;

    case 'ping': {
      if (payload.to && payload.to !== me()) {
        break;
      }
      const name = nameFor(sender, groupId);
      messages.add(
        conv,
        {
          id: `${sender}:${payload.id}`,
          from: sender,
          text: `${name} pinged you`,
          ts: clampTs(payload.ts),
          mine: false,
          kind: 'ping',
        },
        activeConversation !== conv,
      );
      alert(
        `${name} pinged you`,
        groups.groups[groupId]?.name ?? '',
        'info',
        { groupId },
        // Repeat pings from one friend replace each other.
        `ping:${sender}`,
      );
      break;
    }

    case 'sos': {
      const name = nameFor(sender, groupId);
      groups.updateMember(groupId, sender, {
        sos: {
          id: payload.id,
          active: payload.active,
          ts: clampTs(payload.ts),
          loc: payload.loc,
        },
        ...(payload.loc
          ? { loc: { ...payload.loc, ts: clampTs(payload.loc.ts) } }
          : {}),
      });
      messages.add(
        conv,
        {
          id: `${sender}:${payload.id}:${payload.active ? 'on' : 'off'}`,
          from: sender,
          text: payload.active ? `${name} sent an SOS` : `${name} is OK now`,
          ts: clampTs(payload.ts),
          mine: false,
          kind: 'sos',
        },
        activeConversation !== conv,
      );
      // Same key, so "OK now" replaces the SOS banner and notification.
      const key = `sos:${groupId}:${sender}`;
      if (payload.active) {
        alert(
          `SOS from ${name}`,
          'Tap to see where they are',
          'danger',
          { groupId },
          key,
        );
      } else {
        alert(
          `${name} is OK now`,
          'They cancelled their SOS',
          'info',
          { groupId },
          key,
        );
      }
      break;
    }

    case 'beacon': {
      const name = nameFor(sender, groupId);
      const group = groups.groups[groupId];
      const current = group?.beacon;
      const endedAt = group?.beaconEnds?.[sender] ?? 0;
      const ts = clampTs(payload.ts);
      const key = `beacon:${groupId}`;
      if (payload.active && payload.loc) {
        // Already ended (the "ended" overtook it), or older than what we show.
        if (ts <= endedAt || (current && current.ts > ts)) {
          break;
        }
        const spot = payload.loc;
        groups.upsertGroup({
          id: groupId,
          beacon: {
            id: payload.id,
            by: sender,
            lat: spot.lat,
            lon: spot.lon,
            acc: spot.acc,
            ts,
          },
        });
        messages.add(
          conv,
          {
            id: `${sender}:${payload.id}:on`,
            from: sender,
            text: `${name} is calling the crew`,
            ts,
            mine: false,
            kind: 'beacon',
          },
          activeConversation !== conv,
        );
        if (Date.now() - ts >= BEACON_TTL_MS) {
          break; // Arrived after it expired: keep the record, skip the alarm.
        }
        const here = runtime().position;
        const where = here
          ? `${formatDistance(distanceMeters(here, spot))} ${compassPoint(
              bearingDeg(here, spot),
            )}`
          : 'Tap to see where';
        alert(
          `${name} is calling the crew`,
          `Head to them · ${where}`,
          'info',
          { groupId },
          key,
        );
      } else if (!payload.active) {
        groups.upsertGroup({
          id: groupId,
          beaconEnds: {
            ...group?.beaconEnds,
            [sender]: Math.max(endedAt, ts),
          },
        });
        // Ending covers every beacon they lit up to now.
        if (current?.by === sender && current.ts <= ts) {
          groups.upsertGroup({ id: groupId, beacon: null });
          messages.add(
            conv,
            {
              id: `${sender}:${payload.id}:off`,
              from: sender,
              text: `${name} ended the beacon`,
              ts,
              mine: false,
              kind: 'beacon',
            },
            activeConversation !== conv,
          );
          runtime()
            .alerts.filter(a => a.key === key)
            .forEach(a => runtime().dismissAlert(a.id));
        }
      }
      break;
    }
  }
}

/** A crew-mate's location, from the group fan-out or sent to us directly. */
function applyLocation(
  groupId: string,
  sender: string,
  payload: LocationFix & { hear?: Record<string, number> },
) {
  const groups = useGroups.getState();
  const now = Date.now();
  const member = groups.groups[groupId]?.members[sender];
  if (!member) {
    return;
  }
  const ts = clampTs(payload.ts);
  // A fix taken before they paused arrived late: ignore it.
  if (member.locPausedAt && ts <= member.locPausedAt) {
    return;
  }
  // They hear us over Bluetooth: use it if our own scan can't tell which
  // signal is theirs (see Proximity.reported).
  const heard = payload.hear?.[me() ?? ''];
  if (heard !== undefined) {
    const own = runtime().proximity[sender];
    if (!own || own.reported || !isFresh(own, now)) {
      runtime().setProximity(sender, {
        rssi: heard,
        at: now,
        trend: 'steady',
        reported: true,
      });
    }
  }
  if (!member.loc || ts > member.loc.ts) {
    groups.updateMember(groupId, sender, {
      loc: {
        lat: payload.lat,
        lon: payload.lon,
        acc: payload.acc,
        ts,
        ...(payload.near ? { near: payload.near } : null),
      },
      locPausedAt: undefined,
    });
  }
}

async function handleDirectMessage(event: MessageReceivedEvent) {
  const sender = event.sender;
  if (!sender || sender === me()) {
    return;
  }
  watchdog?.heard(sender, Date.now());
  const payload = decodeDirect(event.content);
  if (!payload) {
    return;
  }
  const messages = useMessages.getState();
  const groups = useGroups.getState();

  switch (payload.k) {
    case 'loc':
      groups.updateMember(payload.g, sender, { lastHeardAt: Date.now() });
      applyLocation(payload.g, sender, payload);
      break;

    case 'chat': {
      const conv = directConv(sender);
      messages.add(
        conv,
        {
          id: `${sender}:${payload.id || event.message_id}`,
          from: sender,
          text: payload.text,
          ts: clampTs(payload.ts),
          mine: false,
          kind: 'chat',
        },
        !viewing(conv),
      );
      if (!viewing(conv)) {
        alert(
          nameFor(sender),
          payload.text.slice(0, 200),
          'info',
          { address: sender },
          chatKey(conv),
        );
      }
      break;
    }

    case 'ping':
      alert(
        `${nameFor(sender)} pinged you`,
        '',
        'info',
        { address: sender },
        `ping:${sender}`,
      );
      break;

    case 'join_req': {
      const group = groups.groups[payload.g];
      if (!group || !group.isAdmin || group.members[sender]) {
        return;
      }
      messages.setDirectPeer(sender, {
        name: payload.name,
        color: payload.color,
      });
      groups.addJoinRequest(payload.g, {
        address: sender,
        name: payload.name,
        color: payload.color,
        requestedAt: Date.now(),
      });
      alert(`${payload.name} wants to join`, group.name, 'info', {
        groupId: payload.g,
      });
      break;
    }

    case 'join_res': {
      const pending = groups.pendingJoins[payload.g];
      if (!pending || pending.adminAddress !== sender) {
        return;
      }
      if (!payload.ok) {
        groups.setPendingJoinStatus(payload.g, 'rejected');
        alert('Join request declined', pending.groupName, 'info');
      }
      break;
    }
  }
}

function handleMemberRemoved(event: GroupMemberRemovedEvent) {
  const groups = useGroups.getState();
  const group = groups.groups[event.group_id];
  if (!group) {
    return;
  }
  if (event.user_id === me()) {
    groups.removeGroup(event.group_id);
    alert(
      `You're no longer in ${group.name}`,
      'The admin removed you or ended the crew',
      'info',
    );
    return;
  }
  refreshGroup(event.group_id).catch(() => {});
}

/**
 * Pull the SDK's view of a group into our store. Creates it locally when we
 * have just been added (the admin approved our join request).
 */
async function refreshGroup(groupId: string, nameHint?: string) {
  if (!protocol) {
    return;
  }
  const info = await protocol.meshGetGroupInfo(groupId);
  if (!info) {
    return;
  }
  const self = me();
  const groups = useGroups.getState();
  const existing = groups.groups[groupId];
  const pending = groups.pendingJoins[groupId];
  const previousMembers = existing ? Object.keys(existing.members) : [];

  groups.upsertGroup({
    id: groupId,
    name:
      info.groupName ||
      existing?.name ||
      pending?.groupName ||
      nameHint ||
      'Group',
    ...(existing
      ? {}
      : {
          isAdmin: false,
          adminAddress: pending?.adminAddress,
          myColor: useProfile.getState().color,
          createdAt: Date.now(),
        }),
  });
  groups.syncMembers(groupId, info.memberIds, self);

  if (self) {
    const role = await protocol
      .meshGetMemberRole(groupId, self)
      .catch(() => null);
    if (role) {
      groups.upsertGroup({
        id: groupId,
        isAdmin: role.toLowerCase() === 'admin',
      });
    }
  }

  if (!existing) {
    if (pending) {
      groups.removePendingJoin(groupId);
    }
    alert(
      `You're in ${info.groupName || pending?.groupName || 'the group'}`,
      '',
      'info',
      {
        groupId,
      },
    );
    scheduleAnnounce(groupId);
    return;
  }
  const added = info.memberIds.some(
    id => id !== self && !previousMembers.includes(id),
  );
  if (added) {
    // New people need our name, color and position.
    scheduleAnnounce(groupId);
  }
}

async function syncGroupsFromMesh() {
  if (!protocol) {
    return;
  }
  const ids = await protocol.meshListGroups();
  for (const id of ids) {
    await refreshGroup(id).catch(() => {});
  }
}

/**
 * Two members picked the same color. The one with the lower address keeps
 * it; the other moves to the first free color. Deterministic on both sides.
 */
function resolveColorClash(groupId: string, other: string, color: string) {
  const self = me();
  const group = useGroups.getState().groups[groupId];
  if (!self || !group || group.myColor !== color || other > self) {
    return;
  }
  const taken = takenColors(group);
  const preferred = useProfile.getState().color;
  const next = !taken.has(preferred)
    ? preferred
    : MEMBER_COLORS.find(c => !taken.has(c));
  if (next && next !== group.myColor) {
    useGroups.getState().setMyColor(groupId, next);
    scheduleAnnounce(groupId);
  }
}

// ---------------------------------------------------------------------------
// Outgoing
// ---------------------------------------------------------------------------

/**
 * After the profile is edited: take the new colour in every crew where nobody
 * else has it (elsewhere keep the current one), and tell each crew our new
 * name and colour.
 */
export function applyProfile() {
  const { color } = useProfile.getState();
  const groups = useGroups.getState();
  for (const group of Object.values(groups.groups)) {
    if (group.myColor !== color && !takenColors(group).has(color)) {
      groups.setMyColor(group.id, color);
    }
    scheduleAnnounce(group.id);
  }
}

/** Send our profile (and last fix) to a group, debounced. */
export function scheduleAnnounce(groupId: string) {
  const existing = announceTimers.get(groupId);
  if (existing) {
    clearTimeout(existing);
  }
  announceTimers.set(
    groupId,
    setTimeout(() => {
      announceTimers.delete(groupId);
      announce(groupId).catch(() => {});
    }, 1500),
  );
}

async function announce(groupId: string) {
  if (!isMeshRunning() || !protocol) {
    return;
  }
  const group = useGroups.getState().groups[groupId];
  const { name } = useProfile.getState();
  if (
    !group ||
    !name ||
    isDemoGroup(groupId) ||
    Object.keys(group.members).length === 0
  ) {
    return;
  }
  await protocol.meshSendGroupMessage(
    groupId,
    encodeGroup({ k: 'profile', name, color: group.myColor, ts: Date.now() }),
    'medium',
  );
  const position = runtime().position;
  if (!useProfile.getState().shareLocation) {
    await protocol.meshSendGroupMessage(
      groupId,
      encodeGroup({ k: 'loc_off', ts: Date.now() }),
      'low',
    );
  } else if (position) {
    await protocol.meshSendGroupMessage(
      groupId,
      encodeGroup({ k: 'loc', ...position }),
      'low',
    );
  }
}

/** Tell every group we stopped sharing, so they drop our last position. */
export async function broadcastLocationOff(): Promise<void> {
  if (!isMeshRunning() || !protocol) {
    return;
  }
  const ts = Date.now();
  for (const group of Object.values(useGroups.getState().groups)) {
    if (Object.keys(group.members).length === 0 || isDemoGroup(group.id)) {
      continue;
    }
    await protocol
      .meshSendGroupMessage(
        group.id,
        encodeGroup({ k: 'loc_off', ts }),
        'medium',
      )
      .catch(error => console.warn('[flare] loc_off failed', error));
  }
}

/** Share a location fix with every group that has someone else in it. */
/** Our own fresh Bluetooth readings of this crew's members, for sharing. */
function hearing(group: Group, now: number) {
  const out: Record<string, number> = {};
  for (const address of Object.keys(group.members)) {
    const p = runtime().proximity[address];
    if (p && !p.reported && isFresh(p, now)) {
      out[address] = Math.round(p.rssi);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Group fan-out of our location: the mesh carries it to far crew-mates. */
const GROUP_LOC_EVERY_MS = 3 * 60_000;
const lastGroupLoc = new Map<string, number>();

/**
 * Share our location. Crew-mates linked to us right now get it directly every
 * time; everyone else gets it through the group fan-out every few minutes.
 * Each fan-out is a reliable message per member, and the SDK retries one to a
 * member who is out of range for as long as the outbox lives, so sending it
 * every 30 s piled up hundreds and choked the Bluetooth link for everyone.
 */
export async function broadcastLocation(fix: LocationFix): Promise<boolean> {
  if (!isMeshRunning() || !protocol || !useProfile.getState().shareLocation) {
    return false;
  }
  const p = protocol;
  const groups = Object.values(useGroups.getState().groups).filter(
    g => Object.keys(g.members).length > 0 && !isDemoGroup(g.id),
  );
  const now = Date.now();
  const linked = runtime().neighbors;
  let sent = false;
  for (const group of groups) {
    const hear = hearing(group, now);
    for (const address of Object.keys(group.members)) {
      if (!linked[address]) {
        continue;
      }
      try {
        await p.sendMessage({
          recipient: address,
          content: encodeDirect({
            k: 'loc',
            g: group.id,
            ...fix,
            ...(hear ? { hear } : null),
          }),
          priority: MessagePriority.Medium,
        });
        sent = true;
      } catch (error) {
        console.warn('[flare] direct location failed', error);
      }
    }
    if (now - (lastGroupLoc.get(group.id) ?? 0) < GROUP_LOC_EVERY_MS) {
      continue;
    }
    try {
      await p.meshSendGroupMessage(
        group.id,
        encodeGroup(hear ? { k: 'loc', ...fix, hear } : { k: 'loc', ...fix }),
        'medium',
      );
      lastGroupLoc.set(group.id, now);
      sent = true;
    } catch (error) {
      console.warn('[flare] location broadcast failed', error);
    }
  }
  return sent;
}

export async function createGroup(name: string): Promise<string> {
  const p = requireProtocol();
  const info = await p.meshCreateGroup(name.trim());
  useGroups.getState().upsertGroup({
    id: info.groupId,
    name: info.groupName || name.trim(),
    isAdmin: true,
    adminAddress: me() ?? undefined,
    myColor: useProfile.getState().color,
    createdAt: Date.now(),
  });
  return info.groupId;
}

/** Admin only: take someone out of the crew. They get told by the SDK. */
export async function removeMember(groupId: string, address: string) {
  if (!isDemoGroup(groupId)) {
    await requireProtocol().meshRemoveFromGroup(groupId, address);
  }
  const groups = useGroups.getState();
  const group = groups.groups[groupId];
  if (group) {
    groups.syncMembers(
      groupId,
      Object.keys(group.members).filter(a => a !== address),
      me(),
    );
  }
  runtime().set({
    alerts: runtime().alerts.filter(a => a.target?.address !== address),
  });
}

/** Admin only (the SDK refuses anyone else); every member gets the new name. */
export async function renameGroup(groupId: string, name: string) {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('The crew needs a name.');
  }
  if (!isDemoGroup(groupId)) {
    await requireProtocol().meshRenameGroup(groupId, trimmed);
  }
  useGroups.getState().upsertGroup({ id: groupId, name: trimmed });
}

/**
 * Who takes over when the admin leaves: a random member, unless someone else
 * already is an admin (then nobody needs promoting).
 */
export async function nextAdmin(groupId: string): Promise<string | null> {
  if (isDemoGroup(groupId)) {
    return null;
  }
  const p = requireProtocol();
  const group = useGroups.getState().groups[groupId];
  const others = Object.keys(group?.members ?? {});
  if (!group?.isAdmin || others.length === 0) {
    return null;
  }
  const roles = await p.meshGetGroupRoles(groupId).catch(() => ({}));
  if (
    others.some(
      a => (roles as Record<string, string>)[a]?.toLowerCase() === 'admin',
    )
  ) {
    return null;
  }
  return others[Math.floor(Math.random() * others.length)];
}

/**
 * Leave a crew. The SDK won't let the only admin leave while others remain,
 * so an admin hands the crew to `successor` (from nextAdmin) first.
 */
export async function leaveGroup(groupId: string, successor?: string | null) {
  if (!isDemoGroup(groupId)) {
    const p = requireProtocol();
    if (successor) {
      await p.meshSetMemberRole(groupId, successor, 'admin');
    }
    await p.meshLeaveGroup(groupId);
  }
  useGroups.getState().removeGroup(groupId);
  useMessages.getState().removeConversation(groupConv(groupId));
}

/**
 * End a crew for everyone (admin only): remove every member, then leave.
 * Members out of range find out when their phone next hears from the mesh.
 */
export async function deleteGroup(groupId: string) {
  const group = useGroups.getState().groups[groupId];
  if (!group?.isAdmin) {
    throw new Error('Only the admin can delete the crew.');
  }
  if (!isDemoGroup(groupId)) {
    const p = requireProtocol();
    for (const address of Object.keys(group.members)) {
      await p.meshRemoveFromGroup(groupId, address);
    }
    await p.meshLeaveGroup(groupId);
  }
  useGroups.getState().removeGroup(groupId);
  useMessages.getState().removeConversation(groupConv(groupId));
}

export async function groupInviteLink(groupId: string): Promise<string> {
  const p = requireProtocol();
  const group = useGroups.getState().groups[groupId];
  if (!group) {
    throw new Error('Unknown group.');
  }
  const invite = await p.createInvite(
    useProfile.getState().name ?? undefined,
    false,
  );
  return buildGroupLink(groupId, group.name, invite);
}

export async function personalLink(): Promise<string> {
  const p = requireProtocol();
  const invite = await p.createInvite(
    useProfile.getState().name ?? undefined,
    false,
  );
  return buildPersonLink(invite);
}

export type ScanOutcome =
  | { kind: 'join_requested'; groupName: string }
  | { kind: 'already_member'; groupId: string }
  | { kind: 'person'; address: string; name?: string }
  | { kind: 'added'; groupId: string; name?: string };

/**
 * Act on a scanned QR. With `addToGroupId`, a personal code adds that person
 * to the group (flow b). Without it, a group code sends a join request to the
 * group's admin (flow a), and a personal code is returned for the UI to use.
 */
export async function handleScan(
  value: string,
  addToGroupId?: string,
): Promise<ScanOutcome> {
  const p = requireProtocol();
  const link = parseLink(value);
  if (!link) {
    throw new Error("That QR code isn't a Flare code.");
  }
  const info = await p.parseInvite(link.invite).catch(() => {
    throw new Error('This code could not be verified.');
  });
  if (info.address === me()) {
    throw new Error("That's your own code.");
  }
  const petname = info.petname ?? undefined;
  if (petname) {
    useMessages.getState().setDirectPeer(info.address, { name: petname });
  }

  if (link.type === 'person') {
    if (addToGroupId) {
      await addMember(addToGroupId, info.address, petname);
      return { kind: 'added', groupId: addToGroupId, name: petname };
    }
    return { kind: 'person', address: info.address, name: petname };
  }

  const groups = useGroups.getState();
  if (groups.groups[link.groupId]) {
    return { kind: 'already_member', groupId: link.groupId };
  }
  const { name, color } = useProfile.getState();
  await p.sendMessage({
    recipient: info.address,
    content: encodeDirect({
      k: 'join_req',
      g: link.groupId,
      name: name ?? 'Someone',
      color,
      ts: Date.now(),
    }),
    priority: MessagePriority.High,
  });
  groups.addPendingJoin({
    groupId: link.groupId,
    groupName: link.groupName,
    adminAddress: info.address,
    requestedAt: Date.now(),
    status: 'sent',
  });
  return { kind: 'join_requested', groupName: link.groupName };
}

export async function addMember(
  groupId: string,
  address: string,
  name?: string,
) {
  const p = requireProtocol();
  try {
    await p.meshInviteToGroup(groupId, address);
  } catch (error) {
    throw new Error(
      `Couldn't add them yet. Make sure they're nearby with Flare open, then try again. (${errorMessage(
        error,
      )})`,
    );
  }
  const groups = useGroups.getState();
  groups.updateMember(groupId, address, name ? { name } : {});
  groups.removeJoinRequest(groupId, address);
  await refreshGroup(groupId).catch(() => {});
  // refreshGroup can't spot them as new (they're already in local state).
  scheduleAnnounce(groupId);
}

export async function approveJoin(groupId: string, address: string) {
  const request = useGroups.getState().groups[groupId]?.joinRequests[address];
  await addMember(groupId, address, request?.name);
  if (request) {
    useGroups.getState().updateMember(groupId, address, {
      name: request.name,
      color: request.color,
    });
  }
}

export async function declineJoin(groupId: string, address: string) {
  useGroups.getState().removeJoinRequest(groupId, address);
  const p = protocol;
  if (p && isMeshRunning()) {
    await p
      .sendMessage({
        recipient: address,
        content: encodeDirect({
          k: 'join_res',
          g: groupId,
          ok: false,
          ts: Date.now(),
        }),
        priority: MessagePriority.Medium,
      })
      .catch(() => {});
  }
}

export async function sendChat(
  conv: ConversationId,
  text: string,
  retryId?: string,
) {
  const body = text.trim();
  if (!body) {
    return;
  }
  const messages = useMessages.getState();
  const id = retryId ?? makeId();
  const ts = Date.now();
  if (retryId) {
    messages.patch(conv, id, { status: 'sending', delivered: 0 });
  } else {
    messages.add(
      conv,
      {
        id,
        from: me() ?? '',
        text: body,
        ts,
        mine: true,
        kind: 'chat',
        status: 'sending',
      },
      false,
    );
  }

  if (conv.startsWith('g:') && isDemoGroup(conv.slice(2))) {
    const recipients = Object.keys(
      useGroups.getState().groups[conv.slice(2)]?.members ?? {},
    ).length;
    setTimeout(
      () =>
        messages.patch(conv, id, {
          status: 'delivered',
          recipients,
          delivered: recipients,
        }),
      900,
    );
    return;
  }

  try {
    const p = requireProtocol();
    if (conv.startsWith('g:')) {
      const groupId = conv.slice(2);
      const meshIds = await p.meshSendGroupMessage(
        groupId,
        encodeGroup({ k: 'chat', id, text: body, ts }),
        'high',
      );
      messages.linkMeshIds(conv, id, meshIds);
      messages.patch(conv, id, {
        status: meshIds.length > 0 ? 'sent' : 'nobody',
        recipients: meshIds.length,
        delivered: 0,
      });
    } else {
      const recipient = conv.slice(2);
      const meshId = await p.sendMessage({
        recipient,
        content: encodeDirect({ k: 'chat', id, text: body, ts }),
        priority: MessagePriority.High,
      });
      messages.linkMeshIds(conv, id, [meshId]);
      messages.patch(conv, id, { status: 'sent', recipients: 1, delivered: 0 });
    }
  } catch (error) {
    console.warn('[flare] send failed', error);
    messages.patch(conv, id, { status: 'failed' });
  }
}

export type OutgoingPhoto = {
  base64: string;
  mime: string;
  width?: number;
  height?: number;
};

/**
 * Photos go 1:1 (the SDK has no group media), so a group photo is one send
 * per member. Asks for a Wi-Fi fast link to peers we're linked to directly;
 * the transfer uses it if it comes up, Bluetooth otherwise.
 */
export async function sendPhoto(conv: ConversationId, photo: OutgoingPhoto) {
  const p = requireProtocol();
  const messages = useMessages.getState();
  const id = makeId();
  const ts = Date.now();
  const groupId = conv.startsWith('g:') ? conv.slice(2) : undefined;
  const recipients = groupId
    ? Object.keys(useGroups.getState().groups[groupId]?.members ?? {})
    : [conv.slice(2)];

  putMedia(id, photo.base64, photo.mime);
  messages.add(
    conv,
    {
      id,
      from: me() ?? '',
      text: 'Photo',
      ts,
      mine: true,
      kind: 'photo',
      mediaId: id,
      width: photo.width,
      height: photo.height,
      status: recipients.length ? 'sending' : 'nobody',
      recipients: recipients.length,
      delivered: 0,
    },
    false,
  );

  const neighbors = runtime().neighbors;
  const fileName = `${id}.${photo.mime === 'image/png' ? 'png' : 'jpg'}`;
  const fileIds: string[] = [];
  for (const recipient of recipients) {
    if (neighbors[recipient]) {
      p.requestFastLink(recipient).catch(() => {});
    }
    try {
      fileIds.push(
        await p.sendMedia({
          recipient,
          fileData: photo.base64,
          fileName,
          contentType: ContentType.Image,
          mediaMetadata: {
            mimeType: photo.mime,
            fileName,
            fileSize: Math.floor((photo.base64.length * 3) / 4),
            width: photo.width,
            height: photo.height,
          },
          caption: encodePhotoCaption({ id, g: groupId, ts }),
        }),
      );
    } catch (error) {
      console.warn('[flare] photo send failed', error);
    }
  }
  messages.linkMeshIds(conv, id, fileIds);
  if (recipients.length) {
    messages.patch(conv, id, { status: fileIds.length ? 'sent' : 'failed' });
  }
}

export async function sendPing(groupId: string, to?: string) {
  // A demo crew (launch footage) lives on this phone only.
  const p = isDemoGroup(groupId) ? null : requireProtocol();
  const id = makeId();
  await p?.meshSendGroupMessage(
    groupId,
    encodeGroup({ k: 'ping', id, to, ts: Date.now() }),
    'high',
  );
  const name = to ? nameFor(to, groupId) : 'everyone';
  useMessages.getState().add(
    groupConv(groupId),
    {
      id,
      from: me() ?? '',
      text: `You pinged ${name}`,
      ts: Date.now(),
      mine: true,
      kind: 'ping',
    },
    false,
  );
}

export async function sendSos(groupId: string, active: boolean) {
  // A demo crew (launch footage) lives on this phone only.
  const p = isDemoGroup(groupId) ? null : requireProtocol();
  const id = makeId();
  await p?.meshSendGroupMessage(
    groupId,
    encodeGroup({
      k: 'sos',
      id,
      active,
      loc: runtime().position,
      ts: Date.now(),
    }),
    'critical',
  );
  useGroups.getState().upsertGroup({ id: groupId, mySos: active });
  useMessages.getState().add(
    groupConv(groupId),
    {
      id: `${id}:${active ? 'on' : 'off'}`,
      from: me() ?? '',
      text: active ? 'You sent an SOS' : 'You cancelled your SOS',
      ts: Date.now(),
      mine: true,
      kind: 'sos',
    },
    false,
  );
}

/**
 * Light (or end) a beacon: everyone in the group is asked to come to where
 * we're standing right now.
 */
export async function sendBeacon(groupId: string, active: boolean) {
  // A demo crew (launch footage) lives on this phone only.
  const p = isDemoGroup(groupId) ? null : requireProtocol();
  const group = useGroups.getState().groups[groupId];
  const position = runtime().position;
  if (active && !position) {
    throw new Error(
      "Flare doesn't know where you are yet. Wait for GPS, then try again.",
    );
  }
  const self = me() ?? '';
  const current = group?.beacon;
  const id = active ? makeId() : current?.by === self ? current.id : null;
  if (!id) {
    return;
  }
  const ts = Date.now();
  await p?.meshSendGroupMessage(
    groupId,
    encodeGroup({
      k: 'beacon',
      id,
      active,
      loc: active ? position : undefined,
      ts,
    }),
    'high',
  );
  useGroups.getState().upsertGroup({
    id: groupId,
    beacon:
      active && position
        ? {
            id,
            by: self,
            lat: position.lat,
            lon: position.lon,
            acc: position.acc,
            ts,
          }
        : null,
  });
  useMessages.getState().add(
    groupConv(groupId),
    {
      id: `${id}:${active ? 'on' : 'off'}`,
      from: self,
      text: active ? 'You called the crew to you' : 'You ended your beacon',
      ts,
      mine: true,
      kind: 'beacon',
    },
    false,
  );
}

export async function getMeshDiagnostics() {
  const p = protocol;
  if (!p || !isMeshRunning()) {
    return null;
  }
  const [transports, blePeers] = await Promise.all([
    p.getActiveTransports().catch(() => []),
    p.getBLePeerCount().catch(() => null),
  ]);
  return { transports, blePeers };
}
