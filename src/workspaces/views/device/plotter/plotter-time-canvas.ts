// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Time-Domain Renderer (ECG Timebase, 2-Point Δt/BPM Cursor, Hover Crosshair & PNG Header)
import { isLightTheme } from '../../../../store/ui-session';
import {
  formatTimestampMs,
  sliceSamplesByTimeWindow,
  type SerialPlotSample
} from '../../../../services';
import {
  PLOT_CANVAS_PAD,
  computeCursorMeasurement,
  computePlotYBounds,
  findNearestSampleIndexByTime,
  formatAxisTick,
  formatDeltaMs,
  formatRelSec,
  getPlotChannelColor,
  getPlotterThemeColors,
  getTimebaseSpec,
  resolveHoverSampleIndex,
  type PlotterRuntimeState
} from './plotter-math';

export function drawTimeDomain(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  state: PlotterRuntimeState,
  exportTitle?: string
): void {
  const light = isLightTheme();
  const { bgCol, gridCol, minorGridCol, axisCol, textCol, titleCol } = getPlotterThemeColors(light);

  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, cssW, cssH);

  const extraTop = exportTitle ? 26 : 0;
  const plotLeft = PLOT_CANVAS_PAD.left;
  const plotTop = PLOT_CANVAS_PAD.top + extraTop;
  const plotW = Math.max(10, cssW - PLOT_CANVAS_PAD.left - PLOT_CANVAS_PAD.right);
  const plotH = Math.max(10, cssH - plotTop - PLOT_CANVAS_PAD.bottom);

  if (exportTitle) {
    ctx.fillStyle = titleCol;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(exportTitle, plotLeft, 15);
  }

  const tb = getTimebaseSpec(state.timebaseId);
  const isTimeMode = tb.windowMs !== null;
  let slice: ReadonlyArray<SerialPlotSample>;
  let sliceTimes: number[] = [];
  let tStartMs = 0;
  let tEndMs = 1;

  if (isTimeMode && tb.windowMs !== null) {
    const sliced = sliceSamplesByTimeWindow(state.latestSamples, tb.windowMs);
    slice = sliced.samples;
    sliceTimes = sliced.timesMs;
    tStartMs = sliced.tStartMs;
    tEndMs = sliced.tEndMs;
  } else {
    const lim = tb.sampleCount || 300;
    slice = state.latestSamples.length > lim
      ? state.latestSamples.slice(state.latestSamples.length - lim)
      : state.latestSamples;
    sliceTimes = slice.map((s) => s.hwTimestampMs ?? s.timestampMs);
    tStartMs = sliceTimes.length ? sliceTimes[0] : 0;
    tEndMs = sliceTimes.length ? sliceTimes[sliceTimes.length - 1] : 1;
  }

  const visibleChannels = state.latestChannels.filter((c) => !state.hiddenChannels.has(c));
  const bounds = computePlotYBounds(
    slice,
    visibleChannels,
    state.scaleConfig,
    state.scaleConfig.autoScale ? state.smoothedBounds : null
  );
  if (state.scaleConfig.autoScale) {
    state.smoothedBounds = bounds;
  }

  const ySpan = Math.max(1e-6, bounds.max - bounds.min);
  const toY = (v: number): number => plotTop + plotH - ((v - bounds.min) / ySpan) * plotH;
  const timeSpanMs = Math.max(1, tEndMs - tStartMs);
  const toXForIndex = (idx: number): number => {
    if (isTimeMode && tb.windowMs !== null) {
      const frac = (sliceTimes[idx] - tStartMs) / tb.windowMs;
      return plotLeft + frac * plotW;
    }
    return slice.length <= 1 ? plotLeft + plotW : plotLeft + (idx / (slice.length - 1)) * plotW;
  };

  // 1. Vertical time grid (with 200 ms ECG sub-grid on 2s & 5s windows!)
  ctx.lineWidth = 1;
  if (isTimeMode && tb.windowMs !== null) {
    const windowSec = tb.windowMs / 1000;
    if (tb.minorStepSec > 0 && tb.minorStepSec < tb.majorStepSec) {
      ctx.strokeStyle = minorGridCol;
      const minorCount = Math.round(windowSec / tb.minorStepSec);
      for (let m = 1; m < minorCount; m++) {
        const secFromRight = m * tb.minorStepSec;
        const x = Math.round(plotLeft + plotW - (secFromRight / windowSec) * plotW) + 0.5;
        if (x > plotLeft && x < plotLeft + plotW) {
          ctx.beginPath();
          ctx.moveTo(x, plotTop);
          ctx.lineTo(x, plotTop + plotH);
          ctx.stroke();
        }
      }
    }

    ctx.font = '600 10px Consolas, monospace';
    ctx.textBaseline = 'top';
    const majorCount = Math.round(windowSec / tb.majorStepSec);
    for (let m = 0; m <= majorCount; m++) {
      const secFromRight = m * tb.majorStepSec;
      const x = Math.round(plotLeft + plotW - (secFromRight / windowSec) * plotW) + 0.5;
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotTop + plotH);
      ctx.stroke();

      ctx.fillStyle = textCol;
      ctx.textAlign = m === 0 ? 'right' : (m === majorCount ? 'left' : 'center');
      ctx.fillText(formatRelSec(-secFromRight), x, plotTop + plotH + 6);
    }
  } else {
    for (let i = 0; i <= 5; i++) {
      const x = Math.round(plotLeft + (i / 5) * plotW) + 0.5;
      ctx.strokeStyle = gridCol;
      ctx.beginPath();
      ctx.moveTo(x, plotTop);
      ctx.lineTo(x, plotTop + plotH);
      ctx.stroke();
    }
    if (slice.length > 0) {
      ctx.fillStyle = textCol;
      ctx.font = '600 10px Consolas, monospace';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText(formatTimestampMs(slice[0].timestampMs), plotLeft, plotTop + plotH + 6);
      ctx.textAlign = 'right';
      ctx.fillText(formatTimestampMs(slice[slice.length - 1].timestampMs), plotLeft + plotW, plotTop + plotH + 6);
    }
  }

  // 2. Horizontal grid lines & Y-axis labels
  const yTicks = 5;
  ctx.font = '600 10px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= yTicks; i++) {
    const frac = i / yTicks;
    const y = Math.round(plotTop + frac * plotH) + 0.5;
    const val = bounds.max - frac * ySpan;
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotLeft + plotW, y);
    ctx.stroke();

    ctx.fillStyle = textCol;
    ctx.fillText(formatAxisTick(val), plotLeft - 7, y);
  }

  // 3. Zero baseline highlight when 0 is visible
  if (bounds.min < 0 && bounds.max > 0) {
    const y0 = Math.round(toY(0)) + 0.5;
    ctx.strokeStyle = axisCol;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(plotLeft, y0);
    ctx.lineTo(plotLeft + plotW, y0);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 4. Plot frame border
  ctx.strokeStyle = axisCol;
  ctx.strokeRect(plotLeft + 0.5, plotTop + 0.5, plotW - 1, plotH - 1);

  // 5. Draw each visible channel curve
  if (slice.length > 0 && visibleChannels.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeft, plotTop, plotW, plotH);
    ctx.clip();

    for (let chIdx = 0; chIdx < state.latestChannels.length; chIdx++) {
      const ch = state.latestChannels[chIdx];
      if (state.hiddenChannels.has(ch)) continue;
      const color = getPlotChannelColor(chIdx, light);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();

      let started = false;
      for (let i = 0; i < slice.length; i++) {
        const val = slice[i].channels[ch];
        if (typeof val !== 'number' || !Number.isFinite(val)) {
          started = false;
          continue;
        }
        const x = toXForIndex(i);
        const y = toY(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // 6. 2-Point Measurement Cursor band (click-and-drag Δt / Hz / BPM / Δy!)
    if (state.activeMeasure) {
      const rA = Math.min(state.activeMeasure.x1Ratio, state.activeMeasure.x2Ratio);
      const rB = Math.max(state.activeMeasure.x1Ratio, state.activeMeasure.x2Ratio);
      const mx1 = plotLeft + rA * plotW;
      const mx2 = plotLeft + rB * plotW;

      ctx.fillStyle = light ? 'rgba(2, 132, 199, 0.14)' : 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(mx1, plotTop, Math.max(1, mx2 - mx1), plotH);

      ctx.strokeStyle = light ? '#0284c7' : '#38bdf8';
      ctx.lineWidth = 1.4;
      for (const mx of [mx1, mx2]) {
        ctx.beginPath();
        ctx.moveTo(Math.round(mx) + 0.5, plotTop);
        ctx.lineTo(Math.round(mx) + 0.5, plotTop + plotH);
        ctx.stroke();
      }

      const tA = isTimeMode && tb.windowMs !== null
        ? tStartMs + rA * tb.windowMs
        : tStartMs + rA * timeSpanMs;
      const tB = isTimeMode && tb.windowMs !== null
        ? tStartMs + rB * tb.windowMs
        : tStartMs + rB * timeSpanMs;
      const idxA = findNearestSampleIndexByTime(sliceTimes, tA);
      const idxB = findNearestSampleIndexByTime(sliceTimes, tB);
      const primaryCh = visibleChannels[0] || null;
      const yA = primaryCh && idxA >= 0 ? (slice[idxA].channels[primaryCh] ?? null) : null;
      const yB = primaryCh && idxB >= 0 ? (slice[idxB].channels[primaryCh] ?? null) : null;
      const meas = computeCursorMeasurement(tA, tB, yA, yB, primaryCh);

      if (meas) {
        const parts = [
          `Δt ${formatDeltaMs(meas.dtMs)}`,
          `${meas.freqHz >= 10 ? meas.freqHz.toFixed(1) : meas.freqHz.toFixed(2)} Hz`
        ];
        if (meas.bpm !== null) parts.push(`${meas.bpm} BPM`);
        if (meas.dy !== null) {
          const sign = meas.dy >= 0 ? '+' : '';
          parts.push(`Δy ${sign}${formatAxisTick(meas.dy)}`);
        }
        const badgeTxt = parts.join(' · ');
        ctx.font = '700 10.5px Consolas, monospace';
        const tw = ctx.measureText(badgeTxt).width;
        const bw = Math.ceil(tw) + 16;
        const bh = 22;
        const midX = (mx1 + mx2) / 2;
        const bx = Math.max(plotLeft + 6, Math.min(plotLeft + plotW - bw - 6, midX - bw / 2));
        const by = plotTop + 8;

        ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.96)' : 'rgba(15, 23, 42, 0.95)';
        ctx.strokeStyle = light ? '#0284c7' : '#38bdf8';
        ctx.lineWidth = 1.2;
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeRect(bx, by, bw, bh);

        ctx.fillStyle = light ? '#0369a1' : '#7dd3fc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeTxt, bx + bw / 2, by + bh / 2);
      }
    }
    ctx.restore();

    // 7. Interactive hover crosshair (hidden while dragging a measurement or exporting PNG)
    if (!exportTitle && !state.draggingMeasure && state.hoverLocalX !== null && state.hoverLocalX >= plotLeft && state.hoverLocalX <= plotLeft + plotW) {
      let idx = -1;
      if (isTimeMode && tb.windowMs !== null) {
        const ratio = (state.hoverLocalX - plotLeft) / plotW;
        const targetT = tStartMs + ratio * tb.windowMs;
        idx = findNearestSampleIndexByTime(sliceTimes, targetT);
      } else {
        idx = resolveHoverSampleIndex(state.hoverLocalX, plotLeft, plotW, slice.length);
      }

      if (idx >= 0 && idx < slice.length) {
        const sample = slice[idx];
        const hx = toXForIndex(idx);
        if (hx >= plotLeft && hx <= plotLeft + plotW) {
          ctx.strokeStyle = axisCol;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(hx, plotTop);
          ctx.lineTo(hx, plotTop + plotH);
          ctx.stroke();
          ctx.setLineDash([]);

          const rows: Array<{ label: string; color: string }> = [];
          for (let chIdx = 0; chIdx < state.latestChannels.length; chIdx++) {
            const ch = state.latestChannels[chIdx];
            if (state.hiddenChannels.has(ch)) continue;
            const val = sample.channels[ch];
            if (typeof val !== 'number' || !Number.isFinite(val)) continue;
            const color = getPlotChannelColor(chIdx, light);
            const hy = toY(val);
            if (hy >= plotTop && hy <= plotTop + plotH) {
              ctx.fillStyle = color;
              ctx.beginPath();
              ctx.arc(hx, hy, 4, 0, Math.PI * 2);
              ctx.fill();
              ctx.strokeStyle = bgCol;
              ctx.lineWidth = 1.5;
              ctx.stroke();
            }
            rows.push({ label: `${ch}: ${formatAxisTick(val)}`, color });
          }

          if (rows.length > 0) {
            const relSec = (sliceTimes[idx] - tEndMs) / 1000;
            const headLabel = isTimeMode ? `${relSec.toFixed(2)} s` : formatTimestampMs(sample.timestampMs);
            ctx.font = '600 10.5px Consolas, monospace';
            let maxW = ctx.measureText(headLabel).width;
            for (const r of rows) {
              const w = ctx.measureText(r.label).width + 14;
              if (w > maxW) maxW = w;
            }
            const boxW = Math.ceil(maxW) + 16;
            const boxH = 18 + rows.length * 15 + 6;
            const boxX = hx + 12 + boxW <= plotLeft + plotW ? hx + 12 : Math.max(plotLeft + 4, hx - boxW - 12);
            const boxY = state.activeMeasure ? plotTop + 36 : plotTop + 8;

            ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';
            ctx.strokeStyle = axisCol;
            ctx.lineWidth = 1;
            ctx.fillRect(boxX, boxY, boxW, boxH);
            ctx.strokeRect(boxX, boxY, boxW, boxH);

            ctx.fillStyle = textCol;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(headLabel, boxX + 8, boxY + 5);

            rows.forEach((r, rIdx) => {
              const ry = boxY + 21 + rIdx * 15;
              ctx.fillStyle = r.color;
              ctx.fillRect(boxX + 8, ry + 2, 7, 7);
              ctx.fillStyle = titleCol;
              ctx.fillText(r.label, boxX + 20, ry);
            });
          }
        }
      }
    }
  }

  // 8. Subtle ECG grid hint in bottom-left when 200 ms ECG grid is active
  if (isTimeMode && tb.isEcgGrid && slice.length > 0) {
    ctx.fillStyle = textCol;
    ctx.font = '600 9.5px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('200 ms/div', plotLeft + 6, plotTop + plotH - 5);
  }

  // 9. Static PNG legend header
  if (exportTitle && visibleChannels.length > 0) {
    let lx = plotLeft + plotW;
    ctx.font = '700 10.5px Consolas, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (let i = state.latestChannels.length - 1; i >= 0; i--) {
      const ch = state.latestChannels[i];
      if (state.hiddenChannels.has(ch)) continue;
      const col = getPlotChannelColor(i, light);
      const w = ctx.measureText(ch).width;
      ctx.fillStyle = titleCol;
      ctx.fillText(ch, lx, 15);
      ctx.fillStyle = col;
      ctx.fillRect(lx - w - 12, 11, 8, 8);
      lx -= w + 22;
    }
  }
}
