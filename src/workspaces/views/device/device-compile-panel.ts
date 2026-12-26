// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Compile, Health-Check & Diagnostics Panel Submodule
import { escapeHtml } from '../../../core/html';
import { state } from '../../../core/state';
import { isCompiledCodeProfile } from '../../../core/code-profiles';
import {
  boardSupportsUsbasp,
  createIHexArtifact,
  deviceSession,
  getCompilerProvider,
  isWebSerialAvailable,
  isWebUsbAvailable,
  type CompileMemoryUsage,
  type CompileRequest,
  type CompileResult,
  type CompilerHealthStatus,
  type FlashResetPreference,
  type IHexFirmwareArtifact,
  type WebUsbDeviceLike
} from '../../../services';
import type { BoardProfile } from '../../../types';
import { appBus, type DerivedWorkspace } from '../../../store/bus';
import { settingsStore } from '../../../store/settings';
import {
  extractSketchLibraries,
  formatByteCount,
  formatExternalProgrammerCli,
  renderDiagnosticRowHtml,
  renderMemoryMeterHtml,
  triggerBinaryDownload,
  type DeviceViewHostContext
} from './shared';

export interface CustomCompileRequest {
  filename: string;
  content: string;
  label?: string;
}

export interface DeviceCompilePanelDeps extends DeviceViewHostContext {
  getResetPreference(): FlashResetPreference;
  acquireUsbaspForGesture?: (board: BoardProfile) => Promise<WebUsbDeviceLike | null>;
  flashViaUsbasp?: (board: BoardProfile, artifact: IHexFirmwareArtifact, dev?: WebUsbDeviceLike | null) => Promise<void>;
}

export interface DeviceCompilePanelController {
  isCompileActive(): boolean;
  getLastHealth(): CompilerHealthStatus | null;
  refreshHealth(): void;
  update(): void;
  runCompileFlow(alsoFlash: boolean, customRequest?: CustomCompileRequest): Promise<void>;
  bind(host: HTMLElement): void;
  unmount(): void;
}

function buildCurrentCompileRequest(derived: DerivedWorkspace): CompileRequest {
  const invoked = appBus.invoke('codegen:getSketch');
  const source = typeof invoked === 'string' && invoked.length > 0 ? invoked : (state.latestSketch || '');
  return {
    boardId: derived.board.id,
    mcu: derived.board.mcu.id,
    codeProfile: state.codeProfile,
    files: [{ path: 'main.ino', content: source }],
    libraries: extractSketchLibraries(source),
    optimizeForSize: false
  };
}

export function createDeviceCompilePanel(deps: DeviceCompilePanelDeps): DeviceCompilePanelController {
  let compilerHealth: CompilerHealthStatus | null = null;
  let compilerChecking = false;
  let compileActive = false;
  let compileAbortController: AbortController | null = null;
  let healthAbortController: AbortController | null = null;
  let lastCompileResult: CompileResult | null = null;
  let compilePanelVisible = false;

  function update(): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const snap = deviceSession.getSnapshot();
    const derived = deps.getDerived() || context.getDerived();
    const board = derived.board;
    const provider = getCompilerProvider();
    const webSerialOk = isWebSerialAvailable();
    const simActive = snap.portState === 'monitoring' && snap.mode === 'simulator';
    const protoId = board.flashProfile?.protocol ?? board.targetMeta?.flashProtocol ?? 'none';
    const isExtProgrammer = protoId === 'external-programmer';
    const flashSupported = protoId === 'stk500v1' || protoId === 'esptool' || simActive;

    // 1. Pending ?compiler= URL confirmation banner
    const urlBanner = host.querySelector<HTMLElement>('#devCompilerUrlBanner');
    if (urlBanner) {
      const pendingUrl = settingsStore.getPendingCompilerUrl();
      if (pendingUrl) {
        urlBanner.classList.remove('hidden');
        const urlCode = urlBanner.querySelector<HTMLElement>('#devPendingCompilerUrl');
        if (urlCode) urlCode.textContent = pendingUrl;
      } else {
        urlBanner.classList.add('hidden');
      }
    }

    // 2. Server Health Chip (in Upload panel) + compact status dot on Upload & Reset toggle button
    const chipBtn = host.querySelector<HTMLButtonElement>('#btnDevCompilerChip');
    const optsDot = host.querySelector<HTMLElement>('#devUploadOptsDot');
    const statusCls = !provider
      ? 'is-serverless'
      : (compilerChecking ? 'is-checking' : (compilerHealth?.online ? 'is-online' : 'is-offline'));
    if (optsDot) {
      optsDot.className = `dev-srv-dot ${statusCls}`;
    }
    if (chipBtn) {
      chipBtn.className = 'dev-compiler-chip';
      if (!provider) {
        chipBtn.innerHTML = `<span class="dev-srv-dot" aria-hidden="true"></span><span>${escapeHtml(t('dev.compilerServerless'))}</span>`;
        chipBtn.title = t('dev.compilerChipTitleServerless');
      } else if (compilerChecking) {
        chipBtn.classList.add('is-checking');
        chipBtn.innerHTML = `<span class="dev-srv-dot" aria-hidden="true"></span><span>${escapeHtml(provider.name)} · ${escapeHtml(t('dev.compilerChecking'))}</span>`;
        chipBtn.title = t('dev.compilerChipTitle');
      } else if (compilerHealth?.online) {
        const lat = compilerHealth.latencyMs !== undefined ? ` · ${compilerHealth.latencyMs} ms` : '';
        chipBtn.classList.add('is-online');
        chipBtn.innerHTML = `<span class="dev-srv-dot" aria-hidden="true"></span><span>${escapeHtml(provider.name)}${escapeHtml(lat)}</span>`;
        chipBtn.title = t('dev.compilerChipTitle');
      } else {
        chipBtn.classList.add('is-offline');
        chipBtn.innerHTML = `<span class="dev-srv-dot" aria-hidden="true"></span><span>${escapeHtml(provider.name)} · ${escapeHtml(t('dev.compilerOffline'))}</span>`;
        chipBtn.title = compilerHealth?.message || t('dev.compilerChipTitle');
      }
    }

    // 3. Verify & Build+Flash buttons (only visible for compiled profiles when a CompilerProvider is active)
    const isCompiled = isCompiledCodeProfile(state.codeProfile, board);
    const boardMissing = Boolean(
      provider && compilerHealth?.online && compilerHealth.boards?.length && !compilerHealth.boards.includes(board.id)
    );
    const missingTitle = boardMissing
      ? t('dev.compilerBoardMissing', { board: board.shortName, server: provider!.name, boards: compilerHealth!.boards!.join(', ') })
      : '';
    const btnVerify = host.querySelector<HTMLButtonElement>('#btnDevVerify');
    if (btnVerify) {
      btnVerify.classList.toggle('hidden', !provider || !isCompiled);
      btnVerify.disabled = !provider || !isCompiled || compileActive || snap.flashActive;
      btnVerify.title = !isCompiled ? t('dev.compileNotNeededMicroPython') : (missingTitle || t('dev.verifyTitle'));
    }

    const btnBuildFlash = host.querySelector<HTMLButtonElement>('#btnDevBuildFlash');
    if (btnBuildFlash) {
      btnBuildFlash.classList.toggle('hidden', !provider || !isCompiled);
      const usbaspDirect = isExtProgrammer && boardSupportsUsbasp(board) && isWebUsbAvailable();
      if (usbaspDirect) {
        btnBuildFlash.innerHTML = `⚡ ${escapeHtml(t('dev.usbaspBuildFlash'))} <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span>`;
        btnBuildFlash.disabled = !provider || !isCompiled || compileActive || snap.flashActive;
      } else if (isExtProgrammer) {
        btnBuildFlash.innerHTML = `⬇ ${escapeHtml(t('dev.extProgBuildAndDownload'))}`;
        btnBuildFlash.disabled = !provider || !isCompiled || compileActive || snap.flashActive;
      } else {
        btnBuildFlash.innerHTML = `⚡ ${escapeHtml(t('dev.buildFlash'))} <span class="dev-beta-badge">${escapeHtml(t('dev.flashBetaBadge'))}</span>`;
        btnBuildFlash.disabled =
          !provider || !isCompiled || compileActive || snap.flashActive || !flashSupported || (!webSerialOk && !simActive);
      }
      btnBuildFlash.title = !isCompiled ? t('dev.compileNotNeededMicroPython') : (missingTitle || t('dev.buildFlashTitle'));
    }

    const extBanner = host.querySelector<HTMLElement>('#devExtProgBanner');
    if (extBanner) {
      extBanner.classList.toggle('hidden', !isExtProgrammer);
      if (isExtProgrammer) {
        const programmer = board.flashProfile?.programmerName || 'ISP';
        const compiledArt = lastCompileResult?.ok ? lastCompileResult.artifacts[0] : undefined;
        const filename = compiledArt?.filename || board.compile?.outputFilename || `${board.id}.hex`;
        const cliCmd = formatExternalProgrammerCli(board, filename);
        const titleEl = extBanner.querySelector<HTMLElement>('#devExtProgTitle');
        const cliEl = extBanner.querySelector<HTMLElement>('#devExtProgCli');
        const hintEl = extBanner.querySelector<HTMLElement>('#devExtProgHint');
        const dlBtn = extBanner.querySelector<HTMLButtonElement>('#btnDevExtProgDownload');
        const cpBtn = extBanner.querySelector<HTMLButtonElement>('#btnDevExtProgCopyCli');
        if (titleEl) titleEl.textContent = `🔌 ${t('dev.extProgBannerTitle', { programmer })}`;
        if (cliEl) cliEl.textContent = cliCmd;
        if (hintEl) hintEl.textContent = compiledArt ? '' : t('dev.extProgNoBuildYet', { programmer });
        if (dlBtn) {
          dlBtn.textContent = `⬇ ${t('dev.extProgDownloadHex', { file: filename })}`;
          dlBtn.disabled = compileActive || (!compiledArt && !provider);
        }
        if (cpBtn) {
          cpBtn.textContent = `📋 ${t('dev.extProgCopyCli')}`;
          cpBtn.disabled = !cliCmd;
        }
      }
    }

    // 4. Target chip text
    const targetChip = host.querySelector<HTMLElement>('.dev-target-chip');
    if (targetChip) {
      const proto = !isCompiled ? 'RAW-REPL' : (board.targetMeta?.flashProtocol || 'none').toUpperCase();
      targetChip.textContent = `${board.shortName} · ${proto}`;
    }

    // 5. Compile Status / Memory / Diagnostics Panel
    const panel = host.querySelector<HTMLElement>('#devCompilePanel');
    if (panel) {
      if (!compilePanelVisible && !compileActive) {
        panel.classList.add('hidden');
      } else {
        panel.classList.remove('hidden');
        panel.classList.toggle('is-busy', compileActive);
        panel.classList.toggle('is-ok', !compileActive && Boolean(lastCompileResult?.ok));
        panel.classList.toggle('is-err', !compileActive && Boolean(lastCompileResult && !lastCompileResult.ok));

        const statusEl = panel.querySelector<HTMLElement>('#devCompileStatus');
        const memEl = panel.querySelector<HTMLElement>('#devCompileMem');
        const diagsEl = panel.querySelector<HTMLElement>('#devCompileDiags');
        const cancelBtn = panel.querySelector<HTMLButtonElement>('#btnDevCompileCancel');
        const closeBtn = panel.querySelector<HTMLButtonElement>('#btnDevCompileClose');

        if (cancelBtn) cancelBtn.classList.toggle('hidden', !compileActive);
        if (closeBtn) closeBtn.classList.toggle('hidden', compileActive);

        if (compileActive) {
          if (statusEl) {
            statusEl.textContent = t('dev.compilingMsg', { board: board.shortName });
          }
          if (memEl) memEl.innerHTML = '';
          if (diagsEl) diagsEl.innerHTML = '';
        } else if (lastCompileResult) {
          const res = lastCompileResult;
          const errCount = res.diagnostics.filter((d) => d.severity === 'error').length;
          const warnCount = res.diagnostics.filter((d) => d.severity === 'warning').length;
          if (statusEl) {
            if (res.ok) {
              const cacheTag = res.cacheHit ? ` · ${t('dev.compileCached')}` : '';
              const warnTag = warnCount > 0 ? ` · ${t('dev.compileWarnCount', { count: warnCount })}` : '';
              statusEl.textContent = `${t('dev.compileOk', { ms: res.durationMs })}${cacheTag}${warnTag}`;
            } else if (res.error && errCount === 0) {
              statusEl.textContent = `${t('dev.compileFailed')}: ${res.error}`;
            } else {
              statusEl.textContent = t('dev.compileFailSummary', { errors: errCount, warnings: warnCount });
            }
          }

          if (memEl) {
            const mem: CompileMemoryUsage | undefined = res.memory;
            if (mem) {
              memEl.innerHTML =
                renderMemoryMeterHtml('Flash', mem.flashUsed, mem.flashMax) +
                renderMemoryMeterHtml('RAM', mem.ramUsed, mem.ramMax);
              memEl.classList.remove('hidden');
            } else {
              memEl.innerHTML = '';
              memEl.classList.add('hidden');
            }
          }

          if (diagsEl) {
            if (res.diagnostics.length > 0) {
              diagsEl.innerHTML = res.diagnostics.map(renderDiagnosticRowHtml).join('');
              diagsEl.classList.remove('hidden');
            } else {
              diagsEl.innerHTML = '';
              diagsEl.classList.add('hidden');
            }
          }
        }
      }
    }
  }

  function refreshHealth(): void {
    if (healthAbortController) {
      healthAbortController.abort();
      healthAbortController = null;
    }
    const provider = getCompilerProvider();
    if (!provider) {
      compilerHealth = null;
      compilerChecking = false;
      update();
      return;
    }
    const ac = new AbortController();
    healthAbortController = ac;
    compilerChecking = true;
    update();

    void provider
      .checkHealth(ac.signal)
      .then((status) => {
        if (healthAbortController !== ac) return;
        healthAbortController = null;
        compilerChecking = false;
        compilerHealth = status;
        update();
        deps.updateLiveDom();
      })
      .catch(() => {
        if (healthAbortController !== ac) return;
        healthAbortController = null;
        compilerChecking = false;
        update();
      });
  }

  async function runCompileFlow(
    alsoFlash: boolean,
    customRequest?: CustomCompileRequest
  ): Promise<void> {
    const context = deps.getContext();
    if (!context || compileActive) return;
    const provider = getCompilerProvider();
    if (!provider) {
      appBus.emit('ui:toast', { msg: context.t('dev.compilerRequiredToast') });
      return;
    }

    const d = deps.getDerived() || context.getDerived();
    const targetBoard = d.board;
    if (!customRequest && !isCompiledCodeProfile(state.codeProfile, targetBoard)) {
      const msg = context.t('dev.compileNotNeededMicroPython');
      deviceSession.logSystem(`[INFO] ${msg}`);
      appBus.emit('ui:toast', { msg });
      return;
    }
    const req: CompileRequest = customRequest
      ? {
          boardId: targetBoard.id,
          mcu: targetBoard.mcu.id,
          codeProfile: state.codeProfile,
          files: [{ path: customRequest.filename, content: customRequest.content }],
          libraries: extractSketchLibraries(customRequest.content),
          optimizeForSize: false
        }
      : buildCurrentCompileRequest(d);
    const ac = new AbortController();
    // Acquire WebUSB USBasp device BEFORE async compile so Chrome's click gesture stays valid!
    const isExtUsbasp =
      alsoFlash &&
      (targetBoard.flashProfile?.protocol ?? targetBoard.targetMeta?.flashProtocol) === 'external-programmer' &&
      boardSupportsUsbasp(targetBoard) &&
      isWebUsbAvailable() &&
      Boolean(deps.acquireUsbaspForGesture && deps.flashViaUsbasp);
    let preAcquiredUsbasp: WebUsbDeviceLike | null = null;
    if (isExtUsbasp) {
      try {
        preAcquiredUsbasp = await deps.acquireUsbaspForGesture!(targetBoard);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'NotFoundError') return;
        appBus.emit('ui:toast', { msg: err instanceof Error ? err.message : String(err) });
        return;
      }
    }
    compileAbortController = ac;
    compileActive = true;
    compilePanelVisible = true;
    lastCompileResult = null;
    update();
    deps.updateLiveDom();

    deviceSession.logSystem(
      `[BUILD] Compiling ${req.files[0]?.path || 'main.ino'} for ${targetBoard.shortName} via ${provider.name}…`
    );

    try {
      const result = await provider.compile(req, { signal: ac.signal });
      lastCompileResult = result;
      compileActive = false;
      compileAbortController = null;
      appBus.emit('device:compileResult', {
        ok: result.ok,
        boardId: targetBoard.id,
        codeProfile: state.codeProfile,
        sourceCode: req.files[0]?.content || '',
        diagnostics: result.diagnostics,
        ...(result.error ? { error: result.error } : {})
      });

      if (result.ok) {
        const memNote = result.memory
          ? ` · Flash ${formatByteCount(result.memory.flashUsed)}/${formatByteCount(result.memory.flashMax)} · RAM ${formatByteCount(result.memory.ramUsed)}/${formatByteCount(result.memory.ramMax)}`
          : '';
        const cacheNote = result.cacheHit ? ' (cached)' : '';
        deviceSession.logSystem(`[BUILD] Succeeded in ${result.durationMs} ms${cacheNote}${memNote}.`);
        for (const diag of result.diagnostics) {
          if (diag.severity === 'warning') {
            deviceSession.logSystem(`[BUILD WARN] ${diag.file}:${diag.line}: ${diag.message}`);
          }
        }
      } else {
        const errCount = result.diagnostics.filter((dg) => dg.severity === 'error').length;
        deviceSession.logError(
          `[BUILD FAILED] ${result.error || `${errCount} compiler error(s) in ${targetBoard.shortName}.`}`
        );
        for (const diag of result.diagnostics) {
          deviceSession.logError(`[${diag.severity.toUpperCase()}] ${diag.file}:${diag.line}: ${diag.message}`);
        }
      }

      update();
      deps.updateLiveDom();

      if (!result.ok) {
        appBus.emit('ui:toast', { msg: context.t('dev.compileFailed') });
        return;
      }

      if (!alsoFlash) {
        appBus.emit('ui:toast', { msg: context.t('dev.compileOk', { ms: result.durationMs }) });
        return;
      }

      const targetProto = targetBoard.flashProfile?.protocol ?? targetBoard.targetMeta?.flashProtocol ?? 'none';
      if (targetProto === 'external-programmer') {
        if (isExtUsbasp && deps.flashViaUsbasp) {
          const ihexArt =
            result.firmwareArtifact?.format === 'ihex'
              ? result.firmwareArtifact
              : (result.artifacts[0]
                  ? createIHexArtifact(new TextDecoder().decode(result.artifacts[0].data), result.artifacts[0].filename, targetBoard.id)
                  : null);
          if (ihexArt) {
            await deps.flashViaUsbasp(targetBoard, ihexArt, preAcquiredUsbasp);
            return;
          }
        }
        const art = result.artifacts[0];
        if (art) {
          triggerBinaryDownload(art.filename, art.data);
          appBus.emit('ui:toast', { msg: context.t('dev.extProgDownloadHex', { file: art.filename }) });
        }
        return;
      }

      if (!result.firmwareArtifact) {
        deviceSession.logError('[BUILD] Server returned ok=true without a flashable firmware artifact.');
        appBus.emit('ui:toast', { msg: context.t('dev.compileNoArtifact') });
        return;
      }

      const autoResetDipId = targetBoard.flashProfile?.autoResetDipSwitchId;
      const s1 = autoResetDipId !== undefined
        ? d.dipStates.find((dip) => dip.id === autoResetDipId)
        : undefined;

      const flashRes = await deviceSession.flashArtifact(result.firmwareArtifact, targetBoard, {
        verify: targetBoard.flashProfile?.supportsVerify ?? true,
        resetPreference: deps.getResetPreference(),
        autoResetDipOff: Boolean(s1 && !s1.on)
      });
      appBus.emit('ui:toast', {
        msg: context.t('dev.flashSuccess', { bytes: flashRes.bytesWritten, board: targetBoard.shortName })
      });
    } catch (err: unknown) {
      compileActive = false;
      compileAbortController = null;
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const isCancel = err instanceof Error && err.name === 'NotFoundError';
      if (isAbort) {
        deviceSession.logSystem('[BUILD] Compilation canceled.');
        if (!lastCompileResult) compilePanelVisible = false;
      } else if (!isCancel) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!lastCompileResult) {
          lastCompileResult = {
            ok: false,
            durationMs: 0,
            diagnostics: [],
            artifacts: [],
            error: msg
          };
        }
        appBus.emit('ui:toast', { msg });
      }
      update();
      deps.updateLiveDom();
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevCompilerChip')?.addEventListener('click', () => appBus.emit('modal:openSettings', { section: 'compile' }));
    host.querySelector<HTMLButtonElement>('#btnDevVerify')?.addEventListener('click', () => { void runCompileFlow(false); });
    host.querySelector<HTMLButtonElement>('#btnDevBuildFlash')?.addEventListener('click', () => { void runCompileFlow(true); });
    host.querySelector<HTMLButtonElement>('#btnDevCompileCancel')?.addEventListener('click', () => { compileAbortController?.abort(); });
    host.querySelector<HTMLButtonElement>('#btnDevCompileClose')?.addEventListener('click', () => { compilePanelVisible = false; update(); });
    host.querySelector<HTMLButtonElement>('#btnDevConfirmCompilerUrl')?.addEventListener('click', () => {
      const added = settingsStore.confirmPendingCompilerUrl();
      const context = deps.getContext();
      if (added && context) appBus.emit('ui:toast', { msg: context.t('compiler.urlConfirmActivated', { label: added.label }) });
      update();
    });
    host.querySelector<HTMLButtonElement>('#btnDevExtProgDownload')?.addEventListener('click', () => {
      const art = lastCompileResult?.ok ? lastCompileResult.artifacts[0] : undefined;
      if (art) triggerBinaryDownload(art.filename, art.data);
      else void runCompileFlow(true);
    });
    host.querySelector<HTMLButtonElement>('#btnDevExtProgCopyCli')?.addEventListener('click', () => {
      const ctx = deps.getContext();
      const d = deps.getDerived() || ctx?.getDerived();
      if (!d || !ctx) return;
      const art = lastCompileResult?.ok ? lastCompileResult.artifacts[0] : undefined;
      const cli = formatExternalProgrammerCli(d.board, art?.filename);
      if (!cli) return;
      void navigator.clipboard?.writeText(cli);
      appBus.emit('ui:toast', { msg: ctx.t('dev.extProgCliCopied') });
    });
    host.querySelector<HTMLButtonElement>('#btnDevDismissCompilerUrl')?.addEventListener('click', () => {
      settingsStore.dismissPendingCompilerUrl();
      update();
    });
  }

  function unmount(): void {
    compileAbortController?.abort();
    compileAbortController = null;
    healthAbortController?.abort();
    healthAbortController = null;
    compileActive = false;
    compilerChecking = false;
  }

  return {
    isCompileActive: () => compileActive,
    getLastHealth: () => compilerHealth,
    refreshHealth,
    update,
    runCompileFlow,
    bind,
    unmount
  };
}
