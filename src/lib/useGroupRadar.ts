import { useMemo } from 'react';
import type { RadarMember } from '../components/Radar';
import type { Group, Member } from '../state/groups';
import { useRuntime } from '../state/runtime';
import { bearingDeg, distanceMeters } from './geo';
import { isFresh, rssiToRange, type DistanceRange } from './proximity';
import { formatAgo } from './time';

/** A location older than this is drawn faded. */
export const STALE_MS = 2 * 60_000;

/**
 * A location older than this is left off the radar and map: hours later it
 * says nothing about where they are, and a dot suggests it does.
 */
export const GONE_MS = 2 * 60 * 60_000;

export const recentEnough = (ts: number, now: number) => now - ts <= GONE_MS;

export type Located = {
  member: Member;
  distance: number;
  bearing: number;
  /** Their accuracy plus ours, in meters. */
  accuracy: number;
  /**
   * Set when Bluetooth says they're closer than GPS can claim (indoors GPS
   * is often off by 50+ m): distance then comes from Bluetooth, and the
   * bearing from GPS is unreliable.
   */
  ble?: DistanceRange;
};

/** Where everyone in the group is relative to us, ready for the radar. */
export function useGroupRadar(
  group: Group | undefined,
  now: number,
  fallbackColor: string,
) {
  const position = useRuntime(s => s.position);
  const proximity = useRuntime(s => s.proximity);

  const members = useMemo(() => Object.values(group?.members ?? {}), [group]);

  const located: Located[] = useMemo(() => {
    if (!position) {
      return [];
    }
    return members
      .filter(
        (m): m is Member & { loc: NonNullable<Member['loc']> } =>
          !!m.loc && recentEnough(m.loc.ts, now),
      )
      .map(m => {
        const gps: Located = {
          member: m,
          distance: distanceMeters(position, m.loc),
          bearing: bearingDeg(position, m.loc),
          accuracy: m.loc.acc + position.acc,
        };
        // Bluetooth can't hear a phone 100 m away at full strength: when
        // its upper bound is below the GPS distance, trust Bluetooth.
        const p = proximity[m.address];
        if (isFresh(p, now)) {
          const range = rssiToRange(p.rssi);
          if (range.high < gps.distance) {
            return {
              ...gps,
              distance: range.mid,
              accuracy: range.high,
              ble: range,
            };
          }
        }
        return gps;
      });
    // Re-checked once a minute: `now` ticks faster than a dot can expire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members, position, proximity, Math.floor(now / 60_000)]);

  const radarMembers: RadarMember[] = located.map(l => ({
    address: l.member.address,
    name: l.member.name ?? '?',
    color: l.member.color ?? fallbackColor,
    distance: l.distance,
    bearing: l.bearing,
    accuracy: l.accuracy,
    stale: now - (l.member.loc?.ts ?? 0) > STALE_MS,
    ageLabel: formatAgo(l.member.loc?.ts ?? 0, now).toUpperCase(),
    sos: !!l.member.sos?.active,
  }));

  return { members, located, radarMembers };
}
