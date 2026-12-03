import { borrowedFix, chooseFix } from '../src/lib/borrow';
import { decodeGroup, encodeGroup } from '../src/protocol/envelope';

const NOW = 1_000_000;
const SAM = 'off1sam';
const ALEX = 'off1alex';
const samLoc = { lat: 28.61, lon: 77.37, acc: 8, ts: NOW - 5_000 };
const near = { rssi: -45, at: NOW - 1_000, trend: 'steady' as const };

describe('borrowedFix', () => {
  it("borrows a friend's fix when they're right next to us", () => {
    const fix = borrowedFix(
      [{ address: SAM, loc: samLoc }],
      { [SAM]: near },
      NOW,
    );
    expect(fix).toMatchObject({ lat: 28.61, lon: 77.37, near: SAM, ts: NOW });
    // their accuracy + Bluetooth range + a little for walking since
    expect(fix!.acc).toBeGreaterThan(8);
    expect(fix!.acc).toBeLessThan(20);
  });

  it('skips friends who are not close, not fresh, or borrowed themselves', () => {
    const far = { rssi: -92, at: NOW, trend: 'steady' as const };
    const old = { ...near, at: NOW - 60_000 };
    expect(
      borrowedFix([{ address: SAM, loc: samLoc }], { [SAM]: far }, NOW),
    ).toBeUndefined();
    expect(
      borrowedFix([{ address: SAM, loc: samLoc }], { [SAM]: old }, NOW),
    ).toBeUndefined();
    expect(
      borrowedFix([{ address: SAM, loc: samLoc }], {}, NOW),
    ).toBeUndefined();
    expect(
      borrowedFix(
        [{ address: SAM, loc: { ...samLoc, ts: NOW - 10 * 60_000 } }],
        { [SAM]: near },
        NOW,
      ),
    ).toBeUndefined();
    expect(
      borrowedFix(
        [{ address: SAM, loc: { ...samLoc, near: ALEX } }],
        { [SAM]: near },
        NOW,
      ),
    ).toBeUndefined();
  });

  it('picks the most accurate friend', () => {
    const fix = borrowedFix(
      [
        { address: SAM, loc: { ...samLoc, acc: 30 } },
        { address: ALEX, loc: { ...samLoc, lat: 28.62, acc: 4 } },
      ],
      { [SAM]: near, [ALEX]: near },
      NOW,
    );
    expect(fix?.near).toBe(ALEX);
  });
});

describe('chooseFix', () => {
  const borrowed = { lat: 1, lon: 1, acc: 12, ts: NOW, near: SAM };

  it('keeps our own good GPS', () => {
    const gps = { lat: 2, lon: 2, acc: 5, ts: NOW - 2_000 };
    expect(chooseFix(gps, borrowed, NOW)).toBe(gps);
  });

  it('uses the borrowed fix when ours is bad, old or missing', () => {
    expect(chooseFix({ lat: 2, lon: 2, acc: 80, ts: NOW }, borrowed, NOW)).toBe(
      borrowed,
    );
    expect(
      chooseFix({ lat: 2, lon: 2, acc: 5, ts: NOW - 120_000 }, borrowed, NOW),
    ).toBe(borrowed);
    expect(chooseFix(undefined, borrowed, NOW)).toBe(borrowed);
  });

  it('keeps an old fix of ours when there is nothing to borrow', () => {
    const gps = { lat: 2, lon: 2, acc: 5, ts: NOW - 120_000 };
    expect(chooseFix(gps, undefined, NOW)).toBe(gps);
  });
});

describe('wire', () => {
  it('carries the near tag on a location', () => {
    const out = decodeGroup(encodeGroup({ k: 'loc', ...samLoc, near: SAM }));
    expect(out).toMatchObject({ k: 'loc', near: SAM });
    expect(
      decodeGroup(encodeGroup({ k: 'loc', ...samLoc })),
    ).not.toHaveProperty('near');
  });
});

describe('hear on the wire', () => {
  it('carries who we hear over Bluetooth, and drops junk', () => {
    const out = decodeGroup(
      encodeGroup({ k: 'loc', ...samLoc, hear: { [ALEX]: -48 } }),
    );
    expect(out).toMatchObject({ k: 'loc', hear: { [ALEX]: -48 } });
    const raw = JSON.parse(encodeGroup({ k: 'loc', ...samLoc }));
    raw.hear = { [ALEX]: 12, x: 'loud' };
    expect(decodeGroup(JSON.stringify(raw))).not.toHaveProperty('hear');
  });
});
