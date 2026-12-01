// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Plotter Subbar DOM Template, Toolbar Sync, Rate Badge, Clickable Channel Legend & Pointer Interaction
import { escapeHtml, isLightTheme } from '../../../../core/state';
import { settingsStore } from '../../../../store/settings';
import { estimateSampleRate, type SerialPlotSample } from '../../../../services';
import {
  PLOT_CANVAS_PAD,
  formatAxisTick,
  getPlotChannelColor,
  resolveActiveFftChannel,
  type PlotterRuntimeState,
  type PlotterTranslator
} from './plotter-math';

export interface PlotterDomRefs {
  canvas: HTMLCanvasElement | null;
  canvasWrap: HTMLElement | null;
  emptyOverlay: HTMLElement | null;
  legendEl: HTMLElement | null;
  timebaseSel: HTMLSelectElement | null;
  rateBadge: HTMLElement | null;
  autoBtn: HTMLButtonElement | null;
  fixedWrap: HTMLElement | null;
  yMinInp: HTMLInputElement | null;
  yMaxInp: HTMLInputElement | null;
  pngBtn: HTMLButtonElement | null;
}

export function mountPlotterDom(container: HTMLElement, t: PlotterTranslator): PlotterDomRefs {
  container.innerHTML = `
    <div class="dev-plotter-subbar">
      <div class="dev-plotter-subbar-left">
        <span class="dev-panel-title">${escapeHtml(t('dev.plotterTitle'))}</span>
        <div class="dev-plot-mode-switch" role="group" aria-label="${escapeHtml(t('dev.plotModeLabel'))}">
          <button type="button" class="dev-pmode-btn active" data-plot-mode="time" aria-pressed="true">${escapeHtml(t('dev.plotModeTime'))}</button>
          <button type="button" class="dev-pmode-btn" data-plot-mode="fft" aria-pressed="false" title="${escapeHtml(t('dev.plotModeFftTitle'))}">${escapeHtml(t('dev.plotModeFft'))}</button>
        </div>
        <select id="devPlotTimebaseSel" class="dev-select dev-select-sm" aria-label="${escapeHtml(t('dev.plotTimebaseLabel'))}">
          <option value="2s">2 s (EKG)</option>
          <option value="5s" selected>5 s</option>
          <option value="10s">10 s</option>
          <option value="30s">30 s</option>
          <option value="60s">60 s</option>
          <option value="samples300">300 ${escapeHtml(t('dev.samples'))}</option>
        </select>
        <span id="devPlotRateBadge" class="dev-rate-badge hidden" title="${escapeHtml(t('dev.plotRateTitle'))}"></span>
        <button type="button" id="btnDevPlotAuto" class="dev-mini-toggle is-active" aria-pressed="true" title="${escapeHtml(t('dev.plotAutoTitle'))}">${escapeHtml(t('dev.plotAuto'))}</button>
        <div id="devPlotFixedWrap" class="dev-plot-fixed-wrap hidden">
          <input type="number" id="devPlotYMin" class="dev-num-input" value="0" step="any" aria-label="Y Min" title="Y Min" />
          <span class="dev-range-sep">–</span>
          <input type="number" id="devPlotYMax" class="dev-num-input" value="1024" step="any" aria-label="Y Max" title="Y Max" />
        </div>
      </div>
      <div class="dev-plotter-subbar-right">
        <button type="button" id="btnDevPlotPng" class="dev-mini-toggle" title="${escapeHtml(t('dev.exportPngTitle'))}" disabled>⬇ .png</button>
      </div>
    </div>
    <div id="devPlotLegend" class="dev-plotter-legend"></div>
    <div class="dev-plotter-canvas-wrap">
      <canvas id="devPlotCanvas" class="dev-plotter-canvas"></canvas>
      <div id="devPlotEmpty" class="dev-plotter-empty">
        <strong>${escapeHtml(t('dev.plotEmptyTitle'))}</strong>
        <span>${escapeHtml(t('dev.plotEmptyHint'))}</span>
      </div>
    </div>`;

  return {
    canvas: container.querySelector<HTMLCanvasElement>('#devPlotCanvas'),
    canvasWrap: container.querySelector<HTMLElement>('.dev-plotter-canvas-wrap'),
    emptyOverlay: container.querySelector<HTMLElement>('#devPlotEmpty'),
    legendEl: container.querySelector<HTMLElement>('#devPlotLegend'),
    timebaseSel: container.querySelector<HTMLSelectElement>('#devPlotTimebaseSel'),
    rateBadge: container.querySelector<HTMLElement>('#devPlotRateBadge'),
    autoBtn: container.querySelector<HTMLButtonElement>('#btnDevPlotAuto'),
    fixedWrap: container.querySelector<HTMLElement>('#devPlotFixedWrap'),
    yMinInp: container.querySelector<HTMLInputElement>('#devPlotYMin'),
    yMaxInp: container.querySelector<HTMLInputElement>('#devPlotYMax'),
    pngBtn: container.querySelector<HTMLButtonElement>('#btnDevPlotPng')
  };
}

export function syncPlotterToolbarControls(
  container: HTMLElement,
  refs: PlotterDomRefs,
  state: PlotterRuntimeState
): void {
  const fftAllowed = settingsStore.getFeature('plotterFft');
  const modeSwitch = container.querySelector<HTMLElement>('.dev-plot-mode-switch');
  if (modeSwitch) {
    modeSwitch.classList.toggle('hidden', !fftAllowed);
  }
  container.querySelectorAll<HTMLButtonElement>('[data-plot-mode]').forEach((btn) => {
    const act = btn.dataset.plotMode === state.analysisMode;
    btn.classList.toggle('active', act);
    btn.setAttribute('aria-pressed', String(act));
  });

  const isTime = state.analysisMode === 'time';
  if (refs.timebaseSel) {
    refs.timebaseSel.classList.toggle('hidden', !isTime);
    if (refs.timebaseSel.value !== state.timebaseId) refs.timebaseSel.value = state.timebaseId;
  }
  if (refs.autoBtn) {
    refs.autoBtn.classList.toggle('hidden', !isTime);
    refs.autoBtn.classList.toggle('is-active', state.scaleConfig.autoScale);
    refs.autoBtn.setAttribute('aria-pressed', String(state.scaleConfig.autoScale));
  }
  if (refs.fixedWrap) {
    refs.fixedWrap.classList.toggle('hidden', !isTime || state.scaleConfig.autoScale);
  }
  if (refs.yMinInp && state.scaleConfig.fixedMin !== null && document.activeElement !== refs.yMinInp) {
    refs.yMinInp.value = String(state.scaleConfig.fixedMin);
  }
  if (refs.yMaxInp && state.scaleConfig.fixedMax !== null && document.activeElement !== refs.yMaxInp) {
    refs.yMaxInp.value = String(state.scaleConfig.fixedMax);
  }
}

export function updatePlotterRateBadge(
  rateBadge: HTMLElement | null,
  samples: ReadonlyArray<SerialPlotSample>
): void {
  if (!rateBadge) return;
  const est = estimateSampleRate(samples);
  if (est.hz <= 0.05 || samples.length < 3) {
    rateBadge.classList.add('hidden');
    rateBadge.textContent = '';
    return;
  }
  const hzTxt = est.hz >= 10 ? `~${Math.round(est.hz)} Hz` : `~${est.hz.toFixed(1)} Hz`;
  rateBadge.classList.remove('hidden');
  rateBadge.innerHTML = est.usesHardwareClock
    ? `${escapeHtml(hzTxt)} <span class="dev-hw-clk-tag">HW</span>`
    : escapeHtml(hzTxt);
}

export interface PlotterLegendCallbacks {
  onSelectFftChannel(ch: string): void;
  onToggleChannel(ch: string): void;
}

export function renderPlotterLegend(
  legendEl: HTMLElement | null,
  state: PlotterRuntimeState,
  t: PlotterTranslator,
  callbacks: PlotterLegendCallbacks
): void {
  if (!legendEl) return;
  if (!state.latestChannels.length) {
    legendEl.innerHTML = `<span class="dev-legend-placeholder">${escapeHtml(t('dev.plotNoChannels'))}</span>`;
    return;
  }
  const light = isLightTheme();
  const lastSample = state.latestSamples.length ? state.latestSamples[state.latestSamples.length - 1] : null;
  const activeFftCh = resolveActiveFftChannel(state);

  legendEl.innerHTML = state.latestChannels.map((ch, idx) => {
    const col = getPlotChannelColor(idx, light);
    const val = lastSample && ch in lastSample.channels ? lastSample.channels[ch] : undefined;
    const valStr = typeof val === 'number' ? formatAxisTick(val) : '—';

    if (state.analysisMode === 'fft') {
      const isSel = ch === activeFftCh;
      return `
        <button type="button"
                class="dev-legend-chip ${isSel ? 'is-fft-selected' : 'is-muted'}"
                data-plot-ch="${escapeHtml(ch)}"
                aria-pressed="${String(isSel)}"
                title="${escapeHtml(t('dev.plotSelectFftChannel', { ch }))}">
          <span class="dev-legend-swatch" style="background:${col}"></span>
          <span class="dev-legend-name">${escapeHtml(ch)}</span>
          <strong class="dev-legend-val">${escapeHtml(valStr)}</strong>
        </button>`;
    }

    const isHidden = state.hiddenChannels.has(ch);
    return `
      <button type="button"
              class="dev-legend-chip ${isHidden ? 'is-muted' : ''}"
              data-plot-ch="${escapeHtml(ch)}"
              aria-pressed="${String(!isHidden)}"
              title="${escapeHtml(t('dev.plotToggleChannel', { ch }))}">
        <span class="dev-legend-swatch" style="background:${col}"></span>
        <span class="dev-legend-name">${escapeHtml(ch)}</span>
        <strong class="dev-legend-val">${escapeHtml(valStr)}</strong>
      </button>`;
  }).join('');

  legendEl.querySelectorAll<HTMLButtonElement>('[data-plot-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ch = btn.dataset.plotCh;
      if (!ch) return;
      if (state.analysisMode === 'fft') {
        callbacks.onSelectFftChannel(ch);
      } else {
        callbacks.onToggleChannel(ch);
      }
    });
  });
}

export function bindPlotterPointerEvents(
  canvas: HTMLCanvasElement | null,
  state: PlotterRuntimeState,
  onRedraw: () => void
): void {
  if (!canvas) return;

  // Interactive hover + 2-point click-and-drag measurement cursor in Time mode
  canvas.addEventListener('pointerdown', (ev: PointerEvent) => {
    if (state.analysisMode !== 'time' || ev.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const plotW = Math.max(10, rect.width - PLOT_CANVAS_PAD.left - PLOT_CANVAS_PAD.right);
    const localX = ev.clientX - rect.left;
    if (localX < PLOT_CANVAS_PAD.left || localX > PLOT_CANVAS_PAD.left + plotW) return;

    state.draggingMeasure = true;
    state.dragStartX = localX;
    const ratio = Math.max(0, Math.min(1, (localX - PLOT_CANVAS_PAD.left) / plotW));
    state.activeMeasure = { x1Ratio: ratio, x2Ratio: ratio };
    canvas.setPointerCapture?.(ev.pointerId);
    onRedraw();
  });

  canvas.addEventListener('pointermove', (ev: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    const localX = ev.clientX - rect.left;
    state.hoverLocalX = localX;

    if (state.draggingMeasure && state.analysisMode === 'time') {
      const plotW = Math.max(10, rect.width - PLOT_CANVAS_PAD.left - PLOT_CANVAS_PAD.right);
      const r1 = Math.max(0, Math.min(1, (state.dragStartX - PLOT_CANVAS_PAD.left) / plotW));
      const r2 = Math.max(0, Math.min(1, (localX - PLOT_CANVAS_PAD.left) / plotW));
      state.activeMeasure = { x1Ratio: r1, x2Ratio: r2 };
    }
    onRedraw();
  });

  const finishMeasureDrag = (ev: PointerEvent): void => {
    if (!state.draggingMeasure) return;
    state.draggingMeasure = false;
    try { canvas.releasePointerCapture?.(ev.pointerId); } catch (_) {}
    const rect = canvas.getBoundingClientRect();
    const localX = ev.clientX - rect.left;
    if (Math.abs(localX - state.dragStartX) < 6) {
      // Single click without drag clears pinned measurement cleanly
      state.activeMeasure = null;
    }
    onRedraw();
  };

  canvas.addEventListener('pointerup', finishMeasureDrag);
  canvas.addEventListener('pointercancel', finishMeasureDrag);

  canvas.addEventListener('pointerleave', () => {
    if (!state.draggingMeasure && state.hoverLocalX !== null) {
      state.hoverLocalX = null;
      onRedraw();
    }
  });
}
