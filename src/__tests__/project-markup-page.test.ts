// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: a project of somebody else is opened as a file, a share link and a draft, with markup in every text. Whatever the page shows
// of it, in the workspaces, in dialogs, tooltips, print views and the picture, stays text.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardOf } from '../boards';
import { getDiscretePartDef } from '../core/circuit';
import { encodeDocumentToHashPayload } from '../core/document';
import { PROJECT_FORMAT } from '../core/format/project-format';
import type { Html } from '../core/html';
import { createAiDrawer } from '../extensions/ai-assistant/drawer-view';
import { t } from '../i18n';
import { projectStore, settingsStore } from '../store';
import { appBus } from '../store/bus';
import type { CanvasSelection, CircuitDocument, ProjectDocument, ShieldDocument } from '../types';
import { openProjectCharter } from '../ui/charter';
import { renderCircuitInspectorHtml } from '../ui/circuit/inspector-panel';
import { renderCircuitPalettePanelHtml } from '../ui/circuit/palette-panel';
import { renderFramelessCircuitPartSvg } from '../ui/circuit/part-svg';
import { createMeterState, renderHardwareSchematicOverlay } from '../ui/circuit/schematic-panel';
import { openDraft } from '../ui/draft';
import { closeDialog } from '../ui/layout/dialog';
import { openAboutModal, openSettingsModal, openSvgLibrary } from '../ui/modals';
import { openPrintStopSheet } from '../ui/modals/labsheet';
import { openShareLink } from '../ui/share-link';
import { selectOnCanvas } from '../ui/workbench/canvas-selection';
import { exportMasterSvg } from '../ui/workbench/svg-export';
import { activateWorkspace, type WorkspaceId } from '../workspaces';
import { renderShieldInspectorHtml, renderShieldPaletteHtml } from '../workspaces/views/shield/panels';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { EVIL_TAG, evilIn, evilInHtml, evilInSvg, evilMarkup, withTexts } from './helpers/evil-project';
import { placesOf, withValueAt } from './helpers/format-walk';
import { fullProject } from './helpers/full-project';
import { byId, startApp, toasts } from './helpers/project-app';
import { viaJson } from './helpers/project-file';
import { state } from './helpers/project-state';
import { until } from './helpers/waiting';

const CRAWL_MS = 60_000;
/** Fields that became markup, and all that were shown as text, since the last `startApp()`. */
const became = new Set<string>();
const shown = new Set<string>();
/** Markup around a value that is not there: it shows nothing, never "null". */
const leftOver = new Set<string>();
const LEFT_OVER = />\s*(?:null|undefined|\[object Object\])\s*(?:<|$)|="(?:null|undefined|\[object Object\])"/g;

function look(root: ParentNode, text: string): void {
  for (const field of evilIn(root)) became.add(field);
  for (const { 0: found, index } of text.matchAll(LEFT_OVER)) leftOver.add(text.slice(Math.max(0, index - 80), index + found.length));
  for (const [, field] of text.matchAll(new RegExp(`${EVIL_TAG} title=(?:"|&quot;)([\\w.[\\]*<>]+)(?:"|&quot;)`, 'g'))) shown.add(field);
}

/** Looks at every piece of markup when it is written, also at what the next one replaces. */
const { set: writeMarkup, get: readMarkup } = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
const insertMarkup = Element.prototype.insertAdjacentHTML;
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'innerHTML', {
    configurable: true,
    get: readMarkup,
    set(this: Element, html: string) { writeMarkup!.call(this, html); look(this, html); }
  });
  Element.prototype.insertAdjacentHTML = function (where, html): void { insertMarkup.call(this, where, html); look(this.parentElement ?? this, html); };
});
afterAll(() => {
  Object.defineProperty(Element.prototype, 'innerHTML', { configurable: true, get: readMarkup, set: writeMarkup });
  Element.prototype.insertAdjacentHTML = insertMarkup;
});

let project: ProjectDocument;
let evil: ProjectDocument;
beforeAll(async () => {
  project = viaJson(await fullProject());
  // Names of parts that come with the app are translated, so a part of the project shows its own name only without these keys
  const isKey = (field: string): boolean => /customParts.*\.(?:name|label)Key$/.test(field);
  const untranslated = placesOf(PROJECT_FORMAT, project).filter(({ field }) => isKey(field)).reduce((doc, { keys }) => withValueAt(doc, keys, undefined), project);
  evil = withTexts(untranslated, evilMarkup);
});

let shieldSession: ShieldSessionStore;
beforeEach(async () => {
  ShieldSessionStore.prototype.hydrateForBoard = function (board): void { shieldSession = this; hydrateForBoard.call(this, board); };
  await startApp();
  for (const seen of [became, shown, leftOver]) seen.clear();
});
const { hydrateForBoard } = ShieldSessionStore.prototype;

async function openAsFile(doc: unknown): Promise<void> {
  const input = byId<HTMLInputElement>('projectFileInput');
  const text = JSON.stringify(doc);
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'station.kcomp.json', text: async () => text }] });
  const before = toasts.length + document.querySelectorAll('.toast').length;
  input.dispatchEvent(new Event('change'));
  await until(() => { if (toasts.length + document.querySelectorAll('.toast').length === before && state.projectName === '') throw new Error('not open yet'); });
}
const WAYS: Readonly<Record<string, (doc: ProjectDocument) => Promise<void>>> = {
  'a file': openAsFile,
  'a share link': async (doc) => {
    window.location.hash = `#cfg=${await encodeDocumentToHashPayload(doc)}`;
    expect(await openShareLink()).toEqual({ loaded: true, notes: [] });
  },
  'a draft': async (doc) => {
    localStorage.setItem('kcomp_autosave_v1', JSON.stringify(doc));
    expect(await openDraft()).toEqual({ loaded: true, notes: [] });
  }
};

/** The mouse goes over everything in there, so all its tooltips come up. */
function hoverAll(root: ParentNode): void {
  for (const el of root.querySelectorAll('*')) {
    for (const step of ['enter', 'over', 'move', 'leave']) {
      const bubbles = step === 'over' || step === 'move';
      for (const device of ['pointer', 'mouse']) el.dispatchEvent(new MouseEvent(`${device}${step}`, { bubbles }));
    }
  }
}

async function crawlHardware(): Promise<void> {
  await activateWorkspace('hardware');
  const { parts, nets } = state.circuit!;
  const [{ id: partId }] = parts;
  const [{ id: netId, label: netLabel }] = nets;
  const things: CanvasSelection[] = [
    ...state.active.map(({ instanceId }): CanvasSelection => ({ kind: 'module', instanceId })),
    ...parts.map(({ id }): CanvasSelection => ({ kind: 'part', partId: id })),
    { kind: 'wire', wire: { kind: 'board', wireId: 'wire', netId, netLabel, partId, pinId: '1' } }
  ];
  things.forEach(selectOnCanvas);
  for (const tab of document.querySelectorAll<HTMLElement>('[data-hw-stage], [data-wiring-tab], [data-pin-filter], [data-cat-src]')) tab.click();
  document.querySelector<HTMLElement>('[data-hw-stage="workbench"]')?.click();
  hoverAll(document.body);
}

function openDialogs(): void {
  const withInfo = [...state.active.map(({ compId }) => compId), ...boardOf(state).onboardPeripherals.map(({ id }) => id)];
  const infos = withInfo.map((compId) => (): void => appBus.emit('modal:openComponentInfo', { compId }));
  for (const open of [openProjectCharter, openPrintStopSheet, openAboutModal, openSettingsModal, openSvgLibrary, ...infos]) {
    open();
    for (const dialog of document.querySelectorAll<HTMLElement>('.modal:not(.hidden), [role="dialog"]:not(.hidden)')) closeDialog(dialog);
  }
}

/** The assistant shows what it sends along: the project as Markdown. */
function openAssistant(): void {
  const drawer = createAiDrawer();
  drawer.open();
  byId('btnAiTogglePreview')!.click();
  expect(byId('aiAssistantDrawer')!.textContent).toContain(EVIL_TAG);
  drawer.dispose();
}

async function crawlShield(): Promise<void> {
  await activateWorkspace('shield');
  const { parts: allParts, zones, graphics } = shieldSession.doc!;
  const parts = [...new Map(allParts.map((p) => [`${p.role} ${p.partDefId} ${p.sourceModuleCompId}`, p])).values()];
  const select = (choose: () => void): void => { shieldSession.clearSelection(); choose(); projectStore.recompute(); };
  for (const { id } of parts) select(() => shieldSession.selectPart(id));
  for (const { id } of zones) select(() => { shieldSession.selectedZoneId = id; });
  for (const { id } of graphics) select(() => { shieldSession.selectedGraphicId = id; });
  select(() => {});
  for (const tab of document.querySelectorAll<HTMLElement>('[data-shield-phase], [data-shield-tab]')) tab.click();
  hoverAll(byId('workspaceStage'));
}

async function crawlStage(id: WorkspaceId): Promise<void> {
  await activateWorkspace(id);
  hoverAll(byId('workspaceStage'));
}

/** Where somebody gets to with an open project, and the texts of it that are shown there at every level. Program and Device have none. */
const PLACES: Readonly<Record<string, readonly [crawl: () => Promise<void> | void, shows: readonly string[]]>> = {
  Hardware: [crawlHardware, ['nodes[].circuit.parts[].refDes']],
  Program: [() => crawlStage('program'), []],
  Device: [() => crawlStage('device'), []],
  Shield: [crawlShield, [
    'nodes[].circuit.customFootprints[].name', 'nodes[].circuit.customParts[].name', 'nodes[].circuit.customParts[].pins[].name',
    'nodes[].circuit.nets[].label', 'nodes[].circuit.parts[].refDes', 'nodes[].circuit.parts[].valueLabel',
    'nodes[].shield.graphics[].label', 'nodes[].shield.graphics[].text', 'nodes[].shield.parts[].refDes', 'nodes[].shield.parts[].valueLabel'
  ]],
  // The charter cuts long texts, so these are the ones it shows in full
  'dialogs and print views': [openDialogs, ['name', 'proposal.slogan', 'proposal.userStories', 'proposal.workPackages[].goal']],
  'the assistant': [openAssistant, ['name', 'nodes[].circuit.nets[].label', 'nodes[].circuit.parts[].refDes']]
};

describe('a project with markup in every text', () => {
  it.each(Object.entries(WAYS))('%s: opens, and the page shows text', async (_, open) => {
    await open(evil);
    expect(state.projectName).toContain(EVIL_TAG);
    projectStore.recompute();
    look(document, document.body.innerHTML);
    expect([...became]).toEqual([]);
    expect(shown.size).toBeGreaterThan(0);
  });

  describe.each(['beginner', 'professional'] as const)('level %s', (level) => {
    it.each(Object.entries(PLACES))('%s', async (_, [crawl, shows]) => {
      settingsStore.applyPreset(level, false);
      await openAsFile(evil);
      shown.clear();
      await crawl();
      expect([...shown]).toEqual(expect.arrayContaining([...shows]));
      look(document, document.body.innerHTML);
      expect([...became]).toEqual([]);
      expect([...leftOver]).toEqual([]);
    }, CRAWL_MS);
  });

  it('the picture of the canvas shows it as text', async () => {
    await openAsFile(evil);
    const written = vi.spyOn(XMLSerializer.prototype, 'serializeToString');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:picture', revokeObjectURL: () => {} }));
    exportMasterSvg();
    const svg = written.mock.results.at(-1)!.value as string;
    written.mockRestore();
    expect(svg).toContain(EVIL_TAG);
    expect(evilInSvg(svg)).toEqual([]);
  });
});

describe('should a value without its type ever get past the reader, it is shown as text, too', () => {
  /** Puts markup into every number, choice and name in turn. Draws all that shows it; what cannot be drawn at all shows nothing. */
  function everyPlace(under: string, start: number, draw: (evilPart: unknown) => ReadonlyArray<() => Html | string | null>, whole: unknown): number {
    let drawn = 0;
    const markup = new Set<string>();
    for (const { keys, field, value } of placesOf(PROJECT_FORMAT, project)) {
      if (!field.startsWith(under) || typeof value === 'object') continue;
      for (const show of draw(withValueAt(whole, keys.slice(start), evilMarkup(field)))) {
        let html = '';
        try { html = String(show()); } catch { continue; }
        drawn++;
        if (html.includes(EVIL_TAG)) for (const found of evilInHtml(html)) markup.add(found);
      }
    }
    expect([...markup]).toEqual([]);
    return drawn;
  }

  it('in the circuit', async () => {
    await openAsFile(project);
    settingsStore.applyPreset('professional', false);
    const { supplies, board } = projectStore.getDerived();
    const drawn = everyPlace('nodes[].circuit.', 3, (evilCircuit) => {
      const circuit = evilCircuit as CircuitDocument;
      const overlay = document.createElement('div');
      return [
        ...circuit.parts.map(({ id }) => () => renderCircuitInspectorHtml({ ...state, circuit }, supplies, id, null)),
        ...circuit.parts.map((part) => () => renderFramelessCircuitPartSvg(part, getDiscretePartDef(part.partDefId, circuit.customParts)!, { selected: true, lightTheme: false, pendingPinKey: null })),
        () => renderCircuitPalettePanelHtml(circuit),
        () => { renderHardwareSchematicOverlay(overlay, board, circuit, circuit.parts[0].id, createMeterState(), () => {}); return overlay.innerHTML; }
      ];
    }, project.nodes[0].circuit);
    expect(drawn).toBeGreaterThan(500);
  }, CRAWL_MS);

  it('in the Shield', async () => {
    await openAsFile(project);
    settingsStore.applyPreset('professional', false);
    await activateWorkspace('shield');
    const derived = projectStore.getDerived();
    const caps = getShieldSkillCapabilities('professional');
    const real = shieldSession.doc!;
    const drawn = everyPlace('nodes[].shield.', 3, (evilShield) => {
      const doc = evilShield as ShieldDocument;
      const select = (choose: () => void) => (): Html | null => {
        shieldSession.doc = doc;
        shieldSession.clearSelection();
        choose();
        return renderShieldInspectorHtml(shieldSession, t, derived, caps);
      };
      const samples = [...new Map(doc.parts.map((p) => [`${p.role} ${p.partDefId}`, p])).values()];
      return [
        () => { shieldSession.doc = doc; return renderShieldPaletteHtml(shieldSession, t); },
        ...samples.map(({ id }) => select(() => shieldSession.selectPart(id))),
        ...doc.zones.map(({ id }) => select(() => { shieldSession.selectedZoneId = id; })),
        ...doc.graphics.map(({ id }) => select(() => { shieldSession.selectedGraphicId = id; }))
      ];
    }, project.nodes[0].shield);
    shieldSession.doc = real;
    shieldSession.clearSelection();
    expect(drawn).toBeGreaterThan(500);
  }, CRAWL_MS);
});
