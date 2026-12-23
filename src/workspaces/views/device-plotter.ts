// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// HiDPI Canvas 2D Live Serial Plotter Orchestrator (ECG Timebase, 2-Point Δt/BPM Cursor, Opt-In Radix-2 FFT & PNG Export)
import { settingsStore } from '../../store/settings';
import type { SerialPlotSample } from '../../services';
import {
  createInitialPlotterState,
  getTimebaseSpec,
  resolveActiveFftChannel,
  type PlotAnalysisMode,
  type PlotScaleConfig,
  type PlotTimebaseId,
  type PlotterTranslator
} from './device/plotter/plotter-math';
import { drawTimeDomain } from './device/plotter/plotter-time-canvas';
import { drawFftSpectrum } from './device/plotter/plotter-fft-canvas';
import {
  mountPlotterDom,
  renderPlotterLegend,
  syncPlotterToolbarControls,
  updatePlotterRateBadge
} from './device/plotter/plotter-controls';
import { bindPlotterPointerEvents } from './device/plotter/plotter-gestures';

export {
  PLOT_PALETTE_DARK,
  PLOT_PALETTE_LIGHT,
  PLOT_TIMEBASE_OPTIONS,
  computeCursorMeasurement,
  computePlotYBounds,
  findNearestSampleIndexByTime,
  getPlotChannelColor,
  getTimebaseSpec,
  resolveHoverSampleIndex,
  type PlotAnalysisMode,
  type PlotCursorMeasurement,
  type PlotScaleConfig,
  type PlotTimebaseId,
  type PlotTimebaseOption,
  type PlotYBounds,
  type PlotterTranslator
} from './device/plotter/plotter-math';

export interface DevicePlotterController {
  update(samples: ReadonlyArray<SerialPlotSample>, channels: ReadonlyArray<string>): void;
  render(): void;
  setAnalysisMode(mode: PlotAnalysisMode): void;
  getAnalysisMode(): PlotAnalysisMode;
  setTimebase(tb: PlotTimebaseId): void;
  getTimebase(): PlotTimebaseId;
  setScaleConfig(partial: Partial<PlotScaleConfig>): void;
  getScaleConfig(): Readonly<PlotScaleConfig>;
  toggleChannel(channel: string): boolean;
  setFftChannel(channel: string): void;
  getFftChannel(): string | null;
  getHiddenChannels(): ReadonlySet<string>;
  clearMeasurement(): void;
  exportPngDataUrl(title?: string): string | null;
  resetBounds(): void;
  destroy(): void;
}

export function createDevicePlotter(
  container: HTMLElement,
  t: PlotterTranslator,
  onExportPng?: (dataUrl: string) => void
): DevicePlotterController {
  const state = createInitialPlotterState();
  let resizeObserver: ResizeObserver | null = null;
  let settingsUnsub: (() => void) | null = null;

  const refs = mountPlotterDom(container, t);

  const syncToolbar = (): void => syncPlotterToolbarControls(container, refs, state);
  const updateRate = (): void => updatePlotterRateBadge(refs.rateBadge, state.latestSamples);
  const renderLegend = (): void => renderPlotterLegend(refs.legendEl, state, t, {
    onSelectFftChannel: (ch) => controller.setFftChannel(ch),
    onToggleChannel: (ch) => { controller.toggleChannel(ch); }
  });

  function renderCanvas(): void {
    const hasData = state.latestSamples.length > 0 && state.latestChannels.length > 0;
    if (refs.emptyOverlay) {
      refs.emptyOverlay.classList.toggle('hidden', hasData);
    }
    if (refs.pngBtn) {
      refs.pngBtn.disabled = !hasData;
    }
    if (!refs.canvas || !refs.canvasWrap) return;

    const rect = refs.canvasWrap.getBoundingClientRect();
    const cssW = Math.max(120, Math.floor(rect.width || refs.canvasWrap.clientWidth || 480));
    const cssH = Math.max(140, Math.floor(rect.height || refs.canvasWrap.clientHeight || 260));
    const dpr = typeof window !== 'undefined' ? Math.max(1, Math.min(2, window.devicePixelRatio || 1)) : 1;

    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (refs.canvas.width !== targetW || refs.canvas.height !== targetH) {
      refs.canvas.width = targetW;
      refs.canvas.height = targetH;
    }

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = refs.canvas.getContext('2d');
    } catch (_) {
      ctx = null;
    }
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state.analysisMode === 'fft') {
      drawFftSpectrum(ctx, cssW, cssH, state, t);
    } else {
      drawTimeDomain(ctx, cssW, cssH, state);
    }
    ctx.restore();
  }

  // Event bindings
  container.querySelectorAll<HTMLButtonElement>('[data-plot-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.plotMode;
      if (m === 'time' || m === 'fft') {
        controller.setAnalysisMode(m);
      }
    });
  });

  refs.timebaseSel?.addEventListener('change', () => {
    const val = refs.timebaseSel!.value as PlotTimebaseId;
    controller.setTimebase(val);
  });

  refs.autoBtn?.addEventListener('click', () => {
    controller.setScaleConfig({ autoScale: !state.scaleConfig.autoScale });
  });

  const applyFixedInputs = (): void => {
    const minVal = parseFloat(refs.yMinInp?.value || '');
    const maxVal = parseFloat(refs.yMaxInp?.value || '');
    if (Number.isFinite(minVal) && Number.isFinite(maxVal) && maxVal > minVal) {
      state.scaleConfig = { ...state.scaleConfig, fixedMin: minVal, fixedMax: maxVal };
      renderCanvas();
    }
  };
  refs.yMinInp?.addEventListener('input', applyFixedInputs);
  refs.yMaxInp?.addEventListener('input', applyFixedInputs);

  refs.pngBtn?.addEventListener('click', () => {
    const url = controller.exportPngDataUrl('K-Comp Telemetry');
    if (url && onExportPng) onExportPng(url);
  });

  bindPlotterPointerEvents(refs.canvas, state, renderCanvas);

  if (typeof ResizeObserver !== 'undefined' && refs.canvasWrap) {
    resizeObserver = new ResizeObserver(() => {
      renderCanvas();
    });
    resizeObserver.observe(refs.canvasWrap);
  }

  const controller: DevicePlotterController = {
    update(samples: ReadonlyArray<SerialPlotSample>, channels: ReadonlyArray<string>): void {
      state.latestSamples = samples;
      state.latestChannels = channels;
      updateRate();
      renderLegend();
      renderCanvas();
    },

    render(): void {
      syncToolbar();
      updateRate();
      renderLegend();
      renderCanvas();
    },

    setAnalysisMode(mode: PlotAnalysisMode): void {
      state.analysisMode = mode;
      state.draggingMeasure = false;
      state.activeMeasure = null;
      syncToolbar();
      renderLegend();
      renderCanvas();
    },

    getAnalysisMode(): PlotAnalysisMode {
      return state.analysisMode;
    },

    setTimebase(tb: PlotTimebaseId): void {
      state.timebaseId = getTimebaseSpec(tb).id;
      state.smoothedBounds = null;
      state.activeMeasure = null;
      syncToolbar();
      renderCanvas();
    },

    getTimebase(): PlotTimebaseId {
      return state.timebaseId;
    },

    setScaleConfig(partial: Partial<PlotScaleConfig>): void {
      state.scaleConfig = { ...state.scaleConfig, ...partial };
      if (state.scaleConfig.autoScale) {
        state.smoothedBounds = null;
      }
      syncToolbar();
      renderCanvas();
    },

    getScaleConfig(): Readonly<PlotScaleConfig> {
      return { ...state.scaleConfig };
    },

    toggleChannel(channel: string): boolean {
      if (state.hiddenChannels.has(channel)) {
        state.hiddenChannels.delete(channel);
      } else {
        state.hiddenChannels.add(channel);
      }
      state.smoothedBounds = null;
      renderLegend();
      renderCanvas();
      return !state.hiddenChannels.has(channel);
    },

    setFftChannel(channel: string): void {
      state.fftSelectedChannel = channel;
      renderLegend();
      renderCanvas();
    },

    getFftChannel(): string | null {
      return resolveActiveFftChannel(state);
    },

    getHiddenChannels(): ReadonlySet<string> {
      return state.hiddenChannels;
    },

    clearMeasurement(): void {
      state.activeMeasure = null;
      renderCanvas();
    },

    exportPngDataUrl(title = 'K-Comp Telemetry'): string | null {
      if (!state.latestSamples.length || !state.latestChannels.length) return null;
      const outCanvas = document.createElement('canvas');
      const exportW = 960;
      const exportH = 440;
      outCanvas.width = exportW;
      outCanvas.height = exportH;
      let ctx: CanvasRenderingContext2D | null = null;
      try {
        ctx = outCanvas.getContext('2d');
      } catch (_) {
        ctx = null;
      }
      if (!ctx) return null;
      if (state.analysisMode === 'fft') {
        drawFftSpectrum(ctx, exportW, exportH, state, t, title);
      } else {
        drawTimeDomain(ctx, exportW, exportH, state, title);
      }
      return outCanvas.toDataURL('image/png');
    },

    resetBounds(): void {
      state.smoothedBounds = null;
      state.activeMeasure = null;
      renderCanvas();
    },

    destroy(): void {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (settingsUnsub) {
        settingsUnsub();
        settingsUnsub = null;
      }
      container.innerHTML = '';
    }
  };

  settingsUnsub = settingsStore.subscribe((st) => {
    if (!st.features.plotterFft && state.analysisMode === 'fft') {
      state.analysisMode = 'time';
    }
    syncToolbar();
    renderLegend();
    renderCanvas();
  });

  syncToolbar();
  updateRate();
  renderLegend();
  renderCanvas();
  return controller;
}
