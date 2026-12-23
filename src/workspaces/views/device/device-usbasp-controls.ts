// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace WebUSB USBasp Controls (Direct Sketch Flash, 8 MHz Fuses & Optiboot Bootloader Burn)
import { loadBoardBootloaderHex } from '../../../boards';
import {
  acquireUsbaspDevice,
  boardHasUsbaspFuseConfig,
  boardSupportsUsbasp,
  burnUsbaspFusesAndBootloader,
  deviceSession,
  flashUsbaspArtifact,
  formatHexByte,
  isWebUsbAvailable,
  type IHexFirmwareArtifact,
  type WebUsbDeviceLike
} from '../../../services';
import { appBus, type DerivedWorkspace } from '../../../store/bus';
import { settingsStore } from '../../../store/settings';
import type { BoardProfile } from '../../../types';
import { getMissingCapabilityCopy } from './capability-copy';
import type { DeviceViewHostContext } from './shared';

export interface DeviceUsbaspControlsDeps extends DeviceViewHostContext {
  isCompileActive(): boolean;
}

export interface DeviceUsbaspControlsController {
  canDirectFlash(board: BoardProfile): boolean;
  acquireForGesture(board: BoardProfile): Promise<WebUsbDeviceLike | null>;
  flashArtifactViaUsbasp(
    board: BoardProfile,
    artifact: IHexFirmwareArtifact,
    preAcquiredDevice?: WebUsbDeviceLike | null
  ): Promise<void>;
  runFuseOrBootloaderBurn(): Promise<void>;
  update(derived: DerivedWorkspace): void;
  bind(host: HTMLElement): void;
}

export function createDeviceUsbaspControls(deps: DeviceUsbaspControlsDeps): DeviceUsbaspControlsController {
  function canDirectFlash(board: BoardProfile): boolean {
    return boardSupportsUsbasp(board) && isWebUsbAvailable();
  }

  async function acquireForGesture(board: BoardProfile): Promise<WebUsbDeviceLike | null> {
    if (!canDirectFlash(board)) return null;
    return await acquireUsbaspDevice();
  }

  async function flashArtifactViaUsbasp(
    board: BoardProfile,
    artifact: IHexFirmwareArtifact,
    preAcquiredDevice?: WebUsbDeviceLike | null
  ): Promise<void> {
    const context = deps.getContext();
    if (!context) return;
    const device = preAcquiredDevice ?? (await acquireUsbaspDevice());
    const res = await deviceSession.runExternalFlash((hooks) =>
      flashUsbaspArtifact(device, board, artifact, {
        verify: board.flashProfile?.supportsVerify ?? true,
        ...hooks
      })
    );
    appBus.emit('ui:toast', {
      msg: context.t('dev.flashSuccess', { bytes: res.bytesWritten, board: board.shortName })
    });
  }

  async function runFuseOrBootloaderBurn(): Promise<void> {
    const context = deps.getContext();
    const derived = deps.getDerived() || context?.getDerived();
    if (!context || !derived) return;
    const board = derived.board;
    const fuses = board.flashProfile?.fuses;
    if (!canDirectFlash(board) || !fuses) return;

    const hasBootloader = Boolean(board.flashProfile?.bootloaderHexFile);
    const actionLabel = hasBootloader ? context.t('dev.usbaspBurnBootBtn') : context.t('dev.usbaspBurnFusesBtn');
    const fuseSummary = `L=${formatHexByte(fuses.low)} H=${formatHexByte(fuses.high)} E=${formatHexByte(fuses.extended)}`;
    const hint = board.flashProfile?.guideHint || context.t('dev.usbaspWinHint');
    const confirmMsg = context.t('dev.usbaspBurnConfirm', {
      action: actionLabel,
      board: board.shortName,
      hint,
      fuses: fuseSummary
    });
    if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(confirmMsg)) {
      return;
    }

    try {
      // Acquire USBasp synchronously inside the click gesture before any async asset loading!
      const device = await acquireUsbaspDevice();
      const bootloaderRawHex = hasBootloader ? await loadBoardBootloaderHex(board.id) : null;
      if (hasBootloader && !bootloaderRawHex) {
        throw new Error(`Bootloader HEX "${board.flashProfile?.bootloaderHexFile}" could not be loaded for ${board.shortName}.`);
      }

      const res = await deviceSession.runExternalFlash((hooks) =>
        burnUsbaspFusesAndBootloader(device, board, {
          bootloaderRawHex,
          verify: true,
          preferSlowSck: true,
          ...hooks
        })
      );
      appBus.emit('ui:toast', {
        msg: context.t('dev.usbaspBurnSuccess', {
          boot: res.bootloaderFlashed ? context.t('dev.usbaspBootSuffix') : '',
          board: board.shortName
        })
      });
    } catch (err: unknown) {
      if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
        appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  function update(derived: DerivedWorkspace): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const snap = deviceSession.getSnapshot();
    const busy = snap.flashActive || deps.isCompileActive();
    const webUsbOk = isWebUsbAvailable();
    const supportsFuses = boardHasUsbaspFuseConfig(board);
    const isExtProg = (board.flashProfile?.protocol ?? board.targetMeta?.flashProtocol) === 'external-programmer';
    const hasBoot = Boolean(board.flashProfile?.bootloaderHexFile);
    const isBeginner = settingsStore.getBasePreset() === 'beginner';

    // Show USBasp card in Upload drawer for all external-programmer boards, and for non-beginner K-Comp V2 maintenance
    const showCard = supportsFuses && (isExtProg || !isBeginner);
    const card = host.querySelector<HTMLElement>('#devUsbaspCard');
    if (card) {
      card.classList.toggle('hidden', !showCard);
      const burnBtn = card.querySelector<HTMLButtonElement>('#btnDevUsbaspBurn');
      const hintEl = card.querySelector<HTMLElement>('#devUsbaspHint');
      if (burnBtn) {
        burnBtn.textContent = `⚙ ${hasBoot ? t('dev.usbaspBurnBootBtn') : t('dev.usbaspBurnFusesBtn')}`;
        burnBtn.disabled = busy || !webUsbOk;
      }
      if (hintEl) {
        const note = board.flashProfile?.fuses?.note;
        hintEl.textContent = !webUsbOk
          ? t(getMissingCapabilityCopy().usbaspNoUsb)
          : (note ? `${note} · ${t('dev.usbaspWinHint')}` : t('dev.usbaspWinHint'));
      }
    }

    // Quick-access Fuses button directly inside the External Programmer banner (e.g. Tiny Arc Buddy)
    const bannerFuseBtn = host.querySelector<HTMLButtonElement>('#btnDevExtProgFuses');
    if (bannerFuseBtn) {
      const showBannerFuse = isExtProg && supportsFuses && webUsbOk;
      bannerFuseBtn.classList.toggle('hidden', !showBannerFuse);
      bannerFuseBtn.textContent = `⚙ ${hasBoot ? t('dev.usbaspBurnBootBtn') : t('dev.usbaspBurnFusesBtn')}`;
      bannerFuseBtn.disabled = busy;
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevUsbaspBurn')?.addEventListener('click', () => {
      void runFuseOrBootloaderBurn();
    });
    host.querySelector<HTMLButtonElement>('#btnDevExtProgFuses')?.addEventListener('click', () => {
      void runFuseOrBootloaderBurn();
    });
  }

  return {
    canDirectFlash,
    acquireForGesture,
    flashArtifactViaUsbasp,
    runFuseOrBootloaderBurn,
    update,
    bind
  };
}
