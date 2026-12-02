/**
 * Spotting a wedged Bluetooth link.
 *
 * Seen on Android with SDK 0.34: a peer rotates its Bluetooth address, we
 * keep writing to the dead server-side link, and the fresh link to the new
 * address is closed as a "duplicate". The peer still shows as nearby (its
 * adverts are heard), but nothing gets through in either direction until
 * the app restarts. The SDK reports it as repeated send stalls.
 *
 * The fix from the app side is to restart the BLE transport, which drops
 * every link and lets both phones reconnect cleanly. This decides when.
 */

/** A peer that sent nothing for this long, while our sends stall, is wedged. */
export const SILENT_MS = 75_000;
/** Only act while the SDK is reporting stalls right now. */
export const STALL_FRESH_MS = 20_000;
/** Never restart more often than this. */
export const KICK_COOLDOWN_MS = 3 * 60_000;

/** SDK diagnostics that mean our Bluetooth sends aren't going out. */
const STALL_MESSAGES = new Set([
  'Outbound drain flush stalled',
  'Backpressure retry ceiling reached',
  'Unsent fragments blocking',
  'BLE write returned non-success status',
]);

export function isStallDiagnostic(message: string): boolean {
  return STALL_MESSAGES.has(message);
}

export class BleWatchdog {
  private lastInbound = new Map<string, number>();
  private lastStall = 0;
  private lastKick = -Infinity;

  constructor(private startedAt: number) {}

  /** Anything at all arrived from this peer. */
  heard(peer: string, now: number) {
    this.lastInbound.set(peer, now);
  }

  stalled(now: number) {
    this.lastStall = now;
  }

  /** Peers nearby over Bluetooth that look wedged, if a restart is due. */
  check(bleNeighbors: string[], now: number): string[] {
    if (now - this.lastKick < KICK_COOLDOWN_MS) {
      return [];
    }
    if (now - this.lastStall > STALL_FRESH_MS) {
      return [];
    }
    return bleNeighbors.filter(
      peer => now - (this.lastInbound.get(peer) ?? this.startedAt) > SILENT_MS,
    );
  }

  kicked(now: number) {
    this.lastKick = now;
    // Give the new links a full window before judging them.
    this.startedAt = now;
    this.lastInbound.clear();
    this.lastStall = 0;
  }
}
