// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace L0 Self-Test (@KTEST) Panel Submodule
import { CATALOG } from '../../../catalog';
import { buildSelfTestSpec, generateSelfTestSketch } from '../../../core/selftest';
import { state, escapeHtml, getProjectSlug } from '../../../core/state';
import {
  deviceSession,
  evaluateSelfTestReport,
  getCompilerProvider,
  isWebSerialAvailable,
  type SelfTestCheckItem,
  type SelfTestSpec
} from '../../../services';
import { appBus, type DerivedWorkspace } from '../../../store/bus';
import { triggerDownload, type DeviceViewHostContext } from './shared';

export interface DeviceSelfTestPanelDeps extends DeviceViewHostContext {
  isCompileActive(): boolean;
  onFlashSelfTestSketch(filename: string, content: string, label: string): void;
}

export interface DeviceSelfTestPanelController {
  update(): void;
  bind(host: HTMLElement): void;
}

export function getCurrentSelfTestSpec(derived: DerivedWorkspace): SelfTestSpec {
  return buildSelfTestSpec({
    board: derived.board,
    catalog: state.catalog || CATALOG,
    active: state.active || [],
    onboard: state.onboard || {},
    dipStates: derived.dipStates,
    netlist: derived.netlist
  });
}

function renderSelfTestItemHtml(item: SelfTestCheckItem): string {
  const icon =
    item.status === 'pass'
      ? '✓'
      : (item.status === 'fail'
          ? '✕'
          : (item.status === 'warn' ? '⚠' : (item.status === 'info' ? '•' : '○')));
  const hintHtml = item.hint ? `<span class="dev-st-hint">${escapeHtml(item.hint)}</span>` : '';
  return `
      <div class="dev-st-row is-${item.status}">
        <span class="dev-st-ico" aria-hidden="true">${icon}</span>
        <span class="dev-st-lbl">${escapeHtml(item.label)}</span>
        <code class="dev-st-detail">${escapeHtml(item.detail)}</code>
        ${hintHtml}
      </div>`;
}

export function createDeviceSelfTestPanel(deps: DeviceSelfTestPanelDeps): DeviceSelfTestPanelController {
  let selfTestPanelOpen = false;

  function update(): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const { t } = context;
    const snap = deviceSession.getSnapshot();
    const derived = deps.getDerived() || context.getDerived();
    const spec = getCurrentSelfTestSpec(derived);
    const report = evaluateSelfTestReport(spec, snap.latestSelfTestFrame);
    const provider = getCompilerProvider();
    const connected = snap.portState === 'monitoring';
    const webSerialOk = isWebSerialAvailable();
    const simActive = connected && snap.mode === 'simulator';
    const protoId = derived.board.flashProfile?.protocol ?? derived.board.targetMeta?.flashProtocol ?? 'none';
    const flashSupported = protoId === 'stk500v1' || protoId === 'esptool' || simActive;

    const toggleBtn = host.querySelector<HTMLButtonElement>('#btnDevSelfTest');
    if (toggleBtn) {
      toggleBtn.classList.toggle('is-active', selfTestPanelOpen);
      toggleBtn.setAttribute('aria-expanded', String(selfTestPanelOpen));
    }
    const stDot = host.querySelector<HTMLElement>('#devSelfTestDot');
    if (stDot) {
      const showDot = report.overall !== 'pending';
      stDot.className = `dev-st-dot${showDot ? ` is-${report.overall}` : ' hidden'}`;
    }

    const panel = host.querySelector<HTMLElement>('#devSelfTestPanel');
    if (!panel) return;
    panel.classList.toggle('hidden', !selfTestPanelOpen);
    if (!selfTestPanelOpen) return;

    const badgeEl = panel.querySelector<HTMLElement>('#devSelfTestBadge');
    if (badgeEl) {
      badgeEl.className = `dev-st-badge is-${report.overall}`;
      const lblKey =
        report.overall === 'pass'
          ? 'dev.selfTestPass'
          : (report.overall === 'fail'
              ? 'dev.selfTestFail'
              : (report.overall === 'warn' ? 'dev.selfTestWarn' : 'dev.selfTestPending'));
      badgeEl.textContent = t(lblKey);
    }

    const metaEl = panel.querySelector<HTMLElement>('#devSelfTestMeta');
    if (metaEl) {
      metaEl.textContent = t('dev.selfTestBusMeta', {
        board: spec.boardShortName,
        sda: spec.i2cPins.sda,
        scl: spec.i2cPins.scl,
        i2c: spec.expectedI2c.length,
        pins: spec.inputPins.length
      });
    }

    const btnFlashSt = panel.querySelector<HTMLButtonElement>('#btnDevSelfTestFlash');
    if (btnFlashSt) {
      btnFlashSt.classList.toggle('hidden', !provider);
      btnFlashSt.disabled =
        !provider || deps.isCompileActive() || snap.flashActive || !flashSupported || (!webSerialOk && !simActive);
    }

    const btnScan = panel.querySelector<HTMLButtonElement>('#btnDevSelfTestScan');
    if (btnScan) {
      btnScan.disabled = !connected || snap.flashActive;
    }

    const btnAct = panel.querySelector<HTMLButtonElement>('#btnDevSelfTestAct');
    if (btnAct) {
      btnAct.classList.toggle('hidden', spec.actuators.length === 0);
      btnAct.disabled = !connected || snap.flashActive;
    }

    const listEl = panel.querySelector<HTMLElement>('#devSelfTestList');
    if (listEl) {
      if (report.items.length === 0) {
        listEl.innerHTML = `<div class="dev-st-empty">${escapeHtml(t('dev.selfTestEmptyBoard'))}</div>`;
      } else {
        listEl.innerHTML = report.items.map(renderSelfTestItemHtml).join('');
      }
    }

    const noteEl = panel.querySelector<HTMLElement>('#devSelfTestFootNote');
    if (noteEl) {
      if (spec.actuators.length > 0 && spec.deadmanPin) {
        noteEl.textContent = t('dev.selfTestDeadmanNote', { pin: spec.deadmanPin.label });
      } else {
        noteEl.textContent = t('dev.selfTestStandaloneNote');
      }
    }
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevSelfTest')?.addEventListener('click', () => {
      selfTestPanelOpen = !selfTestPanelOpen;
      update();
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestClose')?.addEventListener('click', () => {
      selfTestPanelOpen = false;
      update();
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestFlash')?.addEventListener('click', () => {
      const context = deps.getContext();
      if (!context) return;
      const d = deps.getDerived() || context.getDerived();
      const spec = getCurrentSelfTestSpec(d);
      const sketch = generateSelfTestSketch(spec);
      deps.onFlashSelfTestSketch('kcomp_selftest.ino', sketch, 'L0 Self-Test');
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestScan')?.addEventListener('click', () => {
      if (!deviceSession.isConnected()) return;
      void deviceSession.sendText('SCAN');
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestAct')?.addEventListener('click', () => {
      if (!deviceSession.isConnected()) return;
      void deviceSession.sendText('ACT');
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestCopy')?.addEventListener('click', async () => {
      const context = deps.getContext();
      if (!context) return;
      const d = deps.getDerived() || context.getDerived();
      const sketch = generateSelfTestSketch(getCurrentSelfTestSpec(d));
      try {
        await navigator.clipboard.writeText(sketch);
        appBus.emit('ui:toast', { msg: context.t('dev.selfTestCopied') });
      } catch {
        appBus.emit('ui:toast', { msg: context.t('dev.selfTestDownloadTitle') });
      }
    });

    host.querySelector<HTMLButtonElement>('#btnDevSelfTestDownload')?.addEventListener('click', () => {
      const context = deps.getContext();
      if (!context) return;
      const d = deps.getDerived() || context.getDerived();
      const sketch = generateSelfTestSketch(getCurrentSelfTestSpec(d));
      triggerDownload(`${getProjectSlug(d.board.id)}_selftest_l0.ino`, sketch, 'text/plain;charset=utf-8');
    });
  }

  return {
    update,
    bind
  };
}
