// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #91 Workspace mobile contract: what every descriptor has to declare, and that a declaration alone is enough
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import de from '../i18n/de';
import en from '../i18n/en';
import sq from '../i18n/sq';
import { settingsStore, uiSessionStore } from '../store';
import { appBus } from '../store/bus';
import { CAPABILITY_IDS } from '../types';
import {
  WORKSPACES,
  activateWorkspace,
  getActiveWorkspace,
  initWorkspaceShell,
  resetWorkspaceShell,
  type WorkspaceDescriptor,
  type WorkspaceId,
  type WorkspaceMobileSpec,
  type WorkspaceModule
} from '../workspaces';
import { lacksRequirement, setCapabilityProbe } from '../workspaces/requirements';
import { resetArchEnv } from './helpers/test-env';
import { until } from './helpers/waiting';

/** Everything the contract asks of one `mobile` spec, as readable complaints. */
function contractErrors(id: string, spec: WorkspaceMobileSpec | undefined): string[] {
  if (!spec) return [`${id}: no mobile spec`];
  const errors: string[] = [];
  const ids = spec.sections.map((s) => s.id);
  if (new Set(ids).size !== ids.length) errors.push(`${id}: duplicate section id`);
  if (ids.length > 5) errors.push(`${id}: more than five sections`);
  if (spec.defaultSection !== undefined && !ids.includes(spec.defaultSection)) errors.push(`${id}: unknown default section`);
  const keys = [...spec.sections.map((s) => s.labelKey), ...(spec.hintKey ? [spec.hintKey] : [])];
  for (const key of keys) {
    for (const [lang, strings] of Object.entries({ en: en.strings, de: de.strings, sq: sq.strings })) {
      if (!(strings as Record<string, string>)[key]) errors.push(`${id}: ${key} missing in ${lang}`);
    }
  }
  if (Object.values(spec.support).some((s) => s !== 'full') && !spec.hintKey) errors.push(`${id}: hintKey required`);
  for (const cap of [...(spec.requires ?? []), ...spec.sections.flatMap((s) => s.requires ?? [])]) {
    if (!CAPABILITY_IDS.includes(cap)) errors.push(`${id}: unknown capability ${cap}`);
  }
  return errors;
}

const section = (id: string, labelKey = 'mobile.board', extra = {}) => ({ id, labelKey, icon: '<path d="M4 4h16"/>', ...extra });

describe('#91 workspace mobile contract', () => {
  it('holds for every registered workspace', () => {
    expect(WORKSPACES.flatMap((w) => contractErrors(w.id, w.mobile))).toEqual([]);
  });

  it('would catch each way to break it', () => {
    const full = { compact: 'full', medium: 'full' } as const;
    expect(contractErrors('x', undefined)).toEqual(['x: no mobile spec']);
    expect(contractErrors('x', { support: full, sections: [section('a'), section('a')] })).toEqual(['x: duplicate section id']);
    expect(contractErrors('x', { support: full, sections: [...'abcdef'].map((c) => section(c)) })).toEqual(['x: more than five sections']);
    expect(contractErrors('x', { support: full, sections: [section('a')], defaultSection: 'b' })).toEqual(['x: unknown default section']);
    expect(contractErrors('x', { support: full, sections: [section('a', 'mobile.nope')] })).toHaveLength(3);
    expect(contractErrors('x', { support: { compact: 'full', medium: 'viewer' }, sections: [] })).toEqual(['x: hintKey required']);
    expect(contractErrors('x', { support: full, sections: [], requires: ['teleport' as never] })).toEqual(['x: unknown capability teleport']);
  });

  it('declares sections only where a tap has an effect: Hardware panels, Device and Shield sections', () => {
    const declared = Object.fromEntries(WORKSPACES.map((w) => [w.id, w.mobile.sections.map((s) => s.id)]));
    expect(declared).toEqual({
      hardware: ['board', 'parts', 'wiring', 'code'],
      program: [],
      device: ['monitor', 'plotter', 'flash'],
      shield: ['board', '3d', 'phases', 'check']
    });
  });
});

describe('#91 requirement check', () => {
  afterEach(() => setCapabilityProbe(null));

  it('needs a definite "no": unknown and throwing probes count as available', () => {
    expect(lacksRequirement(undefined)).toBe(false);
    expect(lacksRequirement(['wasm'])).toBe(false);
    setCapabilityProbe((id) => (id === 'usb' ? false : undefined));
    expect(lacksRequirement(['wasm'])).toBe(false);
    expect(lacksRequirement(['wasm', 'usb'])).toBe(true);
    setCapabilityProbe(() => { throw new Error('probe'); });
    expect(lacksRequirement(['usb'])).toBe(false);
  });

  it('answers serial, usb and hid from the browser APIs without an injected probe', () => {
    expect(lacksRequirement(['serial'])).toBe(!('serial' in navigator));
    expect(lacksRequirement(['usb'])).toBe(!('usb' in navigator));
    expect(lacksRequirement(['hid'])).toBe(!('hid' in navigator));
  });
});

describe('#91 a workspace registers by declaration only (Enclosure, #80)', () => {
  const calls: string[] = [];
  const mod: WorkspaceModule = {
    id: 'enclosure' as WorkspaceId,
    mount: (container) => { container.textContent = 'enclosure view'; },
    unmount: () => {},
    onProjectChange: () => {},
    onSectionChange: (id) => calls.push(`section:${id}`),
    onViewportChange: ({ size }) => calls.push(`size:${size}`)
  };
  const row: WorkspaceDescriptor = {
    id: 'enclosure' as WorkspaceId,
    icon: '▣',
    labelKey: 'ws.shield',
    titleKey: 'ws.shieldTitle',
    status: 'active',
    featureKey: 'plotterFft',
    load: async () => mod,
    mobile: {
      support: { compact: 'viewer', medium: 'viewer' },
      sections: [section('model', 'mobile.board', { requires: ['webgl2'] }), section('print', 'mobile.parts'), section('dfm', 'mobile.code')],
      requires: ['wasm', 'worker'],
      hintKey: 'toast.langSwitched'
    }
  };
  const nav = (): HTMLElement => document.querySelector<HTMLElement>('#mobileNav')!;
  const navBtn = (id: string): HTMLElement => nav().querySelector<HTMLElement>(`[data-section="${id}"]`)!;
  const banner = (): HTMLElement => document.querySelector<HTMLElement>('#workspaceBanner')!;
  const currentSections = (): string[] =>
    Array.from(nav().querySelectorAll<HTMLElement>('[aria-current]')).map((el) => el.dataset.section!);
  const resizeTo = (width: number): void => {
    vi.stubGlobal('innerWidth', width);
    window.dispatchEvent(new Event('resize'));
  };

  beforeEach(() => {
    vi.stubGlobal('innerWidth', 390);
    calls.length = 0;
    WORKSPACES.push(row);
    resetArchEnv('esp32-s3-devkit');
    document.body.insertAdjacentHTML('beforeend', `
      <button id="btnWorkspaceMenu" class="hidden" aria-expanded="false"></button>
      <div id="workspaceBanner" class="hidden"></div>
      <nav id="mobileNav"></nav>`);
    settingsStore.applyPreset('professional', false);
    // jsdom has no Worker, which the capability service (#93) reports as missing.
    setCapabilityProbe(() => true);
    initWorkspaceShell();
  });
  afterEach(() => {
    setCapabilityProbe(null);
    resetWorkspaceShell();
    WORKSPACES.splice(WORKSPACES.indexOf(row), 1);
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('appears in the workspace sheet, brings its own nav and gets section and viewport changes', async () => {
    document.getElementById('btnWorkspaceMenu')!.click();
    document.querySelector<HTMLElement>('.sheet [data-mws-id="enclosure"]')!.click();
    await until(() => expect(document.getElementById('workspaceStage')!.textContent).toBe('enclosure view'));
    expect(getActiveWorkspace()).toBe('enclosure');
    expect(Array.from(nav().querySelectorAll<HTMLElement>('[data-section]')).map((el) => el.dataset.section)).toEqual(['model', 'print', 'dfm']);
    expect(currentSections()).toEqual(['model']);
    expect(calls).toEqual(['size:compact', 'section:model']);

    navBtn('dfm').click();
    expect(calls.at(-1)).toBe('section:dfm');
    expect(currentSections()).toEqual(['dfm']);
    expect(document.body.dataset.wsSection).toBe('dfm');
    expect(uiSessionStore.get().workspaceSections).toEqual({ enclosure: 'dfm' });

    calls.length = 0;
    resizeTo(1280);
    expect(calls).toEqual(['size:expanded']);
    resizeTo(844);
    expect(calls).toEqual(['size:expanded', 'size:medium', 'section:dfm']);
    resizeTo(390);
    expect(calls.slice(3)).toEqual(['size:compact', 'section:dfm']);
  });

  it('reads the support level of the size class: a workspace that is full on medium shows its hint on compact only', async () => {
    const { support } = row.mobile;
    row.mobile.support = { compact: 'viewer', medium: 'full' };
    try {
      await activateWorkspace('enclosure');
      const shownAt = (width: number): boolean => { resizeTo(width); return !banner().classList.contains('hidden'); };
      expect([390, 599, 600, 1023, 1280].map(shownAt)).toEqual([true, true, false, false, false]);
    } finally {
      row.mobile.support = support;
    }
  });

  it('shows the viewer hint as a closable banner below the desktop width only, and never blocks the view', async () => {
    expect(banner().classList.contains('hidden')).toBe(true);
    await activateWorkspace('enclosure');
    expect(banner().classList.contains('hidden')).toBe(false);
    expect(banner().querySelector('.mobile-banner-msg')!.textContent).toBe(en.strings['toast.langSwitched']);
    expect(document.getElementById('workspaceStage')!.textContent).toBe('enclosure view');

    resizeTo(1280);
    expect(banner().classList.contains('hidden')).toBe(true);
    resizeTo(390);
    expect(banner().classList.contains('hidden')).toBe(false);

    banner().querySelector<HTMLElement>('.mobile-banner-close')!.click();
    expect(banner().classList.contains('hidden')).toBe(true);
    await activateWorkspace('hardware');
    await activateWorkspace('enclosure');
    expect(banner().classList.contains('hidden'), 'stays closed for this visit').toBe(true);
  });

  it('disables a section whose requirement is missing, says why and opens the next usable one', async () => {
    setCapabilityProbe((id) => (id === 'webgl2' || id === 'wasm' ? false : undefined));
    const toast = vi.fn();
    const off = appBus.on('ui:toast', toast);
    try {
      await activateWorkspace('enclosure');
      expect(navBtn('model').getAttribute('aria-disabled')).toBe('true');
      expect(navBtn('print').hasAttribute('aria-disabled')).toBe(false);
      expect(currentSections()).toEqual(['print']);
      expect(calls).toEqual(['size:compact', 'section:print']);
      // The workspace itself lacks `wasm`: one more sentence in the banner, the view is there all the same.
      expect(banner().textContent).toContain('Shield PCB needs a feature this browser does not support.');
      expect(document.getElementById('workspaceStage')!.textContent).toBe('enclosure view');

      navBtn('model').click();
      expect(toast).toHaveBeenCalledWith({ msg: 'Board needs a feature this browser does not support.', opts: null });
      expect(currentSections()).toEqual(['print']);
      expect(calls).not.toContain('section:model');
    } finally {
      off();
    }
  });
});
