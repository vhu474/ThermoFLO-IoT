// The client page's main panel for one field: the title, the chart, the Plot Settings (kept in the URL,
// see plotSettings.ts) and the Plot Chart list of the plot date's readings.
// The plot date's readings are fetched from IoT GURU when it opens, and
// every few seconds while it's today, so new values appear in the chart and
// the list by themselves.

import { KeyboardEvent, memo, useEffect, useState } from 'react';
import type { Device, DeviceField } from '../../storage/devices';
import PlotChart, { VIEW_WIDTH, followOffset, startOffset } from './PlotChart';
import { useReadings } from './useReadings';
import {
  LABELS,
  PlotSettings,
  SettingKey,
  dayRange,
  parseSetting,
  readSettings,
  showDate,
  showDaysAgo,
  showSetting,
  showTime,
  toDateParam,
  writeSetting,
} from './plotSettings';

/** The same time of day, some days later (or earlier), in local time. */
const shiftDay = (time: number, days: number) => {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date.getTime();
};

/** The day buttons' outlined square with a left-pointing triangle, as in
 *  Figma. The next-day button flips it with CSS. */
const DayArrow = () => (
  <svg viewBox="0 0 25 25" aria-hidden="true">
    <rect x="0.5" y="0.5" width="24" height="24" rx="4.5" />
    <path d="M5.5 12.5 L18.5 5 L18.5 20 Z" />
  </svg>
);

/** One line of the Plot Chart list. Memoised, because a day can have thousands
 *  of readings and only the new ones need drawing when they arrive. */
const ReadingRow = memo(
  (props: { time: number; value: number; unit?: string }) => {
    const { clock, period } = showTime(props.time);
    return (
      <li className="plotReading">
        <span>
          {clock}
          <small>{period}</small>
        </span>
        <span>
          {Math.round(props.value * 100) / 100}
          {props.unit && <small>{props.unit}</small>}
        </span>
      </li>
    );
  }
);

const settingRows: SettingKey[] = ['width', 'color', 'ymin', 'ymax', 'grid'];

const FieldPlot = (props: {
  device: Device;
  field: DeviceField;
  params: URLSearchParams;
  onParamsChange: (params: URLSearchParams) => void;
  /** For tests: the current time. */
  now?: () => number;
}) => {
  const { device, field, params, onParamsChange } = props;
  const now = props.now ?? Date.now;
  const settings = readSettings(params, field.label);
  const day = dayRange(params.get('date'), now());
  // Only the plot date's readings; anything outside it is dropped.
  const state = useReadings(field.url, day, now);
  const readings = state.kind === 'ready' ? state.readings : [];

  // Where the window is along the day. Set when the day's first readings
  // arrive (or the date changes), then left where the customer drags it,
  // except to keep up with new readings (below).
  const [offset, setOffset] = useState(0);
  const [viewWidth, setViewWidth] = useState(VIEW_WIDTH);
  const [placedFor, setPlacedFor] = useState<string | null>(null);
  const placeKey = `${day.start}:${state.kind}:${readings.length > 0}`;
  if (state.kind !== 'loading' && placedFor !== placeKey) {
    setPlacedFor(placeKey);
    setOffset(startOffset(day, readings, now()));
  }

  // When a new reading lands past the window's right edge, the window moves
  // along with it, but only if the reading before it was in view: someone
  // looking at earlier in the day isn't interrupted.
  const newest = readings.length ? readings[readings.length - 1].time : null;
  const [seen, setSeen] = useState({ day: day.start, newest });
  if (seen.day !== day.start || seen.newest !== newest) {
    setSeen({ day: day.start, newest });
    if (seen.day === day.start && seen.newest !== null && newest !== null) {
      setOffset(followOffset(day, offset, seen.newest, newest, viewWidth));
    }
  }

  // The Plot Chart list has the whole day, newest first, wherever the
  // chart's window is.
  const newestFirst = [...readings].reverse();

  const changeDate = (value: string) => {
    const next = new URLSearchParams(params);
    // Today is left out of the link, so a bookmark keeps showing today.
    if (!value || value === toDateParam(now())) next.delete('date');
    else next.set('date', value);
    onParamsChange(next);
  };

  const message =
    state.kind === 'loading'
      ? 'Loading readings…'
      : state.kind === 'error'
      ? 'Couldn’t load the readings from IoT GURU.'
      : !readings.length
      ? 'No readings on this day.'
      : undefined;

  return (
    <div className="fieldPlot">
      <h1 className="plotTitle">
        {field.label} of {device.name}
      </h1>

      <div className="plotChartBox">
        <PlotChart
          day={day}
          readings={readings}
          settings={settings}
          unit={field.unit}
          offset={offset}
          onOffsetChange={setOffset}
          onViewWidthChange={setViewWidth}
          message={message}
        />
      </div>

      {/* "1 Day Ago, Monday", with buttons to the day before and after
          under it. */}
      <p className="plotDaysAgo">{showDaysAgo(day.start, now())}</p>
      <div className="plotDayButtons">
        <button
          type="button"
          className="plotDayButton"
          aria-label="Previous day"
          onClick={() => changeDate(toDateParam(shiftDay(day.start, -1)))}
        >
          <DayArrow />
        </button>
        <button
          type="button"
          className="plotDayButton plotDayNext"
          aria-label="Next day"
          // No readings in the future, as with the date picker's max.
          disabled={day.end > now()}
          onClick={() => changeDate(toDateParam(shiftDay(day.start, 1)))}
        >
          <DayArrow />
        </button>
      </div>

      <section className="plotSettings" aria-label="Plot settings">
        <h2 className="plotHeading">Plot Settings</h2>
        <div className="plotRows">
          <label className="plotRow">
            <span className="plotLabel">Plot Date:</span>
            {/* The date as the design shows it, with the browser's date
                picker laid over it. */}
            <span className="plotDate">
              {showDate(day.start)}
              <input
                type="date"
                className="plotDateInput"
                value={toDateParam(day.start)}
                max={toDateParam(now())}
                onClick={(event) => {
                  // Open the picker wherever the date is clicked, not just
                  // on the (hidden) calendar icon.
                  try {
                    event.currentTarget.showPicker?.();
                  } catch {
                    // Not allowed here (e.g. in a frame); typing still works.
                  }
                }}
                onChange={(event) => changeDate(event.target.value)}
              />
            </span>
          </label>
          <SettingInputs
            fieldLabel={field.label}
            settings={settings}
            params={params}
            onParamsChange={onParamsChange}
          />
        </div>
      </section>

      <section className="plotReadings" aria-label="Plot chart">
        <h2 className="plotHeading">Plot Chart</h2>
        <ol className="plotReadingList">
          {newestFirst.map(({ time, value }) => (
            <ReadingRow
              key={time}
              time={time}
              value={value}
              unit={field.unit}
            />
          ))}
        </ol>
      </section>
    </div>
  );
};

/**
 * Line Width, Line Color, Y Scale Min/Max and Y Grid Lines, editable in
 * place like the admin page: a change is saved to the URL when you press
 * Enter or leave the box, Escape puts it back, and a wrong value is
 * explained instead of saved.
 */
const SettingInputs = (props: {
  fieldLabel: string;
  settings: PlotSettings;
  params: URLSearchParams;
  onParamsChange: (params: URLSearchParams) => void;
}) => {
  const { settings } = props;
  const shown = (key: SettingKey) => showSetting(key, settings);
  const [draft, setDraft] = useState<Record<SettingKey, string>>(
    () =>
      Object.fromEntries(settingRows.map((key) => [key, shown(key)])) as Record<
        SettingKey,
        string
      >
  );
  const [error, setError] = useState('');

  // Show the saved values again whenever they change (another field, or
  // the URL edited by hand).
  const savedKey = settingRows.map(shown).join('|');
  useEffect(() => {
    setDraft(
      Object.fromEntries(settingRows.map((key) => [key, shown(key)])) as Record<
        SettingKey,
        string
      >
    );
    // Keyed on savedKey, the shown values as text, so a new settings object
    // with the same values doesn't wipe what's being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey]);

  const commit = (key: SettingKey) => {
    if (draft[key].trim() === shown(key)) {
      setError('');
      return;
    }
    const result = parseSetting(key, draft[key], settings);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setError('');
    props.onParamsChange(
      writeSetting(props.params, props.fieldLabel, key, result.value)
    );
    // Tidy what was typed, e.g. '3' → '3 Pixels'.
    setDraft((d) => ({
      ...d,
      [key]: showSetting(key, { ...settings, [key]: result.value }),
    }));
  };

  const onKeyDown =
    (key: SettingKey) => (event: KeyboardEvent<HTMLInputElement>) => {
      const box = event.currentTarget;
      if (event.key === 'Enter') {
        event.preventDefault();
        box.blur();
      } else if (event.key === 'Escape') {
        setDraft((d) => ({ ...d, [key]: shown(key) }));
        setError('');
        setTimeout(() => box.blur());
      }
    };

  return (
    <>
      {settingRows.map((key) => (
        <label key={key} className="plotRow">
          <span className="plotLabel">{LABELS[key]}:</span>
          <input
            className="plotInput"
            spellCheck={false}
            value={draft[key]}
            onChange={(event) =>
              setDraft((d) => ({ ...d, [key]: event.target.value }))
            }
            onBlur={() => commit(key)}
            onKeyDown={onKeyDown(key)}
          />
        </label>
      ))}
      {error ? (
        <p className="plotNote plotError" role="alert">
          {error}
        </p>
      ) : (
        <p className="plotNote">NOTE: PLOT SETTINGS SAVED VIA URL</p>
      )}
    </>
  );
};

export default FieldPlot;
