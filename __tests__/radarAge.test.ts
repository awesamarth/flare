import { GONE_MS, recentEnough } from '../src/lib/useGroupRadar';

it('keeps locations up to two hours old on the radar', () => {
  const now = 10 * GONE_MS;
  expect(recentEnough(now - GONE_MS, now)).toBe(true);
  expect(recentEnough(now - GONE_MS - 1, now)).toBe(false);
});
