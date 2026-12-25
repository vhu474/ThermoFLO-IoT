import settings from './background.json';
import type { BackgroundSettings } from './blobBackground';
import {
  SEED_CHANGE_EVENT,
  getBackgroundSeed,
  hashText,
  seededSettings,
  setBackgroundSeed,
} from './backgroundSeed';

const base = settings as BackgroundSettings;

describe('seededSettings', () => {
  it('leaves the background unchanged with no seed', () => {
    expect(seededSettings(base)).toBe(base);
    expect(seededSettings(base, null)).toBe(base);
    expect(seededSettings(base, '  ')).toBe(base);
  });

  it('gives the same name the same background every time', () => {
    expect(seededSettings(base, 'Spray Booth 1')).toEqual(
      seededSettings(base, 'Spray Booth 1')
    );
  });

  it('ignores case and surrounding spaces', () => {
    expect(seededSettings(base, ' spray booth 1 ')).toEqual(
      seededSettings(base, 'Spray Booth 1')
    );
  });

  it('gives different names different backgrounds', () => {
    const one = seededSettings(base, 'Spray Booth 1');
    const two = seededSettings(base, 'Power');
    expect(one.seed).not.toBe(two.seed);
    expect(one.blobs).not.toEqual(two.blobs);
  });

  it('keeps the colours and everything but the positions and warp pattern', () => {
    const seeded = seededSettings(base, 'Power');
    expect(seeded.blobs.map((b) => b.color)).toEqual(
      base.blobs.map((b) => b.color)
    );
    const { blobs: _b1, seed: _s1, ...rest } = seeded;
    const { blobs: _b2, seed: _s2, ...baseRest } = base;
    expect(rest).toEqual(baseRest);
  });

  it('moves blobs only a little, and keeps them inside the frame', () => {
    for (const name of ['A', 'Power', 'Spray Booth 2', 'Oven 7']) {
      seededSettings(base, name).blobs.forEach((blob, i) => {
        expect(Math.abs(blob.x - base.blobs[i].x)).toBeLessThanOrEqual(0.15);
        expect(Math.abs(blob.y - base.blobs[i].y)).toBeLessThanOrEqual(0.15);
        for (const v of [blob.x, blob.y]) {
          expect(v).toBeGreaterThanOrEqual(0.08);
          expect(v).toBeLessThanOrEqual(0.92);
        }
      });
    }
  });
});

describe('hashText', () => {
  it('is a stable 32-bit number', () => {
    expect(hashText('Power')).toBe(hashText('Power'));
    expect(hashText('Power')).not.toBe(hashText('power'));
    expect(hashText('Power')).toBeLessThan(2 ** 32);
  });
});

describe('setBackgroundSeed', () => {
  afterEach(() => setBackgroundSeed(null));

  it('stores the seed and announces changes once', () => {
    const listener = vi.fn();
    window.addEventListener(SEED_CHANGE_EVENT, listener);
    setBackgroundSeed('Power');
    setBackgroundSeed('Power');
    expect(getBackgroundSeed()).toBe('Power');
    expect(listener).toHaveBeenCalledTimes(1);
    setBackgroundSeed(undefined);
    expect(getBackgroundSeed()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
    window.removeEventListener(SEED_CHANGE_EVENT, listener);
  });
});
