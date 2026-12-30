// The chart: a 600-wide window onto one day of readings at 100 per half
// hour, so it shows 3 hours; drag it (mouse or touch), scroll sideways, or
// use the arrow keys to see earlier or later in the day. Times are in the
// browser's time zone. The line breaks where readings are missing.
//
// It's drawn in the main panel's own design units (the SVG's viewBox), so it
// scales with the tile like everything else. On landscape screens the panel is
// wider than the design's 700 and the chart may be taller than its 370
// (--chart-height in DevicesPage.css): the values then spread over the extra
// height, and the window shows more of the day, with the hours closer together
// (--chart-time-scale). Text and lines keep their size. In those units, at the
// design's size:
// - the grid lines run from x 22 to 652, at y 100 (the top) to 400 (the
//   bottom), with their values in the 22-52 strip on the left;
// - the window of time runs from x 52 to 652, with a line every half hour
//   from y 100 to 400 and its time centred below, around y 415.

import {
  KeyboardEvent,
  PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Reading } from '../../iotguru/measurements';
import { PlotSettings, gridValues, showTime } from './plotSettings';

/** Width of the window of time: 3 hours. */
export const VIEW_WIDTH = 600;
/** Pixels per hour. */
export const HOUR_WIDTH = 200;
/** A time line every half hour, 100 apart. */
const TICK_WIDTH = HOUR_WIDTH / 2;

// Where things sit in the panel (see above).
const GRID_LEFT = 22;
const PLOT_LEFT = 52;
const PLOT_TOP = 100;
const PLOT_BOTTOM = 400;
const VALUE_X = (GRID_LEFT + PLOT_LEFT) / 2;
// Labels sit on a shared baseline, so a number (14) and its smaller unit or
// AM/PM (10) line up at the bottom. Each baseline is half the 14px text's
// cap height (about 5) below where Figma centres the label.
const CAP_HALF = 5;
/** A value's label is centred 7 above its line. */
const VALUE_BASELINE = -7 + CAP_HALF;
/** Times are centred 15.5 below the plot. */
const TIME_DROP = 15.5 + CAP_HALF;
/** The gap between a number and its unit or AM/PM. */
const UNIT_GAP = 1;
// The SVG covers the panel's full width, from just above the top value to
// just below the times.
const VIEW_BOX = { x: 0, y: 70, width: 700, height: 370 };

const HOUR = 3600 * 1000;
const TICK = HOUR / 2;
/** Dots on each reading until they'd crowd each other; then only on the
 *  newest. */
const MAX_DOTS = 300;
/** The line breaks where readings are missing for longer than this, or
 *  three times the usual time between readings, whichever is longer. */
export const MIN_GAP = 5 * 60 * 1000;

// ---------- Text that stays readable at any size ----------
//
// The chart is drawn in design units and scaled to fit its box, so on a small
// screen its 14-unit labels would shrink below what anyone can read. Instead,
// text never goes below MIN_TEXT_PX on screen: when the chart is small, its
// labels get bigger in design units, and fewer of them are drawn so they
// don't overlap. Every grid line is still drawn. At full size nothing changes.

/** The smallest text drawn on screen, in CSS pixels. */
export const MIN_TEXT_PX = 11;
/** The design's label and message sizes, in design units. */
const LABEL_SIZE = 14;
const MESSAGE_SIZE = 18;
/** The unit or AM/PM is 10 where the number is 14. */
const SMALL_RATIO = 10 / 14;
/** Average glyph widths in Roboto Light, in em, to estimate label widths. */
const DIGIT_EM = 0.55;
const SMALL_EM = 0.62;
/** Roboto's cap height, in em. */
const CAP_EM = 0.72;
/** Label every 1st, 2nd, 4th, … half hour, so labels past the first step
 *  always fall on whole hours. */
const TIME_LABEL_STEPS = [1, 2, 4, 6, 8, 12, 24];

/** Roughly how wide a label is in design units: a number at `size`, then a
 *  unit or AM/PM at the small size. */
export const labelWidth = (text: string, small: string, size: number) =>
  text.length * DIGIT_EM * size +
  (small ? UNIT_GAP + small.length * SMALL_EM * size * SMALL_RATIO : 0);

/**
 * Text sizes and label spacing for a chart drawn at `scale` screen pixels per
 * design unit, with `gridLines` horizontal lines down to `plotBottom` and
 * the half hours `tickWidth` apart.
 */
export const chartText = (
  scale: number,
  gridLines: number,
  tickWidth = TICK_WIDTH,
  plotBottom = PLOT_BOTTOM
) => {
  const size = Math.max(LABEL_SIZE, MIN_TEXT_PX / scale);
  // A time label is about as wide as "12:30PM". Label every few half hours,
  // keeping a fifth of a label's width between neighbours.
  const timeWidth = labelWidth('12:30', 'PM', size) * 1.2;
  const timeEvery =
    TIME_LABEL_STEPS.find((n) => n * tickWidth >= timeWidth) ??
    TIME_LABEL_STEPS[TIME_LABEL_STEPS.length - 1];
  // Value labels sit above their lines, so each needs its own height of room.
  const lineGap = (plotBottom - PLOT_TOP) / Math.max(1, gridLines - 1);
  const valueEvery = Math.max(1, Math.ceil(size / lineGap));
  return {
    size,
    small: size * SMALL_RATIO,
    timeEvery,
    valueEvery,
    /** Times sit just under the plot, lower as they grow. */
    timeBaseline: plotBottom + Math.max(TIME_DROP, 6 + CAP_EM * size),
    message: Math.max(MESSAGE_SIZE, MIN_TEXT_PX / scale),
  };
};

/** Splits a message into lines that fit across the plot at `size`. */
export const wrapMessage = (text: string, size: number) => {
  const perLine = Math.max(10, Math.floor(VIEW_WIDTH / (size * 0.5)));
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= perLine) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
};

/** The chart's size on screen: its scale (screen pixels per design unit) and
 *  its width in design units (700, or more when the panel is wider than the
 *  design's), given its height in design units. */
export const chartSize = (
  box: { width: number; height: number },
  height = VIEW_BOX.height
) => {
  const scale = box.height ? box.height / height : box.width / VIEW_BOX.width;
  if (!scale) return { scale: 1, width: VIEW_BOX.width, height };
  const width = box.width / scale;
  // The box is rounded to screen pixels, so within 1 is the design's width.
  return Math.abs(width - VIEW_BOX.width) < 1
    ? { scale: box.width / VIEW_BOX.width, width: VIEW_BOX.width, height }
    : { scale, width, height };
};

/** The x position of a time, from the start of the day. */
export const timeToX = (time: number, dayStart: number) =>
  ((time - dayStart) / HOUR) * HOUR_WIDTH;

/** The window's position (its left edge, from the start of the day),
 *  kept within the day. */
export const clampOffset = (
  offset: number,
  day: { start: number; end: number },
  viewWidth = VIEW_WIDTH
) =>
  Math.min(
    Math.max(offset, 0),
    Math.max(0, timeToX(day.end, day.start) - viewWidth)
  );

/** Where the window starts when a day opens: half an hour before the day's
 *  first reading (or at midnight, if that's earlier). Without readings,
 *  today ends at the half hour after now, and another day starts at
 *  midnight. */
export const startOffset = (
  day: { start: number; end: number },
  readings: Reading[],
  now: number
) => {
  const first = readings[0]?.time;
  if (first !== undefined) {
    return clampOffset(timeToX(first, day.start) - TICK_WIDTH, day);
  }
  const today = now >= day.start && now < day.end;
  if (!today) return 0;
  const endTick = Math.ceil(timeToX(now, day.start) / TICK_WIDTH) * TICK_WIDTH;
  return clampOffset(endTick - VIEW_WIDTH, day);
};

/** The times at the window's left and right edges. */
export const visibleRange = (
  offset: number,
  dayStart: number,
  viewWidth = VIEW_WIDTH
) => ({
  from: dayStart + (offset / HOUR_WIDTH) * HOUR,
  to: dayStart + ((offset + viewWidth) / HOUR_WIDTH) * HOUR,
});

/** Where the window goes when the newest reading changes from `before` to
 *  `newest`: along with it, leaving half an hour of room on the right, if
 *  `before` was in view and `newest` isn't. Otherwise it stays put. */
export const followOffset = (
  day: { start: number; end: number },
  offset: number,
  before: number,
  newest: number,
  viewWidth = VIEW_WIDTH
) => {
  const { from, to } = visibleRange(offset, day.start, viewWidth);
  if (before < from || before > to || newest <= to) return offset;
  return clampOffset(
    timeToX(newest, day.start) + TICK_WIDTH - viewWidth,
    day,
    viewWidth
  );
};

/**
 * The readings in runs with no gaps, so the line breaks where a device was
 * offline instead of drawing a straight line across time with no data. A
 * gap is a spell with no readings longer than MIN_GAP and three times the
 * usual (median) time between readings.
 */
export const splitAtGaps = (readings: Reading[]): Reading[][] => {
  if (readings.length < 2) return readings.length ? [readings] : [];
  const steps = readings
    .slice(1)
    .map((r, i) => r.time - readings[i].time)
    .sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)];
  const limit = Math.max(MIN_GAP, 3 * usual);

  const runs: Reading[][] = [[readings[0]]];
  for (let i = 1; i < readings.length; i++) {
    if (readings[i].time - readings[i - 1].time > limit) runs.push([]);
    runs[runs.length - 1].push(readings[i]);
  }
  return runs;
};

const formatValue = (value: number) => String(Math.round(value * 100) / 100);

const PlotChart = (props: {
  day: { start: number; end: number };
  readings: Reading[];
  settings: PlotSettings;
  unit?: string;
  offset: number;
  onOffsetChange: (offset: number) => void;
  /** Told how much of the day the window shows, in the same units. */
  onViewWidthChange?: (viewWidth: number) => void;
  /** Shown in the middle instead of the line, e.g. while loading. */
  message?: string;
}) => {
  const { day, readings, settings, onOffsetChange, onViewWidthChange } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; offset: number; scale: number } | null>(
    null
  );

  // How big the chart is on screen, so it can fill its box and its text can
  // stay readable (see chartText). Measured before it's first shown, and
  // again on every resize.
  const [timeScale, setTimeScale] = useState(1);
  const [{ scale, width, height }, setSize] = useState({
    scale: 1,
    width: VIEW_BOX.width,
    height: VIEW_BOX.height,
  });
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const css = getComputedStyle(svg);
      const setting = (name: string) =>
        Number(css.getPropertyValue(name)) || undefined;
      setSize(
        chartSize(svg.getBoundingClientRect(), setting('--chart-height'))
      );
      setTimeScale(setting('--chart-time-scale') ?? 1);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  const plotBottom = PLOT_BOTTOM + height - VIEW_BOX.height;
  /** The right edge of the plot. */
  const plotRight = width - (VIEW_BOX.width - PLOT_LEFT - VIEW_WIDTH);
  /** How much of the day the window shows, at most all of it. */
  const viewWidth = Math.min(
    (plotRight - PLOT_LEFT) / timeScale,
    timeToX(day.end, day.start)
  );
  /** The plot's width per unit of `offset`. */
  const stretch = (plotRight - PLOT_LEFT) / viewWidth;
  const offset = clampOffset(props.offset, day, viewWidth);

  useLayoutEffect(() => {
    onViewWidthChange?.(viewWidth);
  }, [viewWidth, onViewWidthChange]);

  /** Screen pixels per unit of `offset`. */
  const pixelsPerOffset = scale * stretch;

  const move = (to: number) => onOffsetChange(clampOffset(to, day, viewWidth));

  // The latest values, for the wheel listener below.
  const latest = useRef({ offset, move, pixelsPerOffset });
  latest.current = { offset, move, pixelsPerOffset };

  // Sideways scrolling (trackpads, shift + wheel) moves the window. Added by
  // hand because React's wheel listeners can't stop the page scrolling.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      // Mostly-vertical scrolling is left to the page.
      const sideways = event.shiftKey
        ? event.deltaY || event.deltaX
        : Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : 0;
      if (!sideways) return;
      event.preventDefault();
      const at = latest.current;
      at.move(at.offset + sideways / at.pixelsPerOffset);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    // Dragging shouldn't focus the chart (and outline it); the keyboard
    // still can, with Tab.
    event.preventDefault();
    drag.current = {
      x: event.clientX,
      offset,
      scale: pixelsPerOffset,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start) return;
    move(start.offset - (event.clientX - start.x) / start.scale);
  };

  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    const step = { ArrowLeft: -TICK_WIDTH, ArrowRight: TICK_WIDTH }[event.key];
    if (step !== undefined) move(offset + step);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(Infinity);
    else return;
    event.preventDefault();
  };

  const { ymin, ymax } = settings;
  const y = (value: number) =>
    plotBottom - ((value - ymin) / (ymax - ymin)) * (plotBottom - PLOT_TOP);
  const x = (time: number) =>
    PLOT_LEFT + (timeToX(time, day.start) - offset) * stretch;

  // The half hours in the window. (Within a hair, so rounding doesn't drop
  // the lines on the window's edges.)
  const ticks: number[] = [];
  for (let i = Math.max(0, Math.floor(offset / TICK_WIDTH)); ; i++) {
    const time = day.start + i * TICK;
    if (time > day.end || x(time) > plotRight + 0.01) break;
    if (x(time) >= PLOT_LEFT - 0.01) ticks.push(time);
  }

  const text = chartText(
    scale,
    settings.grid,
    TICK_WIDTH * stretch,
    plotBottom
  );
  /** The line width and dots are in screen pixels, as the settings say. */
  const dotRadius = (settings.width + 1.5) / scale;

  const points = readings.map((r) => [x(r.time), y(r.value)] as const);
  // One stroke per run of readings. A lone reading between gaps gets a
  // zero-length stroke, which the round line cap draws as a dot.
  const path = splitAtGaps(readings)
    .map((run) => {
      const line = run
        .map(
          (r, i) =>
            `${i ? 'L' : 'M'}${x(r.time).toFixed(1)} ${y(r.value).toFixed(1)}`
        )
        .join(' ');
      return run.length === 1 ? `${line} h0` : line;
    })
    .join(' ');
  const { from, to } = visibleRange(offset, day.start, viewWidth);
  const at = (time: number) => {
    const { clock, period } = showTime(time);
    return `${clock} ${period}`;
  };

  return (
    <svg
      ref={svgRef}
      className="plotChart"
      viewBox={`${VIEW_BOX.x} ${VIEW_BOX.y} ${width} ${height}`}
      role="img"
      aria-label={`Chart from ${at(from)} to ${at(
        to
      )}. Drag, or use the arrow keys, to move along the day.`}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
    >
      <defs>
        {/* The line stays in the window; a little room above and below
            keeps dots on the top and bottom lines whole. */}
        <clipPath id="plotArea">
          <rect
            x={PLOT_LEFT}
            y={PLOT_TOP - dotRadius - 1}
            width={plotRight - PLOT_LEFT}
            height={plotBottom - PLOT_TOP + 2 * (dotRadius + 1)}
          />
        </clipPath>
      </defs>

      {/* The horizontal lines, e.g. at 0, 25, 50, 75 and 100, each with its
          value on the left. */}
      {gridValues(settings).map((value, i) => {
        const label = formatValue(value);
        // Centred in the strip on the left while it fits there; otherwise
        // from the chart's left edge, running along above its line.
        const centred =
          labelWidth(label, props.unit ?? '', text.size) / 2 <= VALUE_X - 2;
        return (
          <g key={value}>
            <line
              className="plotGridLine"
              x1={GRID_LEFT}
              x2={plotRight}
              y1={y(value)}
              y2={y(value)}
            />
            {i % text.valueEvery === 0 && (
              <text
                className="plotAxisLabel"
                x={centred ? VALUE_X : 2}
                y={y(value) + VALUE_BASELINE}
                // Inline, because the stylesheet's sizes and centring would
                // override SVG attributes.
                style={{
                  fontSize: text.size,
                  textAnchor: centred ? undefined : 'start',
                }}
              >
                {label}
                {props.unit && (
                  <tspan
                    className="plotSmall"
                    dx={UNIT_GAP}
                    style={{ fontSize: text.small }}
                  >
                    {props.unit}
                  </tspan>
                )}
              </text>
            )}
          </g>
        );
      })}

      {/* With the hours close together the window rarely starts or ends on a
          line, so its sides are drawn. */}
      {timeScale < 1 &&
        [PLOT_LEFT, plotRight].map((side) => (
          <line
            key={side}
            className="plotGridLine"
            x1={side}
            x2={side}
            y1={PLOT_TOP}
            y2={plotBottom}
          />
        ))}

      {/* Each half hour: a line in the window and its time below. */}
      {ticks.map((time) => {
        const { clock, period } = showTime(time);
        const px = x(time);
        const midnight = time === day.start || time === day.end;
        const labelled =
          Math.round((time - day.start) / TICK) % text.timeEvery === 0;
        // With the hours close together, only the labelled lines are drawn.
        if (timeScale < 1 && !labelled && !midnight) return null;
        return (
          <g key={time}>
            <line
              className={midnight ? 'plotGridLine plotDayEdge' : 'plotGridLine'}
              x1={px}
              x2={px}
              y1={PLOT_TOP}
              y2={plotBottom}
            />
            {labelled && (
              <text
                className="plotAxisLabel"
                x={px}
                y={text.timeBaseline}
                style={{ fontSize: text.size }}
              >
                {clock}
                <tspan
                  className="plotSmall"
                  dx={UNIT_GAP}
                  style={{ fontSize: text.small }}
                >
                  {period}
                </tspan>
              </text>
            )}
          </g>
        );
      })}

      {!props.message && (
        <g clipPath="url(#plotArea)">
          <path
            className="plotLine"
            d={path}
            stroke={settings.color}
            strokeWidth={settings.width}
            vectorEffect="non-scaling-stroke"
          />
          {points.map(
            ([px, py], i) =>
              (points.length <= MAX_DOTS || i === points.length - 1) && (
                <circle
                  key={readings[i].time}
                  cx={px}
                  cy={py}
                  r={dotRadius}
                  fill={settings.color}
                />
              )
          )}
        </g>
      )}

      {props.message && (
        <text
          className="plotMessage"
          x={(PLOT_LEFT + plotRight) / 2}
          y={(PLOT_TOP + plotBottom) / 2}
          style={{ fontSize: text.message }}
        >
          {wrapMessage(props.message, text.message).map((line, i, lines) => (
            <tspan
              key={i}
              x={(PLOT_LEFT + plotRight) / 2}
              // 1.2em apart, centred on the middle as a block.
              dy={i === 0 ? `${-0.6 * (lines.length - 1)}em` : '1.2em'}
            >
              {line}
            </tspan>
          ))}
        </text>
      )}
    </svg>
  );
};

export default PlotChart;
