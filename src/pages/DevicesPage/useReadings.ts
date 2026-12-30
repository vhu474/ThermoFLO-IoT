// A field's readings for one day, from IoT GURU: fetched when the day opens
// and, while it's today, again every few seconds so new values show up by
// themselves. IoT GURU can only push values over MQTT, which needs an account
// password or device key that can't be put in a web page, so we ask instead.

import { useEffect, useState } from 'react';
import { DAY, Reading, loadReadings } from '../../iotguru/measurements';

/** The wait between one answer and asking again. */
export const REFRESH_MS = 5 * 1000;
/** The longest wait. It doubles from REFRESH_MS on each failure in a row,
 *  so a struggling (or rate-limiting) IoT GURU isn't asked every 5 s. */
export const MAX_REFRESH_MS = 60 * 1000;
/** Allowance for late readings and for this computer's clock being off. */
const MARGIN = 10 * 60 * 1000;

type Readings =
  | { kind: 'loading' }
  | { kind: 'ready'; readings: Reading[] }
  | { kind: 'error' };

type Range = { start: number; end: number };

/** The part of the day that can have changed since `loadedAt`, in whole UTC
 *  days (what IoT GURU serves), so a refresh usually takes one request. */
export const refreshRange = (
  day: Range,
  loadedAt: number,
  now: number
): Range => ({
  start: Math.max(day.start, Math.floor((loadedAt - MARGIN) / DAY) * DAY),
  end: Math.min(day.end, Math.ceil((now + MARGIN) / DAY) * DAY),
});

/** `old` with everything in `range` replaced by `fresh`. The same array if
 *  that changes nothing, so the page isn't drawn again for no reason. */
export const mergeReadings = (
  old: Reading[],
  fresh: Reading[],
  range: Range
): Reading[] => {
  const merged = [
    ...old.filter((r) => r.time < range.start),
    ...fresh,
    ...old.filter((r) => r.time >= range.end),
  ];
  const same =
    merged.length === old.length &&
    merged.every((r, i) => r.time === old[i].time && r.value === old[i].value);
  return same ? old : merged;
};

/** A day's readings for a field, fetched now and, while the day isn't over
 *  and the page is on screen, every REFRESH_MS. A failed refresh keeps
 *  showing the last readings. */
export const useReadings = (
  url: string,
  day: Range,
  now: () => number
): Readings => {
  // Tagged with the day they're for, so a different day's readings are
  // never shown (or used to place the window) while the new ones load.
  const [state, setState] = useState<{ day: number; readings: Readings }>({
    day: day.start,
    readings: { kind: 'loading' },
  });
  const { start, end } = day;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let readings: Reading[] | undefined;
    let loadedAt = 0;
    let failures = 0;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setState({ day: start, readings: { kind: 'loading' } });

    const load = async () => {
      clearTimeout(timer);
      busy = true;
      const askedAt = now();
      const whole = { start, end };
      const range = readings ? refreshRange(whole, loadedAt, askedAt) : whole;
      try {
        const fresh = await loadReadings(url, range, signal);
        if (signal.aborted) return;
        const merged = readings ? mergeReadings(readings, fresh, range) : fresh;
        if (merged !== readings) {
          readings = merged;
          setState({ day: start, readings: { kind: 'ready', readings } });
        }
        loadedAt = askedAt;
        failures = 0;
      } catch (error) {
        if (signal.aborted) return;
        console.error('Could not load readings', error);
        failures++;
        if (!readings) setState({ day: start, readings: { kind: 'error' } });
      }
      busy = false;
      if (askedAt < end) {
        timer = setTimeout(
          refresh,
          Math.min(REFRESH_MS * 2 ** failures, MAX_REFRESH_MS)
        );
      }
      // Past days don't change, so they aren't asked for again. If the day
      // ended while the page was open, draw it again: a page that follows
      // today then moves on to the new day.
      else if (openedAt < end) setState((s) => ({ ...s }));
    };

    // Nothing is fetched while the page is hidden (another tab, or the phone
    // is locked). Coming back fetches straight away.
    const refresh = () => {
      timer = undefined;
      if (!document.hidden) load();
    };
    const onVisible = () => {
      if (!document.hidden && !busy && (loadedAt || failures)) refresh();
    };

    const openedAt = now();
    load();
    const live = openedAt < end;
    if (live) document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      controller.abort();
    };
    // `now` is left out on purpose: it's only read for the time, and callers
    // may pass a new function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, start, end]);

  return state.day === start ? state.readings : { kind: 'loading' };
};
