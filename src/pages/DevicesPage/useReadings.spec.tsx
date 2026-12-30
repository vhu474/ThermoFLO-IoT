import { act, renderHook } from '@testing-library/react';
import {
  MAX_REFRESH_MS,
  REFRESH_MS,
  mergeReadings,
  refreshRange,
  useReadings,
} from './useReadings';
import { DAY } from '../../iotguru/measurements';

const mocks = vi.hoisted(() => ({ loadReadings: vi.fn() }));

vi.mock('../../iotguru/measurements', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../iotguru/measurements')>()),
  loadReadings: mocks.loadReadings,
}));

// A New Zealand day (UTC+13): 11:00 UTC to 11:00 UTC.
const start = Date.UTC(2026, 10, 29, 11);
const day = { start, end: start + DAY };
const HOUR = 3600 * 1000;

let server: { time: number; value: number }[];
let hidden = false;

const calls = () => mocks.loadReadings.mock.calls.length;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const setHidden = (value: boolean) =>
  act(async () => {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
  });
const open = (range = day) =>
  renderHook(() => useReadings('https://x', range, Date.now));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(start + 5 * HOUR);
  hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  server = [{ time: start + HOUR, value: 10 }];
  mocks.loadReadings.mockReset();
  mocks.loadReadings.mockImplementation(
    async (_url: string, range: { start: number; end: number }) =>
      server.filter((r) => r.time >= range.start && r.time < range.end)
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('adds a new reading at the next refresh, and changes nothing without one', async () => {
  const { result } = open();
  await pass(0);
  const before = result.current;
  expect(before).toEqual({ kind: 'ready', readings: server });

  await pass(REFRESH_MS);
  expect(calls()).toBe(2);
  expect(result.current).toBe(before);

  server = [...server, { time: Date.now(), value: 20 }];
  await pass(REFRESH_MS);
  expect(result.current).toEqual({ kind: 'ready', readings: server });
});

it('waits for a slow answer instead of asking again', async () => {
  open();
  await pass(0);
  mocks.loadReadings.mockImplementation(() => new Promise(() => undefined));
  await pass(10 * REFRESH_MS);
  expect(calls()).toBe(2);
});

it('stops while the page is hidden and catches up when it’s back', async () => {
  const { result } = open();
  await pass(0);
  await setHidden(true);
  await pass(HOUR);
  expect(calls()).toBe(1);

  server = [...server, { time: Date.now(), value: 20 }];
  await setHidden(false);
  await pass(0);
  expect(calls()).toBe(2);
  expect(result.current).toEqual({ kind: 'ready', readings: server });
  await pass(REFRESH_MS);
  expect(calls()).toBe(3);
});

it('keeps the readings through failures, asking less and less often', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { result } = open();
  await pass(0);
  mocks.loadReadings.mockRejectedValue(new Error('429'));
  await pass(REFRESH_MS);
  expect(calls()).toBe(2);
  await pass(REFRESH_MS);
  expect(calls()).toBe(2);
  await pass(REFRESH_MS);
  expect(calls()).toBe(3);
  await pass(10 * MAX_REFRESH_MS);
  expect(calls()).toBeLessThan(16);
  expect(result.current).toEqual({ kind: 'ready', readings: server });
});

it('fetches a past day once', async () => {
  open({ start: start - DAY, end: start });
  await pass(HOUR);
  expect(calls()).toBe(1);
});

it('draws once more when the day ends, then stops', async () => {
  vi.setSystemTime(day.end - 2 * REFRESH_MS);
  let draws = 0;
  renderHook(() => {
    draws++;
    return useReadings('https://x', day, Date.now);
  });
  await pass(0);
  const before = draws;
  await pass(HOUR);
  expect(draws).toBeGreaterThan(before);
  const total = calls();
  await pass(HOUR);
  expect(calls()).toBe(total);
});

it('refreshes only the UTC days that can have changed', () => {
  const midnight = start + 13 * HOUR;
  const at = (h: number) => midnight + h * HOUR;
  // Before UTC midnight, and well after it: one UTC day each.
  expect(refreshRange(day, at(-3), at(-3))).toEqual({ start, end: midnight });
  expect(refreshRange(day, at(3), at(3))).toEqual({
    start: midnight,
    end: day.end,
  });
  // Just after it, or back after hours away: both.
  expect(refreshRange(day, at(0), at(0))).toEqual(day);
  expect(refreshRange(day, at(-3), at(3))).toEqual(day);
});

it('replaces the refreshed part and keeps the rest', () => {
  const r = (time: number, value = time) => ({ time, value });
  const old = [r(1), r(5), r(6)];
  const range = { start: 5, end: 10 };
  expect(mergeReadings(old, [r(5), r(6), r(7)], range)).toEqual([
    r(1),
    r(5),
    r(6),
    r(7),
  ]);
  expect(mergeReadings(old, [r(5), r(6)], range)).toBe(old);
});
