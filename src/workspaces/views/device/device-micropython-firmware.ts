// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace MicroPython Firmware Guided Installer (Option A Serverless + Option B Local Server 1-Click Cache)
import { getCodeProfileMeta } from '../../../core/code-profiles';
import { state } from '../../../store/state';
import {
  boardHasMicropythonFirmware,
  createEspSingleBinArtifact,
  deviceSession,
  fetchCachedMicropythonFirmware,
  isWebSerialAvailable,
  verifyMicropythonBinary,
  type CompilerHealthStatus,
  type FlashResetPreference
} from '../../../services';
import { appBus } from '../../../store/bus';
import type { DerivedWorkspace } from '../../../types';
import { settingsStore } from '../../../store/settings';
import type { DeviceViewHostContext } from './shared';

export interface DeviceMicropythonFirmwareDeps extends DeviceViewHostContext {
  isCompileActive(): boolean;
  getResetPreference(): FlashResetPreference;
  getCompilerHealth(): CompilerHealthStatus | null;
}

export interface DeviceMicropythonFirmwareController {
  openInstaller(replMissing?: boolean): void;
  notifyReplMissing(): void;
  update(derived: DerivedWorkspace): void;
  bind(host: HTMLElement): void;
}

export function createDeviceMicropythonFirmware(
  deps: DeviceMicropythonFirmwareDeps
): DeviceMicropythonFirmwareController {
  let bannerOpen = false;
  let replMissingWarning = false;
  let busyDownloading = false;

  function openInstaller(replMissing = false): void {
    bannerOpen = true;
    replMissingWarning = replMissing;
    deps.updateLiveDom();
  }

  function notifyReplMissing(): void {
    openInstaller(true);
  }

  function isServerFirmwareCached(boardId: string): boolean {
    const health = deps.getCompilerHealth();
    const activeSrv = settingsStore.getActiveCompilerServer();
    return Boolean(
      activeSrv &&
      health?.online &&
      Array.isArray(health.micropythonBoards) &&
      health.micropythonBoards.includes(boardId)
    );
  }

  async function flashMicropythonBytes(
    bytes: Uint8Array,
    filename: string,
    flashOffset: number,
    eraseAll: boolean,
    versionLabel: string
  ): Promise<void> {
    const context = deps.getContext();
    const derived = deps.getDerived() || context?.getDerived();
    if (!context || !derived) return;
    const board = derived.board;

    const artifact = createEspSingleBinArtifact(bytes, flashOffset, filename, board.id);
    const res = await deviceSession.flashArtifact(artifact, board, {
      verify: true,
      eraseAll,
      resetPreference: deps.getResetPreference()
    });
    replMissingWarning = false;
    bannerOpen = false;
    deps.updateLiveDom();
    appBus.emit('ui:toast', {
      msg: context.t('dev.mpFwInstallSuccess', {
        version: versionLabel,
        board: board.shortName,
        bytes: res.bytesWritten
      })
    });
  }

  async function runServerOneClickInstall(): Promise<void> {
    const context = deps.getContext();
    const derived = deps.getDerived() || context?.getDerived();
    const server = settingsStore.getActiveCompilerServer();
    if (!context || !derived || !server || busyDownloading) return;
    const board = derived.board;
    const spec = board.flashProfile?.micropythonFirmware;
    if (!spec) return;

    busyDownloading = true;
    deps.updateLiveDom();
    deviceSession.logSystem(
      `[MP-FW] Downloading cached MicroPython v${spec.version} (${spec.variant}) from ${server.label}…`
    );
    try {
      const fetched = await fetchCachedMicropythonFirmware(server, board);
      deviceSession.logSystem(
        `[MP-FW] Verified ${fetched.filename} (${fetched.bytes.byteLength} B${fetched.sha256 ? `, sha256=${fetched.sha256.slice(0, 12)}…` : ''}).`
      );
      busyDownloading = false;
      deps.updateLiveDom();
      await flashMicropythonBytes(
        fetched.bytes,
        fetched.filename,
        fetched.flashOffset,
        fetched.eraseAll,
        fetched.version
      );
    } catch (err: unknown) {
      busyDownloading = false;
      deps.updateLiveDom();
      if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
        const msg = err instanceof Error ? err.message : String(err);
        deviceSession.logError(`[MP-FW] ${msg}`);
        appBus.emit('ui:toast', { msg });
      }
    }
  }

  async function runLocalBinInstall(file: File): Promise<void> {
    const context = deps.getContext();
    const derived = deps.getDerived() || context?.getDerived();
    if (!context || !derived) return;
    const board = derived.board;
    const spec = board.flashProfile?.micropythonFirmware;
    if (!spec) return;

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const check = await verifyMicropythonBinary(bytes, board);
      if (!check.ok) {
        const msg = check.error || 'Invalid MicroPython firmware .bin file.';
        deviceSession.logError(`[MP-FW] ${msg}`);
        appBus.emit('ui:toast', { msg });
        return;
      }
      if (check.sha256Matched) {
        deviceSession.logSystem(
          `[MP-FW] Official MicroPython v${spec.version} SHA-256 verified (${check.sha256?.slice(0, 12)}…).`
        );
      } else if (check.warning) {
        deviceSession.logSystem(`[MP-FW] ${check.warning}`);
      }
      await flashMicropythonBytes(bytes, file.name, check.recommendedOffset, spec.eraseAll, spec.version);
    } catch (err: unknown) {
      if (!(err instanceof Error && (err.name === 'AbortError' || err.name === 'NotFoundError'))) {
        const msg = err instanceof Error ? err.message : String(err);
        deviceSession.logError(`[MP-FW] ${msg}`);
        appBus.emit('ui:toast', { msg });
      }
    }
  }

  function update(derived: DerivedWorkspace): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const board = derived.board;
    const spec = board.flashProfile?.micropythonFirmware;
    const isMicroPython = getCodeProfileMeta(state.codeProfile, board).deployMode === 'micropython-repl';
    const eligible = Boolean(spec && boardHasMicropythonFirmware(board) && isMicroPython);
    const snap = deviceSession.getSnapshot();
    const simActive = snap.portState === 'monitoring' && snap.mode === 'simulator';
    const canFlash = isWebSerialAvailable() || simActive;
    const busy = snap.flashActive || deps.isCompileActive() || busyDownloading;

    // 1. Upload-panel card (always accessible in MicroPython mode so users can install/reset anytime)
    const card = host.querySelector<HTMLElement>('#devMpFwCard');
    if (card) {
      card.classList.toggle('hidden', !eligible);
      const openBtn = card.querySelector<HTMLButtonElement>('#btnDevMpFwOpen');
      const hintEl = card.querySelector<HTMLElement>('#devMpFwCardHint');
      if (openBtn) {
        openBtn.textContent = `🐍 ${t('dev.mpFwOpenInstallerBtn')}`;
        openBtn.disabled = busy;
      }
      if (hintEl && spec) {
        hintEl.textContent = `${spec.variant} · v${spec.version} · ${t('dev.mpFwLicenseNote')}`;
      }
    }

    // 2. Guided installer banner (auto-opened on missing REPL or manually via Upload drawer)
    const banner = host.querySelector<HTMLElement>('#devMpFwBanner');
    if (banner) {
      const showBanner = eligible && bannerOpen;
      banner.classList.toggle('hidden', !showBanner);
      if (showBanner && spec) {
        const titleEl = banner.querySelector<HTMLElement>('#devMpFwTitle');
        const msgEl = banner.querySelector<HTMLElement>('#devMpFwMsg');
        const licEl = banner.querySelector<HTMLElement>('#devMpFwLicense');
        const srvBtn = banner.querySelector<HTMLButtonElement>('#btnDevMpFwServerInstall');
        const dlLink = banner.querySelector<HTMLAnchorElement>('#btnDevMpFwDownload');
        const selBtn = banner.querySelector<HTMLButtonElement>('#btnDevMpFwSelectBin');

        if (titleEl) {
          titleEl.textContent = `🐍 ${t('dev.mpFwBannerTitle', { variant: spec.variant, version: spec.version })}`;
        }
        if (msgEl) {
          msgEl.textContent = replMissingWarning
            ? t('dev.mpFwReplMissing', { board: board.shortName })
            : t('dev.mpFwReadyHint', { board: board.shortName, variant: spec.variant });
        }
        if (licEl) licEl.textContent = t('dev.mpFwLicenseNote');

        const serverHasBin = isServerFirmwareCached(board.id);
        if (srvBtn) {
          srvBtn.classList.toggle('hidden', !serverHasBin);
          srvBtn.textContent = `⚡ ${t('dev.mpFwOneClickBtn', { version: spec.version })}`;
          srvBtn.disabled = busy || !canFlash;
        }
        if (dlLink) {
          dlLink.href = spec.downloadPageUrl;
          dlLink.textContent = `⬇ ${t('dev.mpFwDownloadBtn')}`;
        }
        if (selBtn) {
          selBtn.textContent = `⚡ ${t('dev.mpFwSelectBinBtn')}`;
          selBtn.classList.toggle('btn-primary', !serverHasBin);
          selBtn.classList.toggle('btn-ghost', serverHasBin);
          selBtn.disabled = busy || !canFlash;
        }
      }
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevMpFwOpen')?.addEventListener('click', () => {
      openInstaller(false);
    });
    host.querySelector<HTMLButtonElement>('#btnDevMpFwClose')?.addEventListener('click', () => {
      bannerOpen = false;
      replMissingWarning = false;
      deps.updateLiveDom();
    });
    host.querySelector<HTMLButtonElement>('#btnDevMpFwServerInstall')?.addEventListener('click', () => {
      void runServerOneClickInstall();
    });
    const fileInput = host.querySelector<HTMLInputElement>('#devMpFwFileInput');
    host.querySelector<HTMLButtonElement>('#btnDevMpFwSelectBin')?.addEventListener('click', () => {
      if (!fileInput) return;
      fileInput.value = '';
      fileInput.click();
    });
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (file) void runLocalBinInstall(file);
    });
  }

  return {
    openInstaller,
    notifyReplMissing,
    update,
    bind
  };
}
