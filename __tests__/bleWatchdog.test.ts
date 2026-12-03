import {
  BleWatchdog,
  KICK_COOLDOWN_MS,
  SILENT_MS,
  isStallDiagnostic,
} from '../src/lib/bleWatchdog';

const SAM = 'off1sam';
const ALEX = 'off1alex';

describe('BleWatchdog', () => {
  it('flags a nearby peer that went silent while our sends stall', () => {
    const w = new BleWatchdog(0);
    w.heard(SAM, 1_000);
    w.heard(ALEX, 1_000);
    const t = 1_000 + SILENT_MS + 1;
    w.heard(ALEX, t - 5_000);
    w.stalled(t - 2_000);
    expect(w.check([SAM, ALEX], t)).toEqual([SAM]);
  });

  it('leaves silent peers alone when nothing is stalling', () => {
    const w = new BleWatchdog(0);
    expect(w.check([SAM], SILENT_MS + 60_000)).toEqual([]);
  });

  it('gives a new session time before judging it', () => {
    const w = new BleWatchdog(10_000);
    w.stalled(20_000);
    expect(w.check([SAM], 20_000)).toEqual([]);
  });

  it('waits out the cooldown after a restart', () => {
    const w = new BleWatchdog(0);
    const t = SILENT_MS + 1;
    w.stalled(t);
    expect(w.check([SAM], t)).toEqual([SAM]);
    w.kicked(t);
    const later = t + SILENT_MS + 1;
    w.stalled(later);
    expect(w.check([SAM], later)).toEqual([]);
    const afterCooldown = t + KICK_COOLDOWN_MS + 1;
    w.stalled(afterCooldown);
    expect(w.check([SAM], afterCooldown)).toEqual([SAM]);
  });

  it('restarts when the send queue stays deep, even if they still talk', () => {
    const w = new BleWatchdog(0);
    w.heard(SAM, 100_000);
    w.stalled(60_000, 31);
    w.stalled(80_000, 31);
    expect(w.check([SAM], 90_000)).toEqual([]);
    w.stalled(101_000, 32);
    expect(w.check([SAM], 101_000)).toEqual([SAM]);
  });

  it('forgets a backlog that drained', () => {
    const w = new BleWatchdog(0);
    w.heard(SAM, 100_000);
    w.stalled(60_000, 31);
    w.stalled(90_000, 1);
    w.stalled(101_000, 12);
    expect(w.check([SAM], 101_000)).toEqual([]);
  });

  it('knows which SDK diagnostics mean a stall', () => {
    expect(isStallDiagnostic('Outbound drain flush stalled')).toBe(true);
    expect(isStallDiagnostic('Fragment received from BLE')).toBe(false);
  });
});
