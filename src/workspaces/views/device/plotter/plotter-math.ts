// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Live Serial Plotter Types, Constants, Math, Bounds, Cursor & Formatting Helpers (100% DOM-Free)
import type { SerialPlotSample } from '../../../../services';

export type PlotAnalysisMode = 'time' | 'fft';
export type PlotTimebaseId = '2s' | '5s' | '10s' | '30s' | '60s' | 'samples300';

export interface PlotTimebaseOption {
  readonly id: PlotTimebaseId;
  readonly windowMs: number | null;
  readonly sampleCount: number | null;
  readonly majorStepSec: number;
  readonly minorStepSec: number;
  readonly isEcgGrid?: boolean;
}

export const PLOT_TIMEBASE_OPTIONS: ReadonlyArray<PlotTimebaseOption> = [
  { id: '2s',         windowMs: 2000,  sampleCount: null, majorStepSec: 0.5, minorStepSec: 0.2, isEcgGrid: true },
  { id: '5s',         windowMs: 5000,  sampleCount: null, majorStepSec: 1.0, minorStepSec: 0.2, isEcgGrid: true },
  { id: '10s',        windowMs: 10000, sampleCount: null, majorStepSec: 2.0, minorStepSec: 1.0 },
  { id: '30s',        windowMs: 30000, sampleCount: null, majorStepSec: 5.0, minorStepSec: 5.0 },
  { id: '60s',        windowMs: 60000, sampleCount: null, majorStepSec: 10.0, minorStepSec: 10.0 },
  { id: 'samples300', windowMs: null,  sampleCount: 300,  majorStepSec: 0,   minorStepSec: 0 }
];

export const PLOT_PALETTE_DARK: ReadonlyArray<string> = [
  '#38bdf8', // sky
  '#fb923c', // orange
  '#4ade80', // green
  '#c084fc', // purple
  '#f472b6', // pink
  '#facc15', // yellow
  '#2dd4bf', // teal
  '#f87171'  // red
];

export const PLOT_PALETTE_LIGHT: ReadonlyArray<string> = [
  '#0284c7', // sky-600
  '#ea580c', // orange-600
  '#16a34a', // green-600
  '#9333ea', // purple-600
  '#db2777', // pink-600
  '#b45309', // amber-700
  '#0d9488', // teal-600
  '#dc2626'  // red-600
];

export interface PlotYBounds {
  min: number;
  max: number;
}

export interface PlotScaleConfig {
  autoScale: boolean;
  fixedMin: number | null;
  fixedMax: number | null;
}

export interface PlotCursorMeasurement {
  dtMs: number;
  freqHz: number;
  bpm: number | null;
  dy: number | null;
  channel: string | null;
}

export interface PlotterTranslator {
  (key: string, params?: Record<string, unknown> | null): string;
}

export interface ActiveMeasureSelection {
  x1Ratio: number;
  x2Ratio: number;
}

export interface PlotCanvasPadding {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const PLOT_CANVAS_PAD: PlotCanvasPadding = {
  top: 14,
  right: 16,
  bottom: 26,
  left: 54
};

export interface PlotterThemeColors {
  bgCol: string;
  gridCol: string;
  minorGridCol: string;
  axisCol: string;
  textCol: string;
  titleCol: string;
}

export function getPlotterThemeColors(light: boolean): PlotterThemeColors {
  return {
    bgCol: light ? '#ffffff' : '#070d19',
    gridCol: light ? '#e2e8f0' : '#1e293b',
    minorGridCol: light ? '#f1f5f9' : '#111b2e',
    axisCol: light ? '#94a3b8' : '#475569',
    textCol: light ? '#334155' : '#94a3b8',
    titleCol: light ? '#0f172a' : '#f1f5f9'
  };
}

export interface PlotterRuntimeState {
  analysisMode: PlotAnalysisMode;
  timebaseId: PlotTimebaseId;
  scaleConfig: PlotScaleConfig;
  smoothedBounds: PlotYBounds | null;
  readonly hiddenChannels: Set<string>;
  fftSelectedChannel: string | null;
  latestSamples: ReadonlyArray<SerialPlotSample>;
  latestChannels: ReadonlyArray<string>;
  hoverLocalX: number | null;
  draggingMeasure: boolean;
  dragStartX: number;
  activeMeasure: ActiveMeasureSelection | null;
}

export function createInitialPlotterState(): PlotterRuntimeState {
  return {
    analysisMode: 'time',
    timebaseId: '5s',
    scaleConfig: {
      autoScale: true,
      fixedMin: 0,
      fixedMax: 1024
    },
    smoothedBounds: null,
    hiddenChannels: new Set<string>(),
    fftSelectedChannel: null,
    latestSamples: [],
    latestChannels: [],
    hoverLocalX: null,
    draggingMeasure: false,
    dragStartX: 0,
    activeMeasure: null
  };
}

export function resolveActiveFftChannel(state: Pick<PlotterRuntimeState, 'latestChannels' | 'hiddenChannels' | 'fftSelectedChannel'>): string | null {
  if (!state.latestChannels.length) return null;
  if (state.fftSelectedChannel && state.latestChannels.includes(state.fftSelectedChannel)) {
    return state.fftSelectedChannel;
  }
  const firstVis = state.latestChannels.find((c) => !state.hiddenChannels.has(c));
  return firstVis || state.latestChannels[0];
}

export function getPlotChannelColor(channelIndex: number, light: boolean): string {
  const palette = light ? PLOT_PALETTE_LIGHT : PLOT_PALETTE_DARK;
  const idx = ((channelIndex % palette.length) + palette.length) % palette.length;
  return palette[idx];
}

export function getTimebaseSpec(id: PlotTimebaseId): PlotTimebaseOption {
  return PLOT_TIMEBASE_OPTIONS.find((o) => o.id === id) || PLOT_TIMEBASE_OPTIONS[1];
}

/**
 * Pure Y-axis range calculator supporting both manual fixed bounds and damped auto-scale
 * with comfortable headroom so signals never clip at the top or bottom border.
 */
export function computePlotYBounds(
  samples: ReadonlyArray<SerialPlotSample>,
  visibleChannels: ReadonlyArray<string>,
  config: PlotScaleConfig,
  previousBounds: PlotYBounds | null = null
): PlotYBounds {
  if (!config.autoScale && config.fixedMin !== null && config.fixedMax !== null) {
    if (Number.isFinite(config.fixedMin) && Number.isFinite(config.fixedMax) && config.fixedMax > config.fixedMin) {
      return { min: config.fixedMin, max: config.fixedMax };
    }
  }

  let dataMin = Infinity;
  let dataMax = -Infinity;
  for (const s of samples) {
    for (const ch of visibleChannels) {
      const v = s.channels[ch];
      if (typeof v === 'number' && Number.isFinite(v)) {
        if (v < dataMin) dataMin = v;
        if (v > dataMax) dataMax = v;
      }
    }
  }

  if (!Number.isFinite(dataMin) || !Number.isFinite(dataMax)) {
    return { min: 0, max: 100 };
  }

  let span = dataMax - dataMin;
  if (span < 1e-6) {
    const pad = Math.max(1, Math.abs(dataMax) * 0.1);
    dataMin -= pad;
    dataMax += pad;
    span = dataMax - dataMin;
  } else {
    const pad = span * 0.1;
    dataMin -= pad;
    dataMax += pad;
  }

  if (previousBounds && Number.isFinite(previousBounds.min) && Number.isFinite(previousBounds.max)) {
    const nextMin = dataMin < previousBounds.min
      ? dataMin
      : previousBounds.min + (dataMin - previousBounds.min) * 0.18;
    const nextMax = dataMax > previousBounds.max
      ? dataMax
      : previousBounds.max + (dataMax - previousBounds.max) * 0.18;
    if (nextMax > nextMin + 1e-6) {
      return { min: nextMin, max: nextMax };
    }
  }

  return { min: dataMin, max: dataMax };
}

/** Maps a pointer X coordinate inside the plot area to the nearest sample index (Sample-count mode). */
export function resolveHoverSampleIndex(
  pointerX: number,
  plotLeft: number,
  plotWidth: number,
  sampleCount: number
): number {
  if (sampleCount <= 0 || plotWidth <= 0) return -1;
  if (pointerX < plotLeft || pointerX > plotLeft + plotWidth) return -1;
  if (sampleCount === 1) return 0;
  const ratio = Math.max(0, Math.min(1, (pointerX - plotLeft) / plotWidth));
  return Math.round(ratio * (sampleCount - 1));
}

/** Finds the sample index whose timestamp is closest to a target timestamp (Timebase mode). */
export function findNearestSampleIndexByTime(timesMs: ReadonlyArray<number>, targetMs: number): number {
  const n = timesMs.length;
  if (n === 0) return -1;
  if (n === 1) return 0;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timesMs[mid] < targetMs) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(timesMs[lo - 1] - targetMs) < Math.abs(timesMs[lo] - targetMs)) {
    return lo - 1;
  }
  return lo;
}

/** Pure 2-point delta-time / frequency / BPM / delta-Y calculator for the canvas measurement cursor. */
export function computeCursorMeasurement(
  t1Ms: number,
  t2Ms: number,
  y1: number | null = null,
  y2: number | null = null,
  channel: string | null = null
): PlotCursorMeasurement | null {
  const dtMs = Math.abs(t2Ms - t1Ms);
  if (!Number.isFinite(dtMs) || dtMs <= 0.5) return null;
  const freqHz = 1000 / dtMs;
  const bpm = freqHz >= 0.35 && freqHz <= 4.5 ? Math.round(freqHz * 60) : null;
  const dy = (y1 !== null && y2 !== null && Number.isFinite(y1) && Number.isFinite(y2))
    ? (t2Ms >= t1Ms ? y2 - y1 : y1 - y2)
    : null;
  return { dtMs, freqHz, bpm, dy, channel };
}

export function formatAxisTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(0);
  if (abs >= 100) return value.toFixed(1);
  if (abs >= 10) return value.toFixed(1);
  if (abs >= 1) return value.toFixed(2);
  if (abs === 0) return '0';
  return value.toFixed(2);
}

export function formatRelSec(sec: number): string {
  if (Math.abs(sec) < 0.005) return '0s';
  if (Math.abs(sec - Math.round(sec)) < 0.01) return `${Math.round(sec)}s`;
  return `${sec.toFixed(1)}s`;
}

export function formatDeltaMs(dtMs: number): string {
  if (dtMs >= 1000) return `${(dtMs / 1000).toFixed(2)} s`;
  return `${Math.round(dtMs)} ms`;
}
