// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure HTML shell template builder for the Device Workspace view
import { escapeHtml } from '../../../core/state';
import {
  COMMON_BAUD_RATES,
  type DeviceSessionSnapshot,
  type FlashResetPreference
} from '../../../services';
import type { DerivedWorkspace } from '../../../store/bus';
import type { WorkspaceContext } from '../../types';
import { getExperimentalFlashNote, getMissingCapabilityCopy } from './capability-copy';
import type { DeviceViewMode } from './shared';

export interface DeviceShellTemplateParams {
  derived: DerivedWorkspace;
  t: WorkspaceContext['t'];
  snap: DeviceSessionSnapshot;
  webSerialOk: boolean;
  viewMode: DeviceViewMode;
  filterQuery: string;
  resetPreference: FlashResetPreference;
}

export function buildDeviceShellHtml(params: DeviceShellTemplateParams): string {
  const { derived, t, snap, webSerialOk, viewMode, filterQuery, resetPreference } = params;
  const board = derived.board;
  const proto = (board.targetMeta?.flashProtocol || 'none').toUpperCase();
  const activeBaud = snap.baudRate;
  const baudOptions = COMMON_BAUD_RATES.map((b) =>
    `<option value="${b}" ${b === activeBaud ? 'selected' : ''}>${b} baud</option>`
  ).join('');

  const missing = getMissingCapabilityCopy();
  const browserGateHtml = !webSerialOk
    ? `<div class="dev-capability-banner" role="status">
           <strong>${escapeHtml(t(missing.serialTitle))}</strong>
           <span>${escapeHtml(t(missing.serialDesc))}</span>
           <button type="button" class="btn btn-ghost btn-sm dev-cap-info-btn" data-open-flash-info="1">ⓘ ${escapeHtml(t('dev.flashInfoBtnShort'))}</button>
         </div>`
    : '';
  const experimental = getExperimentalFlashNote(board.flashProfile);
  const experimentalHtml = experimental
    ? `<div id="devAndroidNote" class="dev-capability-banner dev-only-flash" role="note">
           <strong>${escapeHtml(t(experimental.badge))}</strong>
           <span>${escapeHtml(t(experimental.note))}</span>
         </div>`
    : '';

  return `
      <div class="dev-workspace-shell">
        <div class="dev-toolbar">
          <div class="dev-tb-group dev-tb-conn" role="group" aria-label="${escapeHtml(t('dev.groupConnLabel'))}">
            <button type="button" id="btnDevConnect" class="btn btn-primary btn-sm">${escapeHtml(t('dev.connectUsb'))}</button>
            <button type="button" id="btnDevSim" class="btn btn-ghost btn-sm">${escapeHtml(t('dev.startSim'))}</button>
            <select id="devBaudSelect" class="dev-select" aria-label="${escapeHtml(t('dev.baudLabel'))}">${baudOptions}</select>
            <button type="button" id="btnDevReset" class="btn btn-ghost btn-sm dev-icon-btn" title="${escapeHtml(t('dev.boardRestartTitle'))}" aria-label="${escapeHtml(t('dev.boardRestartTitle'))}">↻</button>
            <span id="devStatusPill" class="dev-status-pill is-idle"></span>
          </div>

          <div class="dev-tb-group dev-tb-fw dev-only-flash" role="group" aria-label="${escapeHtml(t('dev.groupFwLabel'))}">
            <button type="button" id="btnDevVerify" class="btn btn-ghost btn-sm hidden" title="${escapeHtml(t('dev.verifyTitle'))}">✓ ${escapeHtml(t('dev.verify'))}</button>
            <button type="button" id="btnDevBuildFlash" class="btn btn-primary btn-sm dev-flash-btn hidden" title="${escapeHtml(t('dev.buildFlashTitle'))}">⚡ ${escapeHtml(t('dev.buildFlash'))} <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span></button>
            <button type="button" id="btnDevReplRun" class="btn btn-primary btn-sm dev-flash-btn hidden" title="${escapeHtml(t('dev.replUploadTitle'))}">▶ ${escapeHtml(t('dev.replUploadBtn'))}</button>
            <button type="button" id="btnDevFlashFile" class="btn btn-primary btn-sm dev-flash-btn" title="${escapeHtml(t('dev.flashHexTitle'))}">⚡ ${escapeHtml(t('dev.flashHex'))} <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span></button>
            <input type="file" id="devFlashFileInput" accept=".hex,.ihex" hidden />
            <button type="button" id="btnDevUploadOpts" class="btn btn-ghost btn-sm dev-drawer-toggle" aria-expanded="false" aria-controls="devUploadPanel" title="${escapeHtml(t('dev.uploadOptsTitle'))}">
              <span id="devUploadOptsDot" class="dev-srv-dot is-serverless" aria-hidden="true"></span>
              <span>⚙ ${escapeHtml(t('dev.uploadOptsBtn'))}</span>
              <span class="dev-caret" aria-hidden="true">▾</span>
            </button>
            <button type="button" id="btnDevSelfTest" class="btn btn-ghost btn-sm dev-drawer-toggle" aria-expanded="false" aria-controls="devSelfTestPanel" title="${escapeHtml(t('dev.selfTestBtnTitle'))}">
              <span id="devSelfTestDot" class="dev-st-dot hidden" aria-hidden="true"></span>
              <span>🧪 ${escapeHtml(t('dev.selfTestBtn'))}</span>
              <span class="dev-caret" aria-hidden="true">▾</span>
            </button>
          </div>

          <div class="dev-tb-group dev-tb-view dev-only-live" role="group" aria-label="${escapeHtml(t('dev.groupViewLabel'))}">
            <div class="dev-view-switch" role="group" aria-label="${escapeHtml(t('dev.viewModeLabel'))}">
              <button type="button" class="dev-vmode-btn ${viewMode === 'monitor' ? 'active' : ''}" data-dev-view-mode="monitor" aria-pressed="${String(viewMode === 'monitor')}">${escapeHtml(t('dev.viewMonitor'))}</button>
              <button type="button" class="dev-vmode-btn ${viewMode === 'split' ? 'active' : ''}" data-dev-view-mode="split" aria-pressed="${String(viewMode === 'split')}">${escapeHtml(t('dev.viewSplit'))}</button>
              <button type="button" class="dev-vmode-btn ${viewMode === 'plotter' ? 'active' : ''}" data-dev-view-mode="plotter" aria-pressed="${String(viewMode === 'plotter')}">${escapeHtml(t('dev.viewPlotter'))}</button>
            </div>
            <button type="button" id="btnDevPause" class="btn btn-ghost btn-sm">⏸ ${escapeHtml(t('dev.pause'))}</button>
            <button type="button" id="btnDevClear" class="btn btn-ghost btn-sm dev-icon-btn" title="${escapeHtml(t('dev.clearTitle'))}" aria-label="${escapeHtml(t('dev.clearTitle'))}">⌫</button>
          </div>
        </div>

        ${browserGateHtml}
        ${experimentalHtml}
        <div id="devErrorBanner" class="dev-error-banner hidden" role="alert"></div>

        <div id="devCompilerUrlBanner" class="dev-compiler-url-banner hidden" role="region" aria-label="${escapeHtml(t('compiler.urlConfirmTitle'))}">
          <div class="dev-compiler-url-txt">
            <strong>${escapeHtml(t('compiler.urlConfirmTitle'))}</strong>
            <code id="devPendingCompilerUrl"></code>
            <span>${escapeHtml(t('compiler.urlConfirmDesc'))}</span>
          </div>
          <div class="dev-compiler-url-actions">
            <button type="button" id="btnDevConfirmCompilerUrl" class="btn btn-primary btn-sm">✓ ${escapeHtml(t('compiler.urlConfirmAccept'))}</button>
            <button type="button" id="btnDevDismissCompilerUrl" class="btn btn-ghost btn-sm">✕ ${escapeHtml(t('compiler.urlConfirmDismiss'))}</button>
          </div>
        </div>

        <div id="devUploadPanel" class="dev-upload-panel dev-only-flash hidden" role="region" aria-label="${escapeHtml(t('dev.uploadPanelTitle'))}">
          <div class="dev-up-head">
            <div class="dev-up-head-left">
              <strong class="dev-up-title">⚙ ${escapeHtml(t('dev.uploadPanelTitle'))}</strong>
              <span class="dev-target-chip" title="${escapeHtml(t('ws.kpiFlashProto'))}">${escapeHtml(board.shortName)} · ${escapeHtml(proto)}</span>
            </div>
            <div class="dev-up-head-actions">
              <button type="button" id="btnDevFlashInfo" class="btn btn-ghost btn-sm" title="${escapeHtml(t('dev.flashInfoBtnTitle'))}" aria-haspopup="dialog">ⓘ ${escapeHtml(t('dev.flashInfoBtnShort'))}</button>
              <button type="button" id="btnDevUploadPanelClose" class="btn btn-ghost btn-sm" aria-label="${escapeHtml(t('dev.flashInfoClose'))}">✕</button>
            </div>
          </div>
          <div class="dev-up-grid">
            <div class="dev-up-card">
              <div class="dev-up-card-head">
                <span class="dev-up-card-label">${escapeHtml(t('dev.uploadCardServerTitle'))}</span>
              </div>
              <div class="dev-up-card-row">
                <button type="button" id="btnDevCompilerChip" class="dev-compiler-chip is-serverless" title="${escapeHtml(t('dev.compilerChipTitleServerless'))}"></button>
              </div>
              <p class="dev-up-card-hint">${escapeHtml(t('dev.uploadCardServerHint'))}</p>
            </div>

            <div id="devAutoResetCard" class="dev-up-card">
              <div class="dev-up-card-head">
                <span class="dev-up-card-label">${escapeHtml(t('dev.uploadCardResetTitle'))}</span>
                <span id="devAutoResetBadge" class="dev-ar-badge is-muted"></span>
              </div>
              <div id="devAutoResetControls" class="dev-up-card-row">
                <select id="devResetModeSelect" class="dev-select dev-select-sm hidden" aria-label="${escapeHtml(t('dev.resetModeLabel'))}" title="${escapeHtml(t('dev.resetModeLabel'))}">
                  <option value="auto" ${resetPreference === 'auto' ? 'selected' : ''}>${escapeHtml(t('dev.resetModeAuto'))}</option>
                  <option value="manual" ${resetPreference === 'manual' ? 'selected' : ''}>${escapeHtml(t('dev.resetModeManual'))}</option>
                </select>
                <button type="button" id="btnDevPairHid" class="btn btn-ghost btn-sm hidden" title="${escapeHtml(t('dev.pairMcp2221Title'))}">🔌 ${escapeHtml(t('dev.pairMcp2221Btn'))}</button>
              </div>
              <p id="devAutoResetInfo" class="dev-up-card-hint"></p>
            </div>

            <div id="devFlashOffsetSection" class="dev-up-card hidden">
              <div class="dev-up-card-head">
                <span class="dev-up-card-label">${escapeHtml(t('dev.uploadCardOffsetTitle'))}</span>
              </div>
              <div class="dev-up-card-row">
                <select id="devFlashOffsetSelect" class="dev-select dev-select-sm" aria-label="${escapeHtml(t('dev.flashOffsetLabel'))}" title="${escapeHtml(t('dev.flashOffsetLabel'))}">
                  <option value="auto">${escapeHtml(t('dev.flashOffsetAuto'))}</option>
                </select>
              </div>
              <p class="dev-up-card-hint">${escapeHtml(t('dev.uploadCardOffsetHint'))}</p>
            </div>

            <div id="devUsbaspCard" class="dev-up-card hidden">
              <div class="dev-up-card-head">
                <span class="dev-up-card-label">${escapeHtml(t('dev.usbaspCardTitle'))}</span>
              </div>
              <div class="dev-up-card-row">
                <button type="button" id="btnDevUsbaspBurn" class="btn btn-ghost btn-sm"></button>
              </div>
              <p id="devUsbaspHint" class="dev-up-card-hint"></p>
            </div>

            <div id="devMpFwCard" class="dev-up-card hidden">
              <div class="dev-up-card-head">
                <span class="dev-up-card-label">${escapeHtml(t('dev.mpFwCardTitle'))}</span>
              </div>
              <div class="dev-up-card-row">
                <button type="button" id="btnDevMpFwOpen" class="btn btn-ghost btn-sm"></button>
              </div>
              <p id="devMpFwCardHint" class="dev-up-card-hint"></p>
            </div>
          </div>
        </div>

        <div id="devExtProgBanner" class="dev-compiler-url-banner dev-only-flash hidden" role="region" aria-label="External Programmer">
          <div class="dev-compiler-url-txt">
            <strong id="devExtProgTitle"></strong>
            <code id="devExtProgCli"></code>
            <span id="devExtProgHint"></span>
          </div>
          <div class="dev-compiler-url-actions">
            <button type="button" id="btnDevExtProgFuses" class="btn btn-ghost btn-sm hidden"></button>
            <button type="button" id="btnDevExtProgDownload" class="btn btn-primary btn-sm"></button>
            <button type="button" id="btnDevExtProgCopyCli" class="btn btn-ghost btn-sm"></button>
          </div>
        </div>

        <div id="devMpFwBanner" class="dev-compiler-url-banner dev-only-flash hidden" role="region" aria-label="MicroPython Firmware">
          <div class="dev-compiler-url-txt">
            <strong id="devMpFwTitle"></strong>
            <span id="devMpFwMsg"></span>
            <small id="devMpFwLicense" style="opacity:0.78"></small>
          </div>
          <div class="dev-compiler-url-actions">
            <button type="button" id="btnDevMpFwServerInstall" class="btn btn-primary btn-sm hidden"></button>
            <a id="btnDevMpFwDownload" class="btn btn-ghost btn-sm" target="_blank" rel="noopener noreferrer"></a>
            <button type="button" id="btnDevMpFwSelectBin" class="btn btn-primary btn-sm"></button>
            <input type="file" id="devMpFwFileInput" accept=".bin" hidden />
            <button type="button" id="btnDevMpFwClose" class="btn btn-ghost btn-sm" aria-label="Close">✕</button>
          </div>
        </div>

        <div id="devFlashBanner" class="dev-flash-banner hidden" role="status" aria-live="polite">
          <span id="devFlashPhase" class="dev-flash-phase">SYNC</span>
          <div class="dev-flash-bar-track" aria-hidden="true"><div id="devFlashBarFill" class="dev-flash-bar-fill"></div></div>
          <span id="devFlashPct" class="dev-flash-pct">0%</span>
          <span id="devFlashMsg" class="dev-flash-msg"></span>
          <button type="button" id="btnDevFlashCancel" class="btn btn-ghost btn-sm">✕ ${escapeHtml(t('dev.flashCancel'))}</button>
        </div>

        <div id="devCompilePanel" class="dev-compile-panel dev-only-flash hidden" role="status" aria-live="polite">
          <div class="dev-compile-head">
            <span id="devCompileStatus" class="dev-compile-status"></span>
            <div id="devCompileMem" class="dev-compile-mem hidden"></div>
            <div class="dev-compile-head-actions">
              <button type="button" id="btnDevCompileCancel" class="btn btn-ghost btn-sm hidden">✕ ${escapeHtml(t('dev.flashCancel'))}</button>
              <button type="button" id="btnDevCompileClose" class="btn btn-ghost btn-sm" aria-label="${escapeHtml(t('dev.flashInfoClose'))}">✕</button>
            </div>
          </div>
          <div id="devCompileDiags" class="dev-compile-diags hidden"></div>
        </div>

        <div id="devSelfTestPanel" class="dev-selftest-panel dev-only-flash hidden" role="region" aria-label="${escapeHtml(t('dev.selfTestTitle'))}">
          <div class="dev-st-head">
            <div class="dev-st-head-left">
              <strong class="dev-st-title">🧪 ${escapeHtml(t('dev.selfTestTitle'))}</strong>
              <span id="devSelfTestBadge" class="dev-st-badge is-pending">${escapeHtml(t('dev.selfTestPending'))}</span>
              <span id="devSelfTestMeta" class="dev-st-meta"></span>
            </div>
            <div class="dev-st-actions">
              <button type="button" id="btnDevSelfTestFlash" class="btn btn-primary btn-sm hidden" title="${escapeHtml(t('dev.selfTestFlashTitle'))}">⚡ ${escapeHtml(t('dev.selfTestFlashBtn'))}</button>
              <button type="button" id="btnDevSelfTestScan" class="btn btn-ghost btn-sm" title="${escapeHtml(t('dev.selfTestScanTitle'))}">↻ ${escapeHtml(t('dev.selfTestScanBtn'))}</button>
              <button type="button" id="btnDevSelfTestAct" class="btn btn-ghost btn-sm hidden" title="${escapeHtml(t('dev.selfTestActTitle'))}">⚡ ${escapeHtml(t('dev.selfTestActBtn'))}</button>
              <button type="button" id="btnDevSelfTestCopy" class="btn btn-ghost btn-sm" title="${escapeHtml(t('dev.selfTestCopyTitle'))}">📋 ${escapeHtml(t('dev.selfTestCopyBtn'))}</button>
              <button type="button" id="btnDevSelfTestDownload" class="btn btn-ghost btn-sm" title="${escapeHtml(t('dev.selfTestDownloadTitle'))}">⬇ .ino</button>
              <button type="button" id="btnDevSelfTestClose" class="btn btn-ghost btn-sm" aria-label="${escapeHtml(t('dev.flashInfoClose'))}">✕</button>
            </div>
          </div>
          <div id="devSelfTestList" class="dev-st-list"></div>
          <div id="devSelfTestFootNote" class="dev-st-foot"></div>
        </div>

        <div id="devBodyGrid" class="dev-body-grid mode-${viewMode}">
          <div class="dev-monitor-card">
            <div class="dev-monitor-subbar">
              <div class="dev-monitor-subbar-left">
                <span class="dev-panel-title">${escapeHtml(t('dev.monitorTitle'))}</span>
                <input type="search" id="devFilterInput" class="dev-filter-input" value="${escapeHtml(filterQuery)}" placeholder="${escapeHtml(t('dev.filterPlaceholder'))}" aria-label="${escapeHtml(t('dev.filterPlaceholder'))}" />
              </div>
              <div class="dev-monitor-subbar-right">
                <button type="button" id="btnDevTimestamps" class="dev-mini-toggle ${snap.showTimestamps ? 'is-active' : ''}" aria-pressed="${String(snap.showTimestamps)}">${escapeHtml(t('dev.timestamps'))}</button>
                <button type="button" id="btnDevExportLog" class="dev-mini-toggle" title="${escapeHtml(t('dev.exportLogTitle'))}">⬇ .txt</button>
                <button type="button" id="btnDevExportCsv" class="dev-mini-toggle" title="${escapeHtml(t('dev.exportCsvTitle'))}">⬇ .csv</button>
              </div>
            </div>

            <div id="devTelemetryStrip" class="dev-telemetry-strip hidden"></div>

            <div class="dev-log-wrap">
              <div id="devLogViewport" class="dev-log-viewport" role="log" aria-live="off"></div>
              <button type="button" id="btnDevJumpLive" class="dev-jump-live hidden">↓ ${escapeHtml(t('dev.jumpLive'))}</button>
            </div>

            <div id="devQuickSendRow" class="dev-quick-send-row hidden"></div>

            <form id="devSendForm" class="dev-send-bar" autocomplete="off">
              <input type="text" id="devSendInput" class="dev-send-input" enterkeyhint="send" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${escapeHtml(t('dev.sendPlaceholder'))}" aria-label="${escapeHtml(t('dev.sendPlaceholder'))}" />
              <select id="devLineEndingSelect" class="dev-select" aria-label="${escapeHtml(t('dev.lineEndingLabel'))}">
                <option value="lf" ${snap.lineEnding === 'lf' ? 'selected' : ''}>LF (\n)</option>
                <option value="crlf" ${snap.lineEnding === 'crlf' ? 'selected' : ''}>CRLF (\r\n)</option>
                <option value="none" ${snap.lineEnding === 'none' ? 'selected' : ''}>${escapeHtml(t('dev.lineEndingNone'))}</option>
              </select>
              <button type="submit" id="btnDevSend" class="btn btn-primary btn-sm">${escapeHtml(t('dev.send'))}</button>
            </form>
          </div>

          <div id="devPlotterPane" class="dev-plotter-card"></div>
        </div>

        <div class="dev-monitor-foot">
          <span id="devMonitorStats" class="dev-stats-text"></span>
          <span class="dev-next-hint">${escapeHtml(t('dev.plotFormatHint'))}</span>
        </div>

        <div id="devFlashInfoModal" class="dev-flash-modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="devFlashInfoTitle">
          <div class="dev-flash-modal-card">
            <div class="dev-flash-modal-head">
              <div class="dev-flash-modal-title-wrap">
                <h3 id="devFlashInfoTitle">${escapeHtml(t('dev.flashInfoTitle'))}</h3>
                <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span>
              </div>
              <button type="button" id="btnDevFlashInfoCloseX" class="btn btn-ghost btn-sm" aria-label="${escapeHtml(t('dev.flashInfoClose'))}">✕</button>
            </div>
            <div id="devFlashInfoBody" class="dev-flash-modal-body dialog-body" tabindex="0"></div>
            <div class="dev-flash-modal-foot">
              <button type="button" id="btnDevFlashInfoClose" class="btn btn-primary btn-sm">${escapeHtml(t('dev.flashInfoClose'))}</button>
            </div>
          </div>
        </div>
      </div>`;
}
