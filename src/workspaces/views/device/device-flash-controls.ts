// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Browser Flash Controls, WebHID Pairing & Flash Progress Submodule
import { getCodeProfileMeta } from '../../../core/code-profiles';
import { escapeHtml } from '../../../core/html';
import { state } from '../../../core/state';
import {
  boardSupportsUsbasp,
  createEspSingleBinArtifact,
  createIHexArtifact,
  createMicroPythonScriptArtifact,
  deviceSession,
  getCompilerProvider,
  hasPairedMcp2221WebHid,
  inspectEspBinary,
  isMicropythonReplMissingError,
  isWebHidAvailable,
  isWebSerialAvailable,
  isWebUsbAvailable,
  parseFlashOffset,
  requestMcp2221WebHidPairing,
  type DeviceSessionSnapshot,
  type FirmwareArtifact,
  type FlashResetPreference,
  type IHexFirmwareArtifact
} from '../../../services';
import { appBus, type DerivedWorkspace } from '../../../store/bus';
import { settingsStore } from '../../../store/settings';
import type { BoardProfile } from '../../../types';
import { getMissingCapabilityCopy } from './capability-copy';
import { evaluateAutoResetSupport, type DeviceViewHostContext } from './shared';

export interface DeviceFlashControlsDeps extends DeviceViewHostContext {
  isCompileActive(): boolean;
  flashViaUsbasp?: (board: BoardProfile, artifact: IHexFirmwareArtifact) => Promise<void>;
  onMicropythonReplMissing?: () => void;
}

export interface DeviceFlashControlsController {
  getResetPreference(): FlashResetPreference;
  update(snap: DeviceSessionSnapshot, derived: DerivedWorkspace): void;
  bind(host: HTMLElement): void;
}

export function createDeviceFlashControls(deps: DeviceFlashControlsDeps): DeviceFlashControlsController {
  let resetPreference: FlashResetPreference = 'auto';
  let flashOffsetSelection = 'auto';
  let mcp2221HidPaired = false;
  let uploadPanelOpen = false;

  function update(snap: DeviceSessionSnapshot, derived: DerivedWorkspace): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const connected = snap.portState === 'monitoring';
    const webSerialOk = isWebSerialAvailable();
    const hasCompiler = Boolean(getCompilerProvider());

    // 1. Collapsible Upload & Reset drawer toggle state
    const toggleOptsBtn = host.querySelector<HTMLButtonElement>('#btnDevUploadOpts');
    if (toggleOptsBtn) {
      toggleOptsBtn.classList.toggle('is-active', uploadPanelOpen);
      toggleOptsBtn.setAttribute('aria-expanded', String(uploadPanelOpen));
    }
    const uploadPanel = host.querySelector<HTMLElement>('#devUploadPanel');
    if (uploadPanel) {
      uploadPanel.classList.toggle('hidden', !uploadPanelOpen);
    }

    const btnReplRun = host.querySelector<HTMLButtonElement>('#btnDevReplRun');
    const btnFlashFile = host.querySelector<HTMLButtonElement>('#btnDevFlashFile');
    const flashInput = host.querySelector<HTMLInputElement>('#devFlashFileInput');
    const protoId = board.flashProfile?.protocol ?? board.targetMeta?.flashProtocol ?? 'none';
    const simActive = connected && snap.mode === 'simulator';
    const isMicroPython = getCodeProfileMeta(state.codeProfile, board).deployMode === 'micropython-repl';
    const isExtProgrammer = protoId === 'external-programmer';
    const usbaspDirectOk = isExtProgrammer && boardSupportsUsbasp(board) && isWebUsbAvailable();
    const flashSupported = protoId === 'stk500v1' || protoId === 'esptool' || usbaspDirectOk || simActive;
    const isEspBoard = protoId === 'esptool';
    if (btnReplRun) {
      btnReplRun.classList.toggle('hidden', !isMicroPython);
      btnReplRun.disabled = snap.flashActive || deps.isCompileActive() || (!webSerialOk && !simActive);
    }
    if (btnFlashFile) {
      btnFlashFile.classList.toggle('hidden', isExtProgrammer && !usbaspDirectOk);
      const flashLabel = usbaspDirectOk ? t('dev.usbaspFlashHex') : (isEspBoard ? t('dev.flashBin') : t('dev.flashHex'));
      btnFlashFile.innerHTML = `⚡ ${escapeHtml(flashLabel)} <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span>`;
      const isSecondary = hasCompiler || isMicroPython;
      btnFlashFile.classList.toggle('btn-primary', !isSecondary);
      btnFlashFile.classList.toggle('btn-ghost', isSecondary);
      btnFlashFile.disabled =
        snap.flashActive || deps.isCompileActive() || !flashSupported || (!usbaspDirectOk && !webSerialOk && !simActive);
      btnFlashFile.title = !flashSupported
        ? t('dev.flashUnsupportedBoard')
        : (isEspBoard ? t('dev.flashBinTitle') : t('dev.flashHexTitle'));
    }
    if (flashInput) {
      flashInput.accept = (
        board.flashProfile?.acceptedFileExtensions ?? (isEspBoard ? ['.bin'] : ['.hex', '.ihex'])
      ).join(',');
    }

    // 2. Ticket #14: Browser-gated Bootloader Auto-Reset controls + contextual explanation
    const autoResetCap = evaluateAutoResetSupport(board);
    const autoResetDipId = board.flashProfile?.autoResetDipSwitchId;
    const s1 = autoResetDipId !== undefined
      ? derived.dipStates.find((dip) => dip.id === autoResetDipId)
      : undefined;
    const autoResetDipOff = Boolean(s1 && !s1.on);
    const showResetSel =
      (protoId === 'stk500v1' || protoId === 'esptool') &&
      autoResetCap.supported;

    const resetModeSel = host.querySelector<HTMLSelectElement>('#devResetModeSelect');
    if (resetModeSel) {
      resetModeSel.classList.toggle('hidden', !showResetSel);
      resetModeSel.disabled = snap.flashActive;
      if (resetModeSel.value !== resetPreference) {
        resetModeSel.value = resetPreference;
      }
    }

    const btnPairHid = host.querySelector<HTMLButtonElement>('#btnDevPairHid');
    const showPairHid = autoResetCap.supported && autoResetCap.requiresWebHid && !simActive;
    if (btnPairHid) {
      btnPairHid.classList.toggle('hidden', !showPairHid);
      btnPairHid.disabled = snap.flashActive;
      btnPairHid.classList.toggle('is-active', mcp2221HidPaired);
      btnPairHid.textContent = mcp2221HidPaired
        ? `✓ ${t('dev.pairMcp2221PairedBtn')}`
        : `🔌 ${t('dev.pairMcp2221Btn')}`;
    }

    const controlsRow = host.querySelector<HTMLElement>('#devAutoResetControls');
    if (controlsRow) {
      controlsRow.classList.toggle('hidden', !showResetSel && !showPairHid);
    }

    const badgeEl = host.querySelector<HTMLElement>('#devAutoResetBadge');
    const infoEl = host.querySelector<HTMLElement>('#devAutoResetInfo');
    if (badgeEl || infoEl) {
      let badgeCls = 'is-muted';
      let badgeText = t('dev.autoResetBadgeUnavailable');
      const missing = getMissingCapabilityCopy();
      let infoText = t(missing.resetNoSerial);

      if (!autoResetCap.supported) {
        badgeCls = 'is-muted';
        badgeText = t('dev.autoResetBadgeUnavailable');
        infoText = autoResetCap.reason === 'unsupported-no-webhid'
          ? t(missing.resetNoHid)
          : t(missing.resetNoSerial);
      } else if (resetPreference === 'manual') {
        badgeCls = 'is-muted';
        badgeText = t('dev.autoResetBadgeManual');
        infoText = t('dev.autoResetInfoManualSelected');
      } else if (autoResetCap.reason === 'supported-webhid') {
        if (autoResetDipOff) {
          badgeCls = 'is-warn';
          badgeText = t('dev.autoResetBadgeDipOff');
          infoText = t('dev.autoResetInfoWebHidDipOff');
        } else if (mcp2221HidPaired) {
          badgeCls = 'is-ok';
          badgeText = t('dev.autoResetBadgeReady');
          infoText = t('dev.autoResetInfoWebHid');
        } else {
          badgeCls = 'is-warn';
          badgeText = t('dev.autoResetBadgePair');
          infoText = t('dev.autoResetInfoWebHid');
        }
      } else {
        badgeCls = 'is-ok';
        badgeText = t('dev.autoResetBadgeReady');
        infoText = t('dev.autoResetInfoCdc');
      }

      if (badgeEl) {
        badgeEl.className = `dev-ar-badge ${badgeCls}`;
        badgeEl.textContent = badgeText;
      }
      if (infoEl) {
        infoEl.textContent = infoText;
        infoEl.classList.toggle('is-warn', badgeCls === 'is-warn');
      }
    }

    // 3. Target-specific Flash Offset (ESP32-S3 only)
    const offsetSection = host.querySelector<HTMLElement>('#devFlashOffsetSection');
    const offsetSel = host.querySelector<HTMLSelectElement>('#devFlashOffsetSelect');
    const presets = board.flashProfile?.flashOffsetPresets ?? [];
    const showOffsetSel =
      isEspBoard && presets.length > 0 && settingsStore.getBasePreset() !== 'beginner';
    if (offsetSection) {
      offsetSection.classList.toggle('hidden', !showOffsetSel);
    }
    if (offsetSel) {
      offsetSel.classList.toggle('hidden', !showOffsetSel);
      offsetSel.disabled = snap.flashActive;
      const expectedKey = `${board.id}:${presets.map((p) => p.offset).join(',')}`;
      if (offsetSel.dataset.boardKey !== expectedKey) {
        offsetSel.dataset.boardKey = expectedKey;
        const validValues = new Set(['auto', ...presets.map((p) => `0x${p.offset.toString(16)}`)]);
        offsetSel.innerHTML = [
          `<option value="auto">${escapeHtml(t('dev.flashOffsetAuto'))}</option>`,
          ...presets.map((p) => `<option value="0x${p.offset.toString(16)}">${escapeHtml(p.label)}</option>`)
        ].join('');
        if (!validValues.has(flashOffsetSelection)) {
          flashOffsetSelection = 'auto';
        }
      }
      if (offsetSel.value !== flashOffsetSelection) {
        offsetSel.value = flashOffsetSelection;
      }
    }

    const flashBanner = host.querySelector<HTMLElement>('#devFlashBanner');
    if (flashBanner) {
      const prog = snap.flashProgress;
      if (snap.flashActive && prog) {
        flashBanner.classList.remove('hidden');
        const phaseEl = flashBanner.querySelector<HTMLElement>('#devFlashPhase');
        const msgEl = flashBanner.querySelector<HTMLElement>('#devFlashMsg');
        const barEl = flashBanner.querySelector<HTMLElement>('#devFlashBarFill');
        const pctEl = flashBanner.querySelector<HTMLElement>('#devFlashPct');
        if (phaseEl) phaseEl.textContent = prog.phase.toUpperCase();
        if (msgEl) msgEl.textContent = prog.message;
        const pct = Math.max(0, Math.min(100, Math.round(prog.percent)));
        if (barEl) barEl.style.width = `${pct}%`;
        if (pctEl) pctEl.textContent = `${pct}%`;
      } else {
        flashBanner.classList.add('hidden');
      }
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevUploadOpts')?.addEventListener('click', () => {
      uploadPanelOpen = !uploadPanelOpen;
      deps.updateLiveDom();
    });

    host.querySelector<HTMLButtonElement>('#btnDevUploadPanelClose')?.addEventListener('click', () => {
      uploadPanelOpen = false;
      deps.updateLiveDom();
    });

    host.querySelector<HTMLSelectElement>('#devFlashOffsetSelect')?.addEventListener('change', (ev) => {
      flashOffsetSelection = (ev.target as HTMLSelectElement).value || 'auto';
    });

    host.querySelector<HTMLSelectElement>('#devResetModeSelect')?.addEventListener('change', (ev) => {
      const val = (ev.target as HTMLSelectElement).value;
      resetPreference = val === 'manual' ? 'manual' : 'auto';
      deps.updateLiveDom();
    });

    host.querySelector<HTMLButtonElement>('#btnDevFlashCancel')?.addEventListener('click', () => {
      deviceSession.cancelFlash();
    });

    host.querySelector<HTMLButtonElement>('#btnDevPairHid')?.addEventListener('click', () => {
      const context = deps.getContext();
      if (!context) return;
      const ctxRef = context;
      // Call requestMcp2221WebHidPairing() synchronously inside the click event so Chrome's WebHID picker ALWAYS opens!
      void requestMcp2221WebHidPairing().then((res) => {
        if (res.ok) {
          mcp2221HidPaired = true;
          deviceSession.logSystem(`[HID] Paired MCP2221 WebHID auto-reset: ${res.deviceName || '04D8:00DD'}.`);
          appBus.emit('ui:toast', { msg: ctxRef.t('dev.pairMcp2221Ok') });
        } else {
          deviceSession.logError(`[HID] ${res.error || 'MCP2221 WebHID pairing failed.'}`);
          appBus.emit('ui:toast', { msg: res.error || ctxRef.t('dev.pairMcp2221Skipped') });
        }
        deps.updateLiveDom();
      });
    });

    if (isWebHidAvailable()) {
      void hasPairedMcp2221WebHid().then((paired) => {
        if (paired !== mcp2221HidPaired) {
          mcp2221HidPaired = paired;
          deps.updateLiveDom();
        }
      });
    }

    host.querySelector<HTMLButtonElement>('#btnDevReplRun')?.addEventListener('click', async () => {
      const context = deps.getContext();
      if (!context) return;
      const d = deps.getDerived() || context.getDerived();
      const targetBoard = d.board;
      const invoked = appBus.invoke('codegen:getSketch');
      const source = typeof invoked === 'string' && invoked.length > 0 ? invoked : (state.latestSketch || '');
      if (!source.trim()) return;
      try {
        const artifact = createMicroPythonScriptArtifact(source, {
          filename: 'main.py',
          remotePath: 'main.py',
          boardId: targetBoard.id,
          runAfterWrite: true
        });
        const res = await deviceSession.flashArtifact(artifact, targetBoard, { verify: true });
        appBus.emit('ui:toast', {
          msg: context.t('dev.replUploadSuccess', {
            file: 'main.py',
            bytes: res.bytesWritten,
            board: targetBoard.shortName
          })
        });
      } catch (err: unknown) {
        if (isMicropythonReplMissingError(err)) {
          deps.onMicropythonReplMissing?.();
        }
        if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
          appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
        }
      }
    });

    const flashFileInput = host.querySelector<HTMLInputElement>('#devFlashFileInput');
    host.querySelector<HTMLButtonElement>('#btnDevFlashFile')?.addEventListener('click', () => {
      if (!flashFileInput) return;
      flashFileInput.value = '';
      flashFileInput.click();
    });

    flashFileInput?.addEventListener('change', async () => {
      const file = flashFileInput.files?.[0];
      const context = deps.getContext();
      if (!file || !context) return;
      const d = deps.getDerived() || context.getDerived();
      const targetBoard = d.board;
      try {
        const proto = targetBoard.flashProfile?.protocol ?? targetBoard.targetMeta?.flashProtocol ?? 'none';
        const isBinFile = proto === 'esptool' || file.name.toLowerCase().endsWith('.bin');
        let artifact: FirmwareArtifact;
        if (isBinFile) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const defaultAppOffset = targetBoard.flashProfile?.defaultAppOffset ?? 0x10000;
          const offset =
            flashOffsetSelection === 'auto'
              ? inspectEspBinary(bytes, defaultAppOffset).recommendedOffset
              : parseFlashOffset(flashOffsetSelection);
          artifact = createEspSingleBinArtifact(bytes, offset, file.name, targetBoard.id);
        } else {
          const rawText = await file.text();
          artifact = createIHexArtifact(rawText, file.name, targetBoard.id);
        }
        if (proto === 'external-programmer' && boardSupportsUsbasp(targetBoard) && artifact.format === 'ihex' && deps.flashViaUsbasp) {
          await deps.flashViaUsbasp(targetBoard, artifact);
          return;
        }
        const autoResetDipId = targetBoard.flashProfile?.autoResetDipSwitchId;
        const s1 = autoResetDipId !== undefined
          ? d.dipStates.find((dip) => dip.id === autoResetDipId)
          : undefined;
        const res = await deviceSession.flashArtifact(artifact, targetBoard, {
          verify: targetBoard.flashProfile?.supportsVerify ?? true,
          resetPreference,
          autoResetDipOff: Boolean(s1 && !s1.on)
        });
        appBus.emit('ui:toast', {
          msg: context.t('dev.flashSuccess', { bytes: res.bytesWritten, board: targetBoard.shortName })
        });
      } catch (err: unknown) {
        if (isMicropythonReplMissingError(err)) {
          deps.onMicropythonReplMissing?.();
        }
        if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
          appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
        }
      }
    });
  }

  return {
    getResetPreference: () => resetPreference,
    update,
    bind
  };
}
