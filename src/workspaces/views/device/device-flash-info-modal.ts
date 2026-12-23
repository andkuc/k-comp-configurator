// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Device Workspace Browser Flash Compatibility & Diagnostics Info Modal Submodule
import { escapeHtml } from '../../../core/state';
import { isWebHidAvailable, isWebSerialAvailable, isWebUsbAvailable } from '../../../services';
import type { DeviceViewHostContext } from './shared';

export interface DeviceFlashInfoModalController {
  isOpen(): boolean;
  reopen(): void;
  bind(host: HTMLElement): void;
  unmount(): void;
}

export function createDeviceFlashInfoModal(deps: DeviceViewHostContext): DeviceFlashInfoModalController {
  let flashInfoModalOpen = false;
  let flashInfoEscHandler: ((ev: KeyboardEvent) => void) | null = null;

  function closeModal(): void {
    flashInfoModalOpen = false;
    deps.getHost()?.querySelector<HTMLElement>('#devFlashInfoModal')?.classList.add('hidden');
    if (flashInfoEscHandler) {
      document.removeEventListener('keydown', flashInfoEscHandler);
      flashInfoEscHandler = null;
    }
  }

  function renderModalBody(): void {
    const host = deps.getHost();
    const context = deps.getContext();
    if (!host || !context) return;
    const bodyEl = host.querySelector<HTMLElement>('#devFlashInfoBody');
    if (!bodyEl) return;
    const { t: tr } = context;
    const serialNow = isWebSerialAvailable();
    const hidNow = isWebHidAvailable();
    const usbNow = isWebUsbAvailable();
    const secureNow = typeof window !== 'undefined' && Boolean(window.isSecureContext);

    const chip = (ok: boolean, label: string): string =>
      `<span class="dev-cap-chip ${ok ? 'is-ok' : 'is-no'}">${ok ? '✓' : '✕'} ${escapeHtml(label)}</span>`;

    bodyEl.innerHTML = `
        <p class="dev-info-lead">${escapeHtml(tr('dev.flashInfoIntro'))}</p>

        <div class="dev-cap-check-row" aria-label="${escapeHtml(tr('dev.flashInfoDetectLabel'))}">
          <span class="dev-cap-check-lbl">${escapeHtml(tr('dev.flashInfoDetectLabel'))}</span>
          ${chip(serialNow, `Web Serial: ${serialNow ? tr('dev.flashInfoYes') : tr('dev.flashInfoNo')}`)}
          ${chip(hidNow, `WebHID: ${hidNow ? tr('dev.flashInfoYes') : tr('dev.flashInfoNo')}`)}
          ${chip(usbNow, `WebUSB: ${usbNow ? tr('dev.flashInfoYes') : tr('dev.flashInfoNo')}`)}
          ${chip(secureNow, `${tr('dev.flashInfoSecureCtx')}: ${secureNow ? tr('dev.flashInfoYes') : tr('dev.flashInfoNo')}`)}
        </div>

        <h4 class="dev-info-subhead">${escapeHtml(tr('dev.flashInfoBrowserHead'))}</h4>
        <table class="dev-compat-table">
          <thead>
            <tr>
              <th>${escapeHtml(tr('dev.flashInfoColBrowser'))}</th>
              <th>${escapeHtml(tr('dev.flashInfoColSerial'))}</th>
              <th>${escapeHtml(tr('dev.flashInfoColHid'))}</th>
              <th>${escapeHtml(tr('dev.flashInfoColNotes'))}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Chrome / Edge</strong></td>
              <td><span class="dev-compat-ok">✓</span></td>
              <td><span class="dev-compat-ok">✓</span></td>
              <td>${escapeHtml(tr('dev.flashInfoRowChrome'))}</td>
            </tr>
            <tr>
              <td><strong>Android Chrome</strong></td>
              <td><span class="dev-compat-ok">✓</span></td>
              <td><span class="dev-compat-no">✕</span></td>
              <td>${escapeHtml(tr('dev.flashInfoRowAndroid'))}</td>
            </tr>
            <tr>
              <td><strong>Brave / Opera</strong></td>
              <td><span class="dev-compat-ok">✓</span></td>
              <td><span class="dev-compat-warn">~</span></td>
              <td>${escapeHtml(tr('dev.flashInfoRowBrave'))}</td>
            </tr>
            <tr>
              <td><strong>Firefox / Safari</strong></td>
              <td><span class="dev-compat-no">✕</span></td>
              <td><span class="dev-compat-no">✕</span></td>
              <td>${escapeHtml(tr('dev.flashInfoRowFirefox'))}</td>
            </tr>
            <tr>
              <td><strong>iPhone / iPad</strong></td>
              <td><span class="dev-compat-no">✕</span></td>
              <td><span class="dev-compat-no">✕</span></td>
              <td>${escapeHtml(tr('dev.flashInfoRowIos'))}</td>
            </tr>
          </tbody>
        </table>

        <h4 class="dev-info-subhead">${escapeHtml(tr('dev.flashInfoTechHead'))}</h4>
        <ul class="dev-info-list">
          <li><strong>${escapeHtml(tr('dev.flashInfoKcompTitle'))}</strong> ${escapeHtml(tr('dev.flashInfoKcompDesc'))}</li>
          <li><strong>${escapeHtml(tr('dev.flashInfoEspTitle'))}</strong> ${escapeHtml(tr('dev.flashInfoEspDesc'))}</li>
          <li><strong>${escapeHtml(tr('dev.flashInfoLinuxTitle'))}</strong> ${escapeHtml(tr('dev.flashInfoLinuxDesc'))}</li>
          <li><strong>${escapeHtml(tr('dev.flashInfoContextTitle'))}</strong> ${escapeHtml(tr('dev.flashInfoContextDesc'))}</li>
        </ul>

        <p class="dev-info-foot-note">${escapeHtml(tr('dev.flashInfoAlwaysWorks'))}</p>`;
  }

  function openModal(): void {
    const host = deps.getHost();
    if (!host) return;
    renderModalBody();
    const modal = host.querySelector<HTMLElement>('#devFlashInfoModal');
    if (!modal) return;
    flashInfoModalOpen = true;
    modal.classList.remove('hidden');
    if (flashInfoEscHandler) {
      document.removeEventListener('keydown', flashInfoEscHandler);
    }
    flashInfoEscHandler = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && flashInfoModalOpen) {
        closeModal();
      }
    };
    document.addEventListener('keydown', flashInfoEscHandler);
  }

  function bind(host: HTMLElement): void {
    host.querySelector<HTMLButtonElement>('#btnDevFlashInfo')?.addEventListener('click', openModal);
    host.querySelectorAll<HTMLButtonElement>('[data-open-flash-info]').forEach((btn) => {
      btn.addEventListener('click', openModal);
    });
    host.querySelector<HTMLButtonElement>('#btnDevFlashInfoClose')?.addEventListener('click', closeModal);
    host.querySelector<HTMLButtonElement>('#btnDevFlashInfoCloseX')?.addEventListener('click', closeModal);
    host.querySelector<HTMLElement>('#devFlashInfoModal')?.addEventListener('click', (ev) => {
      if (ev.target === ev.currentTarget) {
        closeModal();
      }
    });
  }

  function unmount(): void {
    if (flashInfoEscHandler) {
      document.removeEventListener('keydown', flashInfoEscHandler);
      flashInfoEscHandler = null;
    }
    flashInfoModalOpen = false;
  }

  return {
    isOpen: () => flashInfoModalOpen,
    reopen: () => {
      if (flashInfoModalOpen) openModal();
    },
    bind,
    unmount
  };
}
