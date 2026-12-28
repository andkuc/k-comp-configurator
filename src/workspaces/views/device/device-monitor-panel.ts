// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Serial Monitor, Log Viewport, Quick-Send & Export Submodule
import { parseCharList } from '../../../core/code-blocks';
import { escapeHtml } from '../../../core/html';
import { state } from '../../../store/state';
import { getProjectSlug } from '../../../core/project-name';
import {
  deviceSession,
  formatTimestampMs,
  type DeviceSessionSnapshot,
  type LineEndingMode,
  type SerialLogEntry
} from '../../../services';
import type { DerivedWorkspace } from '../../../types';
import type { DeviceLayout } from './device-sections';
import { createSendBarKeyboard } from './device-send-keyboard';
import { triggerDownload, type DeviceViewHostContext } from './shared';

export interface DeviceMonitorPanelDeps extends DeviceViewHostContext {
  getLayout(): DeviceLayout;
  onResetPlotBounds(): void;
}

export interface DeviceMonitorPanelController {
  getFilterQuery(): string;
  resetAutoScroll(): void;
  resetRenderCursor(): void;
  renderQuickSendRow(): void;
  update(snap: DeviceSessionSnapshot, derived: DerivedWorkspace): void;
  bind(host: HTMLElement): void;
  unmount(): void;
}

function getQuickParserCommands(): string[] {
  const parserBlk = (state.codeBlocks || []).find((b) => b.type === 'char_parser');
  if (!parserBlk) return [];
  return parseCharList(parserBlk.config?.chars);
}

function renderEntryHtml(entry: SerialLogEntry, showTs: boolean): string {
  const tsHtml = showTs
    ? `<span class="dev-log-ts">${escapeHtml(formatTimestampMs(entry.timestampMs))}</span>`
    : '';
  const prefix = entry.dir === 'tx' ? '<span class="dev-log-dir">TX &gt;</span>' : '';
  return `<div class="dev-log-line${entry.dir === 'rx' ? '' : ` is-${entry.dir}`}">${tsHtml}${prefix}<span class="dev-log-txt">${escapeHtml(entry.text)}</span></div>`;
}

export function createDeviceMonitorPanel(deps: DeviceMonitorPanelDeps): DeviceMonitorPanelController {
  let filterQuery = '';
  let autoScroll = true;
  let historyIndex = -1;
  let draftInput = '';
  let lastRenderedEntryId = 0;
  let lastRenderedFilter = '';
  let lastRenderedTimestamps = true;
  const sendBarKeyboard = createSendBarKeyboard({ getScroller: deps.getHost, onLifted: deps.updateLiveDom });

  function renderQuickSendRow(): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const row = host.querySelector<HTMLElement>('#devQuickSendRow');
    if (!row) return;
    const cmds = getQuickParserCommands();
    if (!cmds.length) {
      row.classList.add('hidden');
      row.innerHTML = '';
      return;
    }
    const connected = deviceSession.isConnected();
    row.classList.remove('hidden');
    row.innerHTML = `
      <span class="dev-quick-lbl">${escapeHtml(context.t('dev.quickSend'))}</span>
      ${cmds.map((ch) => `<button type="button" class="dev-quick-chip" data-dev-quick-cmd="${escapeHtml(ch)}" ${connected ? '' : 'disabled'}>${escapeHtml(ch)}</button>`).join('')}`;
    row.querySelectorAll<HTMLButtonElement>('[data-dev-quick-cmd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.devQuickCmd;
        if (cmd) void deviceSession.sendText(cmd);
      });
    });
  }

  function update(snap: DeviceSessionSnapshot, derived: DerivedWorkspace): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const connected = snap.portState === 'monitoring';

    const btnPause = host.querySelector<HTMLButtonElement>('#btnDevPause');
    if (btnPause) {
      btnPause.textContent = snap.paused ? `▶ ${t('dev.resume')}` : `⏸ ${t('dev.pause')}`;
    }

    const btnTs = host.querySelector<HTMLButtonElement>('#btnDevTimestamps');
    if (btnTs) {
      btnTs.classList.toggle('is-active', snap.showTimestamps);
      btnTs.setAttribute('aria-pressed', String(snap.showTimestamps));
    }

    const sendInp = host.querySelector<HTMLInputElement>('#devSendInput');
    const sendBtn = host.querySelector<HTMLButtonElement>('#btnDevSend');
    if (sendInp) sendInp.disabled = !connected;
    if (sendBtn) sendBtn.disabled = !connected;
    host.querySelectorAll<HTMLButtonElement>('[data-dev-quick-cmd]').forEach((b) => {
      b.disabled = !connected;
    });

    // Telemetry live channel pills in Monitor-only mode
    const chStrip = host.querySelector<HTMLElement>('#devTelemetryStrip');
    if (chStrip) {
      if (deps.getLayout() === 'monitor' && snap.plotChannels.length && snap.latestSample) {
        const latest = snap.latestSample;
        const pills = snap.plotChannels.map((ch) => {
          const val = latest.channels[ch];
          const valStr = val !== undefined ? String(val) : '—';
          return `<span class="dev-ch-pill"><span class="dev-ch-name">${escapeHtml(ch)}</span><strong>${escapeHtml(valStr)}</strong></span>`;
        }).join('');
        chStrip.innerHTML = `<span class="dev-ch-head">${escapeHtml(t('dev.liveChannels'))}</span>${pills}<span class="dev-ch-meta">${snap.sampleCount} ${escapeHtml(t('dev.samples'))}</span>`;
        chStrip.classList.remove('hidden');
      } else {
        chStrip.classList.add('hidden');
        chStrip.innerHTML = '';
      }
    }

    // Stats footer (RX lines / bytes / USB target info)
    const statsEl = host.querySelector<HTMLElement>('#devMonitorStats');
    if (statsEl) {
      const kb = snap.rxBytesTotal >= 1024 ? `${(snap.rxBytesTotal / 1024).toFixed(1)} KB` : `${snap.rxBytesTotal} B`;
      const dropStr = snap.droppedLines > 0 ? ` · ${t('dev.dropped', { count: snap.droppedLines })}` : '';
      statsEl.textContent = `${snap.rxLinesTotal} ${t('dev.lines')} · ${kb}${dropStr} · ${board.shortName} (~${derived.usbCurrent.total}/${board.electrical.usbMaxMa} mA)`;
    }

    // Error banner
    const errBox = host.querySelector<HTMLElement>('#devErrorBanner');
    if (errBox) {
      if (snap.lastError) {
        errBox.textContent = snap.lastError;
        errBox.classList.remove('hidden');
      } else {
        errBox.classList.add('hidden');
        errBox.textContent = '';
      }
    }

    // Log output viewport (incremental when appending without filter changes, full rebuild otherwise)
    const outEl = host.querySelector<HTMLElement>('#devLogViewport');
    if (outEl) {
      const entries = deviceSession.getEntries();
      const q = filterQuery.trim().toLowerCase();
      const needsFullRebuild =
        q !== lastRenderedFilter ||
        snap.showTimestamps !== lastRenderedTimestamps ||
        entries.length === 0 ||
        (entries.length > 0 && entries[0].id > lastRenderedEntryId) ||
        lastRenderedEntryId === 0;

      if (entries.length === 0) {
        outEl.innerHTML = `<div class="dev-log-empty">${escapeHtml(t('dev.emptyLog'))}</div>`;
        lastRenderedEntryId = 0;
      } else if (needsFullRebuild) {
        const filtered = q ? entries.filter((e) => e.text.toLowerCase().includes(q)) : entries;
        if (!filtered.length) {
          outEl.innerHTML = `<div class="dev-log-empty">${escapeHtml(t('dev.noFilterMatch'))}</div>`;
        } else {
          outEl.innerHTML = filtered.map((e) => renderEntryHtml(e, snap.showTimestamps)).join('');
        }
        lastRenderedEntryId = entries[entries.length - 1].id;
      } else {
        const fresh = entries.filter((e) => e.id > lastRenderedEntryId && (!q || e.text.toLowerCase().includes(q)));
        if (fresh.length) {
          const emptyPlaceholder = outEl.querySelector('.dev-log-empty');
          if (emptyPlaceholder) emptyPlaceholder.remove();
          outEl.insertAdjacentHTML('beforeend', fresh.map((e) => renderEntryHtml(e, snap.showTimestamps)).join(''));
          while (outEl.childElementCount > 2000 && outEl.firstElementChild) {
            outEl.firstElementChild.remove();
          }
        }
        lastRenderedEntryId = entries[entries.length - 1].id;
      }

      lastRenderedFilter = q;
      lastRenderedTimestamps = snap.showTimestamps;

      if (autoScroll) {
        outEl.scrollTop = outEl.scrollHeight;
      }
    }

    const jumpBtn = host.querySelector<HTMLElement>('#btnDevJumpLive');
    if (jumpBtn) {
      jumpBtn.classList.toggle('hidden', autoScroll);
    }

    const btnExportCsv = host.querySelector<HTMLButtonElement>('#btnDevExportCsv');
    if (btnExportCsv) {
      btnExportCsv.disabled = snap.sampleCount === 0;
    }
    const btnExportLog = host.querySelector<HTMLButtonElement>('#btnDevExportLog');
    if (btnExportLog) {
      btnExportLog.disabled = deviceSession.getEntries().length === 0;
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevPause')?.addEventListener('click', () => {
      deviceSession.togglePaused();
    });

    host.querySelector<HTMLButtonElement>('#btnDevClear')?.addEventListener('click', () => {
      deviceSession.clear();
      deps.onResetPlotBounds();
    });

    host.querySelector<HTMLButtonElement>('#btnDevTimestamps')?.addEventListener('click', () => {
      deviceSession.setShowTimestamps(!deviceSession.getSnapshot().showTimestamps);
    });

    host.querySelector<HTMLInputElement>('#devFilterInput')?.addEventListener('input', (ev) => {
      filterQuery = (ev.target as HTMLInputElement).value;
      deps.updateLiveDom();
    });

    host.querySelector<HTMLSelectElement>('#devLineEndingSelect')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      const mode: LineEndingMode = val === 'crlf' ? 'crlf' : (val === 'none' ? 'none' : 'lf');
      deviceSession.setLineEnding(mode);
    });

    host.querySelector<HTMLButtonElement>('#btnDevExportLog')?.addEventListener('click', () => {
      const txt = deviceSession.exportLogText();
      if (!txt) return;
      triggerDownload(`${getProjectSlug(state, 'kcomp')}-serial.txt`, txt, 'text/plain;charset=utf-8');
    });

    host.querySelector<HTMLButtonElement>('#btnDevExportCsv')?.addEventListener('click', () => {
      const csv = deviceSession.exportPlotCsv();
      if (!csv) return;
      triggerDownload(`${getProjectSlug(state, 'kcomp')}-telemetry.csv`, csv, 'text/csv;charset=utf-8');
    });

    const logViewport = host.querySelector<HTMLElement>('#devLogViewport');
    if (logViewport) {
      logViewport.addEventListener('scroll', () => {
        const nearBottom = logViewport.scrollHeight - logViewport.scrollTop - logViewport.clientHeight <= 24;
        if (autoScroll !== nearBottom) {
          autoScroll = nearBottom;
          const jb = deps.getHost()?.querySelector<HTMLElement>('#btnDevJumpLive');
          if (jb) jb.classList.toggle('hidden', autoScroll);
        }
      });
    }

    host.querySelector<HTMLButtonElement>('#btnDevJumpLive')?.addEventListener('click', () => {
      autoScroll = true;
      const currentHost = deps.getHost();
      const vp = currentHost?.querySelector<HTMLElement>('#devLogViewport');
      if (vp) vp.scrollTop = vp.scrollHeight;
      currentHost?.querySelector<HTMLElement>('#btnDevJumpLive')?.classList.add('hidden');
    });

    const sendInp = host.querySelector<HTMLInputElement>('#devSendInput');
    if (sendInp) {
      sendInp.addEventListener('keydown', (ev: KeyboardEvent) => {
        const hist = deviceSession.getTxHistory();
        if (!hist.length) return;
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (historyIndex === -1) {
            draftInput = sendInp.value;
            historyIndex = hist.length - 1;
          } else if (historyIndex > 0) {
            historyIndex--;
          }
          sendInp.value = hist[historyIndex] || '';
        } else if (ev.key === 'ArrowDown' && historyIndex !== -1) {
          ev.preventDefault();
          if (historyIndex < hist.length - 1) {
            historyIndex++;
            sendInp.value = hist[historyIndex] || '';
          } else {
            historyIndex = -1;
            sendInp.value = draftInput;
          }
        }
      });
    }

    sendBarKeyboard.bind(host.querySelector<HTMLFormElement>('#devSendForm'));
    host.querySelector<HTMLFormElement>('#devSendForm')?.addEventListener('submit', (ev) => {
      ev.preventDefault();
      if (!sendInp || !deviceSession.isConnected()) return;
      const text = sendInp.value;
      sendInp.value = '';
      historyIndex = -1;
      draftInput = '';
      void deviceSession.sendText(text);
    });
  }

  return {
    getFilterQuery: () => filterQuery,
    resetAutoScroll: () => {
      autoScroll = true;
    },
    resetRenderCursor: () => {
      lastRenderedEntryId = 0;
    },
    renderQuickSendRow,
    update,
    bind,
    unmount: sendBarKeyboard.unmount
  };
}
