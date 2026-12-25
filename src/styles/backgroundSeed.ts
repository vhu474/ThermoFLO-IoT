// Gives each device its own background. The colours never change; a seed
// made from the selected device's name moves the blobs and picks the warp's
// pattern, so the same device always shows the same background and devices
// with different names show different ones. With no seed (no device open,
// e.g. on the sign-in page) the background is exactly as background.json
// sets it.

import { useEffect } from 'react';
import type { BackgroundSettings } from './blobBackground';

/** How far a blob may move from its place in background.json, as a
 *  fraction of the frame (so the picture keeps its overall look). */
const MAX_SHIFT = 0.15;

/** Blobs stay at least this far inside the frame's edges. */
const EDGE = 0.08;

/** FNV-1a: turns text into a 32-bit number. Small and well mixed. */
export const hashText = (text: string) => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** Mulberry32: a tiny repeatable random number generator. Each call returns
 *  the next number from 0 (inclusive) to 1 (exclusive). */
const randomFrom = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const clamp = (value: number) => Math.min(1 - EDGE, Math.max(EDGE, value));

/**
 * The background for a seed: the same colours, sizes and softness, with the
 * blobs moved and the warp's pattern chosen by the seed. Upper and lower
 * case and spaces around the text don't matter. No seed returns the
 * settings unchanged.
 */
export const seededSettings = (
  settings: BackgroundSettings,
  seedText?: string | null
): BackgroundSettings => {
  const text = seedText?.trim().toLowerCase();
  if (!text) return settings;
  const random = randomFrom(hashText(text));
  const shift = () => (random() * 2 - 1) * MAX_SHIFT;
  return {
    ...settings,
    blobs: settings.blobs.map((blob) => ({
      ...blob,
      x: clamp(blob.x + shift()),
      y: clamp(blob.y + shift()),
    })),
    // Any value picks a different part of the noise; keep it modest so the
    // shader's float maths stays precise.
    seed: random() * 200,
  };
};

// ---------- The current seed ----------
// Pages set it (useBackgroundSeed); blobBackground.ts listens for changes
// and redraws. Kept here, apart from the WebGL code, so pages don't load it.

/** Sent on window whenever the seed changes. */
export const SEED_CHANGE_EVENT = 'backgroundseedchange';

let currentSeed: string | null = null;

export const getBackgroundSeed = () => currentSeed;

export const setBackgroundSeed = (seedText?: string | null) => {
  const next = seedText || null;
  if (next === currentSeed) return;
  currentSeed = next;
  window.dispatchEvent(new Event(SEED_CHANGE_EVENT));
};

/** Shows the background for `seedText` (e.g. the open device's name) while
 *  the calling page is open, and the default one again after. */
export const useBackgroundSeed = (seedText?: string | null) => {
  useEffect(() => {
    setBackgroundSeed(seedText);
    return () => setBackgroundSeed(null);
  }, [seedText]);
};
