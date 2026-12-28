// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Canvas 2D Radix-2 FFT Spectrum Renderer (Nyquist Metadata, 50 Hz Reference, Peak & Hover Crosshair)
import { isLightTheme } from '../../../../store/ui-session';
import { computeChannelSpectrum } from '../../../../services';
import {
  PLOT_CANVAS_PAD,
  formatAxisTick,
  getPlotChannelColor,
  getPlotterThemeColors,
  resolveActiveFftChannel,
  type PlotterRuntimeState,
  type PlotterTranslator
} from './plotter-math';

export function drawFftSpectrum(
  ctx: CanvasRenderingContext2D,
  cssW: number,
  cssH: number,
  state: PlotterRuntimeState,
  t: PlotterTranslator,
  exportTitle?: string
): void {
  const light = isLightTheme();
  const { bgCol, gridCol, axisCol, textCol, titleCol } = getPlotterThemeColors(light);

  ctx.fillStyle = bgCol;
  ctx.fillRect(0, 0, cssW, cssH);

  const extraTop = exportTitle ? 26 : 0;
  const plotLeft = PLOT_CANVAS_PAD.left;
  const plotTop = PLOT_CANVAS_PAD.top + 18 + extraTop; // space for honest fs/Nyquist metadata strip
  const plotW = Math.max(10, cssW - PLOT_CANVAS_PAD.left - PLOT_CANVAS_PAD.right);
  const plotH = Math.max(10, cssH - plotTop - PLOT_CANVAS_PAD.bottom);

  const activeCh = resolveActiveFftChannel(state);
  if (!activeCh) return;

  const chIdx = Math.max(0, state.latestChannels.indexOf(activeCh));
  const chColor = getPlotChannelColor(chIdx, light);
  const spec = computeChannelSpectrum(state.latestSamples, activeCh, 1024);

  if (exportTitle) {
    ctx.fillStyle = titleCol;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${exportTitle} — FFT (${activeCh})`, plotLeft, 15);
  }

  // Honest FFT metadata strip at top of canvas (sample rate, Nyquist, N, Hann, jitter note)
  ctx.font = '600 10px Consolas, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  if (!spec.ok) {
    ctx.fillStyle = textCol;
    ctx.fillText(t('dev.fftNeedSamples', { min: 32, cur: state.latestSamples.length }), plotLeft, plotTop - 9);
    ctx.strokeStyle = axisCol;
    ctx.strokeRect(plotLeft + 0.5, plotTop + 0.5, plotW - 1, plotH - 1);
    return;
  }

  const metaStr = `fs ≈ ${spec.sampleRateHz.toFixed(1)} Hz · Nyquist ${spec.nyquistHz.toFixed(1)} Hz · N=${spec.fftSize} · Hann${spec.usesHardwareClock ? ' · HW' : ''}`;
  ctx.fillStyle = textCol;
  ctx.fillText(metaStr, plotLeft, plotTop - 9);

  if (spec.highJitter) {
    ctx.fillStyle = light ? '#b45309' : '#fbbf24';
    ctx.textAlign = 'right';
    ctx.fillText(`⚠ ${t('dev.fftJitterWarn')}`, plotLeft + plotW, plotTop - 9);
  }

  const maxFreq = Math.max(1e-3, spec.nyquistHz);
  let maxMag = 0;
  for (const b of spec.bins) {
    if (b.magnitude > maxMag) maxMag = b.magnitude;
  }
  const yMax = Math.max(1e-3, maxMag * 1.18);

  const toX = (fHz: number): number => plotLeft + (fHz / maxFreq) * plotW;
  const toY = (mag: number): number => plotTop + plotH - (mag / yMax) * plotH;

  // 1. Grid lines (Y magnitude & X frequency)
  ctx.lineWidth = 1;
  ctx.font = '600 10px Consolas, monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const y = Math.round(plotTop + frac * plotH) + 0.5;
    const val = yMax * (1 - frac);
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(plotLeft, y);
    ctx.lineTo(plotLeft + plotW, y);
    ctx.stroke();
    ctx.fillStyle = textCol;
    ctx.fillText(formatAxisTick(val), plotLeft - 7, y);
  }

  const xTicks = 5;
  ctx.textBaseline = 'top';
  for (let i = 0; i <= xTicks; i++) {
    const frac = i / xTicks;
    const x = Math.round(plotLeft + frac * plotW) + 0.5;
    const f = frac * maxFreq;
    ctx.strokeStyle = gridCol;
    ctx.beginPath();
    ctx.moveTo(x, plotTop);
    ctx.lineTo(x, plotTop + plotH);
    ctx.stroke();

    ctx.fillStyle = textCol;
    ctx.textAlign = i === 0 ? 'left' : (i === xTicks ? 'right' : 'center');
    ctx.fillText(`${f >= 10 ? f.toFixed(0) : f.toFixed(1)} Hz`, x, plotTop + plotH + 6);
  }

  // 2. 50 Hz European mains-hum reference line whenever Nyquist >= 55 Hz
  if (maxFreq >= 55) {
    const x50 = Math.round(toX(50)) + 0.5;
    ctx.strokeStyle = light ? '#d97706' : '#f59e0b';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x50, plotTop);
    ctx.lineTo(x50, plotTop + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = light ? '#b45309' : '#fbbf24';
    ctx.font = '700 9.5px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText('50 Hz', Math.min(plotLeft + plotW - 34, x50 + 4), plotTop + 4);
  }

  // 3. Plot border
  ctx.strokeStyle = axisCol;
  ctx.lineWidth = 1;
  ctx.strokeRect(plotLeft + 0.5, plotTop + 0.5, plotW - 1, plotH - 1);

  // 4. Spectrum area fill + curve stroke
  if (spec.bins.length > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotLeft, plotTop, plotW, plotH);
    ctx.clip();

    ctx.beginPath();
    ctx.moveTo(toX(spec.bins[0].freqHz), plotTop + plotH);
    for (const b of spec.bins) {
      ctx.lineTo(toX(b.freqHz), toY(b.magnitude));
    }
    ctx.lineTo(toX(spec.bins[spec.bins.length - 1].freqHz), plotTop + plotH);
    ctx.closePath();
    ctx.fillStyle = light ? 'rgba(2, 132, 199, 0.14)' : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();

    ctx.beginPath();
    spec.bins.forEach((b, i) => {
      const x = toX(b.freqHz);
      const y = toY(b.magnitude);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = chColor;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // 5. Automatic strongest Peak marker
  if (spec.peak) {
    const px = toX(spec.peak.freqHz);
    const py = toY(spec.peak.magnitude);
    ctx.fillStyle = chColor;
    ctx.beginPath();
    ctx.arc(px, py, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = bgCol;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const fStr = spec.peak.freqHz >= 10 ? spec.peak.freqHz.toFixed(1) : spec.peak.freqHz.toFixed(2);
    const peakLbl = spec.peak.bpm !== null
      ? `Peak: ${fStr} Hz (${spec.peak.bpm} BPM)`
      : `Peak: ${fStr} Hz`;

    ctx.font = '700 10.5px Consolas, monospace';
    const pw = Math.ceil(ctx.measureText(peakLbl).width) + 14;
    const ph = 20;
    const bx = Math.max(plotLeft + 4, Math.min(plotLeft + plotW - pw - 4, px - pw / 2));
    const by = Math.max(plotTop + 4, py - ph - 8);

    ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = chColor;
    ctx.lineWidth = 1.1;
    ctx.fillRect(bx, by, pw, ph);
    ctx.strokeRect(bx, by, pw, ph);

    ctx.fillStyle = titleCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(peakLbl, bx + pw / 2, by + ph / 2);
  }

  // 6. Interactive FFT hover crosshair
  if (!exportTitle && state.hoverLocalX !== null && state.hoverLocalX >= plotLeft && state.hoverLocalX <= plotLeft + plotW && spec.bins.length > 0) {
    const ratio = (state.hoverLocalX - plotLeft) / plotW;
    const targetFreq = ratio * maxFreq;
    let bestBin = spec.bins[0];
    let bestDist = Infinity;
    for (const b of spec.bins) {
      const d = Math.abs(b.freqHz - targetFreq);
      if (d < bestDist) {
        bestDist = d;
        bestBin = b;
      }
    }
    const hx = toX(bestBin.freqHz);
    const hy = toY(bestBin.magnitude);

    ctx.strokeStyle = axisCol;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hx, plotTop);
    ctx.lineTo(hx, plotTop + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = chColor;
    ctx.beginPath();
    ctx.arc(hx, hy, 4, 0, Math.PI * 2);
    ctx.fill();

    const bpmTxt = bestBin.freqHz >= 0.4 && bestBin.freqHz <= 4.0 ? ` (${Math.round(bestBin.freqHz * 60)} BPM)` : '';
    const line1 = `${bestBin.freqHz >= 10 ? bestBin.freqHz.toFixed(1) : bestBin.freqHz.toFixed(2)} Hz${bpmTxt}`;
    const line2 = `Amp: ${formatAxisTick(bestBin.magnitude)}`;
    ctx.font = '600 10.5px Consolas, monospace';
    const boxW = Math.ceil(Math.max(ctx.measureText(line1).width, ctx.measureText(line2).width)) + 16;
    const boxH = 38;
    const boxX = hx + 12 + boxW <= plotLeft + plotW ? hx + 12 : Math.max(plotLeft + 4, hx - boxW - 12);
    const boxY = plotTop + 28;

    ctx.fillStyle = light ? 'rgba(255, 255, 255, 0.94)' : 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = axisCol;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = titleCol;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(line1, boxX + 8, boxY + 6);
    ctx.fillStyle = textCol;
    ctx.fillText(line2, boxX + 8, boxY + 21);
  }
}
