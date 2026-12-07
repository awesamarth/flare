/**
 * Demo crew for launch footage (debug builds only, from the Status screen).
 * Five made-up friends around us, a meeting point and some chat, all local:
 * nothing goes over the mesh. Every screen is the real one; only the data is
 * staged.
 */
import { groupConv, useMessages } from '../state/messages';
import { useGroups, type Member } from '../state/groups';
import { useProfile } from '../state/profile';
import { useRuntime } from '../state/runtime';
import { MEMBER_COLORS } from '../theme';

export const DEMO_GROUP = 'demo:crew';
export const isDemoGroup = (groupId: string) => groupId.startsWith('demo:');

type Friend = {
  name: string;
  /** Where they stand from us: compass bearing and metres. */
  bearing: number;
  meters: number;
  /** Minutes since their last fix; 0 = live. */
  ageMin?: number;
};

const FRIENDS: Friend[] = [
  { name: 'Aanya', bearing: 40, meters: 35 },
  { name: 'Kabir', bearing: 175, meters: 80 },
  { name: 'Meher', bearing: 280, meters: 140 },
  { name: 'Rohan', bearing: 95, meters: 18 },
  { name: 'Zoya', bearing: 330, meters: 210, ageMin: 6 },
];

const address = (name: string) => `demo:${name.toLowerCase()}`;
/** Fallback spot when there's no GPS yet: Jawaharlal Nehru Stadium, Delhi. */
const FALLBACK = { lat: 28.5834, lon: 77.2335, acc: 8 };

function offset(
  from: { lat: number; lon: number },
  bearing: number,
  meters: number,
) {
  const rad = (bearing * Math.PI) / 180;
  const dLat = (meters * Math.cos(rad)) / 111_320;
  const dLon =
    (meters * Math.sin(rad)) / (111_320 * Math.cos((from.lat * Math.PI) / 180));
  return { lat: from.lat + dLat, lon: from.lon + dLon };
}

const center = () => useRuntime.getState().position ?? FALLBACK;

let walkTimer: ReturnType<typeof setInterval> | null = null;

/** Live friends drift a metre or two every few seconds, like people do. */
function walk() {
  walkTimer ??= setInterval(() => {
    const groups = useGroups.getState();
    const group = groups.groups[DEMO_GROUP];
    if (!group) {
      stopWalking();
      return;
    }
    const now = Date.now();
    for (const friend of FRIENDS) {
      const member = group.members[address(friend.name)];
      if (!member?.loc || friend.ageMin) {
        continue;
      }
      const step = offset(
        member.loc,
        Math.random() * 360,
        0.5 + Math.random() * 1.5,
      );
      groups.updateMember(DEMO_GROUP, member.address, {
        loc: { ...member.loc, ...step, ts: now },
        lastHeardAt: now,
      });
    }
  }, 4000);
}

function stopWalking() {
  if (walkTimer) {
    clearInterval(walkTimer);
    walkTimer = null;
  }
}

export function seedDemo() {
  const here = center();
  const now = Date.now();
  const myColor = useProfile.getState().color;
  const colors = MEMBER_COLORS.filter(c => c !== myColor);
  const members: Record<string, Member> = {};
  FRIENDS.forEach((friend, i) => {
    const at = offset(here, friend.bearing, friend.meters);
    const ts = now - (friend.ageMin ?? 0) * 60_000;
    members[address(friend.name)] = {
      address: address(friend.name),
      name: friend.name,
      color: colors[i % colors.length],
      loc: { ...at, acc: 6 + i * 2, ts },
      lastHeardAt: ts,
    };
  });
  const meetAt = offset(here, 200, 90);
  const groups = useGroups.getState();
  groups.upsertGroup({
    id: DEMO_GROUP,
    name: 'Pit crew',
    isAdmin: true,
    myColor,
    createdAt: now,
    members,
    joinRequests: {},
    mySos: false,
    beacon: null,
    meet: {
      ...meetAt,
      acc: 10,
      label: 'Left of the sound desk',
      when: '11:30 pm',
      by: address('Aanya'),
      byName: 'Aanya',
      ts: now - 40 * 60_000,
    },
  });
  groups.setActiveGroup(DEMO_GROUP);

  const conv = groupConv(DEMO_GROUP);
  const messages = useMessages.getState();
  messages.removeConversation(conv);
  const me = useProfile.getState().address ?? '';
  const chat: [string, string, number][] = [
    ['Kabir', 'getting drinks, anyone want anything', 18],
    ['Meher', 'water pls', 17],
    ['', 'same', 16],
    ['Aanya', 'meeting point is left of the sound desk if we split', 12],
    ['Zoya', 'my phone is dying, see you there at 11:30', 7],
    ['Rohan', 'this drop is unreal', 2],
  ];
  chat.forEach(([name, text, minsAgo], i) => {
    messages.add(
      conv,
      {
        id: `demo-${i}`,
        from: name ? address(name) : me,
        text,
        ts: now - minsAgo * 60_000,
        mine: !name,
        kind: 'chat',
        ...(name ? null : { status: 'delivered', recipients: 5, delivered: 5 }),
      },
      false,
    );
  });
  walk();
}

/** Keep the friends moving after a reload. */
export function resumeDemo() {
  if (useGroups.getState().groups[DEMO_GROUP]) {
    walk();
  }
}

export function clearDemo() {
  stopWalking();
  useGroups.getState().removeGroup(DEMO_GROUP);
  useMessages.getState().removeConversation(groupConv(DEMO_GROUP));
}

/** A friend's message arrives (banner, unread count). */
export function demoIncoming(name = 'Kabir', text = 'where are you guys?') {
  const conv = groupConv(DEMO_GROUP);
  useMessages.getState().add(
    conv,
    {
      id: `demo-in-${Date.now()}`,
      from: address(name),
      text,
      ts: Date.now(),
      mine: false,
      kind: 'chat',
    },
    true,
  );
  useRuntime.getState().pushAlert({
    id: `demo-alert-${Date.now()}`,
    title: `${name} · Pit crew`,
    body: text,
    tone: 'info',
    target: { groupId: DEMO_GROUP },
  });
}

/** Kabir calls the crew to him, or stops. */
export function demoBeacon(on: boolean) {
  const group = useGroups.getState().groups[DEMO_GROUP];
  const kabir = group?.members[address('Kabir')];
  if (!group || !kabir?.loc) {
    return;
  }
  useGroups.getState().upsertGroup({
    id: DEMO_GROUP,
    beacon: on
      ? { id: 'demo-beacon', by: kabir.address, ...kabir.loc, ts: Date.now() }
      : null,
  });
  if (on) {
    useRuntime.getState().pushAlert({
      id: `demo-beacon-${Date.now()}`,
      title: 'Kabir is calling the crew',
      body: 'Tap to see where',
      tone: 'info',
      target: { groupId: DEMO_GROUP },
      key: 'beacon:demo',
    });
  }
}

/** Meher raises an SOS, or is OK again. */
export function demoSos(on: boolean) {
  const group = useGroups.getState().groups[DEMO_GROUP];
  const meher = group?.members[address('Meher')];
  if (!group || !meher) {
    return;
  }
  useGroups.getState().updateMember(DEMO_GROUP, meher.address, {
    sos: { id: 'demo-sos', active: on, ts: Date.now(), loc: meher.loc },
  });
  useRuntime.getState().pushAlert({
    id: `demo-sos-${Date.now()}`,
    title: on ? 'SOS from Meher' : 'Meher is OK now',
    body: on ? 'Tap to see where they are' : 'They cancelled their SOS',
    tone: on ? 'danger' : 'info',
    target: { groupId: DEMO_GROUP },
    key: 'sos:demo',
  });
}
