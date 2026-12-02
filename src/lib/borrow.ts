/**
 * Borrowing a nearby friend's GPS fix.
 *
 * Indoors, or on a cold start with no network, a phone can go minutes
 * without a usable GPS fix (or get one that is off by 50-100 m). If a
 * crew-mate's phone is right next to us over Bluetooth and has a good fix,
 * their spot plus the Bluetooth range is a better answer than nothing, or
 * than a fix that's off by a block. The result is marked with `near` so the
 * UI can say "near Sam" and nobody borrows a borrowed fix.
 */
import type { LocationFix } from '../protocol/envelope';
import { isFresh, rssiToRange, type Proximity } from './proximity';

/** Our own GPS fix counts as current for this long. */
export const GPS_FRESH_MS = 60_000;
/** A friend's fix older than this isn't worth borrowing. */
const FRIEND_FRESH_MS = 2 * 60_000;
/** Only borrow when Bluetooth says they're at most this far (upper bound). */
export const BORROW_MAX_M = 20;
/** How far either of us may have walked since their fix, per second. */
const WALK_MPS = 1.4;

export type FriendFix = { address: string; loc: LocationFix };

/** The best fix we can borrow from a friend in Bluetooth range, if any. */
export function borrowedFix(
  friends: FriendFix[],
  proximity: Record<string, Proximity | undefined>,
  now: number,
): LocationFix | undefined {
  let best: LocationFix | undefined;
  for (const { address, loc } of friends) {
    if (loc.near) {
      continue; // never a borrowed fix: two phones could feed each other
    }
    const age = now - loc.ts;
    if (age > FRIEND_FRESH_MS || age < -FRIEND_FRESH_MS) {
      continue;
    }
    const p = proximity[address];
    if (!isFresh(p, now)) {
      continue;
    }
    const range = rssiToRange(p.rssi);
    if (range.high > BORROW_MAX_M) {
      continue;
    }
    const acc = loc.acc + range.high + (Math.max(0, age) / 1000) * WALK_MPS;
    if (!best || acc < best.acc) {
      best = {
        lat: loc.lat,
        lon: loc.lon,
        acc: Math.max(1, Math.round(acc)),
        ts: now,
        near: address,
      };
    }
  }
  return best;
}

/** Our own GPS unless it's missing, old or worse than the borrowed fix. */
export function chooseFix(
  gps: LocationFix | undefined,
  borrowed: LocationFix | undefined,
  now: number,
): LocationFix | undefined {
  const gpsFresh = !!gps && now - gps.ts < GPS_FRESH_MS;
  if (borrowed && (!gpsFresh || borrowed.acc < gps!.acc)) {
    return borrowed;
  }
  return gps;
}
