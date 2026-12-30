// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #163 the Linked Section View in the Shield Workspace: Both Grips by Mouse, Finger & Keys, Jumps From the List, a Grey Part & a
// Finding, Skill Levels, Three Languages, and That Nothing of It Is Saved. Without matchMedia the lines jump instead of gliding.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { html } from '../core/html';
import { computeShieldCopperPours, createDefaultGndZone, createShieldFromBoard, gapAtCellUm, resolveAllPads } from '../core/shield';
import { loadLocale, setLocale, t } from '../i18n';
import { settingsStore } from '../store';
import { appBus } from '../store/bus';
import type { DerivedWorkspace } from '../types';
import { serializeProjectDocument } from '../store/project';
import { buildShareLink } from '../ui/share-link';
import type { WorkspaceContext, WorkspaceModule } from '../workspaces/types';
import { createShieldWorkspaceModule } from '../workspaces/views/shield/index';
import { gapMapSvg } from '../workspaces/views/shield/section/draw-plan';
import { computeCutLayout, type CutLayout } from '../workspaces/views/shield/section/layout';
import { buildCutModel, type CutModel } from '../workspaces/views/shield/section/model';
import { createShieldSectionHost } from '../workspaces/views/shield/section-host';
import { ShieldSessionStore } from '../workspaces/views/shield/session-store';
import { getShieldSkillCapabilities } from '../workspaces/views/shield/skill-capabilities';
import { C11, circuitOf, ESP32, KCOMP, padOf, placedAt, stackOf, withModules } from './helpers/section-scenes';
import { pointer } from './helpers/shield-touch-env';
import { derive, state, useBoard } from './helpers/project-state';

type Level = 'beginner' | 'intermediate' | 'professional';

const q = <T extends Element = HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};
const all = (sel: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(sel)];
const click = (sel: string): void => q(sel).click();
const text = (sel: string): string => q(sel).textContent!.replace(/\s+/g, ' ').trim();

const grip = (name: 'a' | 'b'): HTMLElement => q(`[data-cut-grip="${name}"]`);
const sectionPicture = (): SVGElement => q('[data-cut-svg="section"]');
const planPicture = (): SVGElement => q('[data-cut-svg="plan"]');
const reading = (): string => text('[data-cut-read]');
const layers = (): string => text('[data-cut-layers]');
const faces = (): number => document.querySelectorAll('[data-cut-faces] path').length;

/** Pin 1 of the upright resistor sits right above the tallest capacitor of the K-Comp V2, pin 2 is 10.16 mm further down. */
const R1 = circuitOf(KCOMP, { r1: ['resistor'] });
const shieldWithR1 = () =>
  placedAt(withModules(KCOMP, createShieldFromBoard(KCOMP), [], R1), { r1: { xUm: C11.xUm, yUm: C11.yUm + 5_080, rotationDeg: 90 } });

let mod: WorkspaceModule | null = null;
/** The session of the open workspace. */
let store: ShieldSessionStore;
let board = KCOMP;
const project = (): DerivedWorkspace => ({ ...derive(), board });

const originalWidth = window.innerWidth;
/** Sections of the bottom nav the workspace has asked for. */
const asked: string[] = [];
function open(level: Level = 'professional'): void {
  settingsStore.applyPreset(level, false);
  settingsStore.setFeature('shieldWorkspace', true, false);
  const hydrate = vi.spyOn(ShieldSessionStore.prototype, 'hydrateForBoard');
  const host = document.createElement('div');
  document.body.appendChild(host);
  mod = createShieldWorkspaceModule();
  mod.mount(host, {
    getDerived: project, getActiveNodeId: () => 'main', switchWorkspace: async (id) => id, openHardwareCodeTab: () => {}, setSection: (id) => { asked.push(id); }, t
  });
  store = hydrate.mock.contexts[0] as ShieldSessionStore;
  hydrate.mockRestore();
}
const isDrawn = (): Promise<void> => vi.waitFor(() => expect(faces()).toBeGreaterThan(0), { timeout: 20_000 });
async function openSection(level?: Level): Promise<void> {
  open(level);
  click('.shield-canvas-hud [data-view-mode="section"]');
  await isDrawn();
}

/** Model and scale of the pictures as the view has them, for its sizes without a real layout: 600 × 520 px. */
function pictureOf(axis: 'x' | 'y' = 'x'): { model: CutModel; l: CutLayout } {
  const { board, doc, assembly, pours, cachedPads: pads } = store;
  const model = buildCutModel({ board: board!, doc: doc!, assembly: assembly!, pours: pours?.islands ?? [], pads });
  return { model, l: computeCutLayout(model, axis, 600, 520) };
}
const atA = (): number => +grip('a').getAttribute('aria-valuenow')!;
const lineUm = (): number => store.section.atUm!;
const press = (name: 'a' | 'b', key: string, extra: KeyboardEventInit = {}): KeyboardEvent => {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra });
  grip(name).dispatchEvent(ev);
  return ev;
};
const wheel = (on: Element, deltaY: number, extra: WheelEventInit = {}): WheelEvent => {
  const ev = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true, ...extra });
  on.dispatchEvent(ev);
  return ev;
};
function drag(el: Element, from: number, to: number, type = 'mouse'): void {
  pointer(el, 'pointerdown', { x: 300, y: from }, type);
  for (const k of [0.5, 1]) pointer(el, 'pointermove', { x: 300, y: from + (to - from) * k }, type);
  pointer(el, 'pointerup', { x: 300, y: to }, type);
}
const clickAt = (el: Element, x: number, y: number): void => {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
};

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  board = KCOMP;
  useBoard('kcomp-v2');
  asked.length = 0;
  Object.assign(state, { boardId: 'kcomp-v2', active: [], circuit: R1, shield: shieldWithR1() });
  setLocale('en', false);
});
afterEach(() => {
  mod?.unmount();
  mod = null;
  state.shield = null;
  setLocale('en', false);
  settingsStore.applyPreset('professional', false);
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalWidth });
});

describe('#163 opening the section view', () => {
  it('replaces the 2.5D view: three views, the canvas makes room, and the hint names what the mouse does', async () => {
    await openSection();
    expect(all('.shield-canvas-hud [data-view-mode]').map((b) => b.dataset.viewMode)).toEqual(['2d', '3d', 'section']);
    expect(q('.shield-canvas-hud [data-view-mode="section"]').classList.contains('active')).toBe(true);
    expect([q('.shield-canvas').classList.contains('hidden'), q('[data-shield-3d-slot]').classList.contains('hidden')]).toEqual([true, true]);
    expect(text('[data-shield-shortcut-hint]')).toBe(t('shield.cutHint'));
    click('[data-view-mode="2d"]');
    expect([q('.shield-canvas').classList.contains('hidden'), q('[data-shield-section-slot]').classList.contains('hidden')]).toEqual([false, true]);
  });

  it('begins at the tightest place and names it, with ≈ for the heights and lead lengths that are model values', async () => {
    await openSection();
    expect(lineUm()).toBeNull();
    expect(text('[data-cut-caption="a"]')).toMatch(/^Section A–A · Y 677\.6 mil · ≈ −0\.9 mm · R1 ↔ C11_S \(47µ\)/);
    expect(reading()).toContain('≈ −0.9 mm');
    expect(reading()).toContain('Lead R1.1 ↔ C11_S (47µ)');
    expect(reading()).toContain('The height of C11_S (47µ) is a model value, not measured. Assumed: the lead sticks out 0.9 mm.');
    expect(text('[data-cut-legend]')).toContain('≈');
    expect(document.querySelectorAll('[data-cut-side] *').length, 'what is not cut stays visible').toBeGreaterThan(50);
  });

  it('draws again only what changes: the pale rest and the list stand still while the line moves', async () => {
    await openSection();
    const [side, plan, spot] = [q('[data-cut-side]').firstChild, q('[data-cut-plan]').firstChild, q('[data-cut-spot]')];
    const cut = q('[data-cut-faces]').innerHTML;
    press('a', 'ArrowDown', { shiftKey: true });
    expect(q('[data-cut-faces]').innerHTML).not.toBe(cut);
    expect([q('[data-cut-side]').firstChild, q('[data-cut-plan]').firstChild, q('[data-cut-spot]')]).toEqual([side, plan, spot]);
  });
});

describe('#163 grip A moves the cut, grip B the height', () => {
  it('by mouse: the line follows the pointer and catches a stop that is near', async () => {
    await openSection();
    const { model, l } = pictureOf();
    const start = l.atToPx(C11.yUm);
    // A place without a stop nearby, so nothing catches the line there
    const free = [40, 48, 56, 64, 72, 80].map((d) => start + d).find((y) => model.stops.x.every((s) => Math.abs(l.atToPx(s.atUm) - y) > 6))!;
    drag(grip('a'), start, free);
    expect(lineUm()).toBeCloseTo(l.pxToAt(free), -1);
    const row = model.stops.x.find((s) => s.partIds.length > 0 && Math.abs(s.atUm - C11.yUm) > 5_000)!.atUm;
    drag(grip('a'), l.atToPx(lineUm()), l.atToPx(row) + 3);
    expect(lineUm(), 'caught by the row of pins').toBe(row);
    // The mouse may take the line anywhere in the plan
    drag(planPicture(), 100, 111);
    expect(Math.abs(lineUm() - l.pxToAt(111))).toBeLessThanOrEqual(5 / l.k);
    expect(document.activeElement).toBe(grip('a'));
  });

  it('by finger: only the grip drags, the picture scrolls, and a tap sets the line', async () => {
    await openSection();
    const { l } = pictureOf();
    drag(planPicture(), 60, 120, 'touch');
    expect(lineUm()).toBeNull();
    pointer(planPicture(), 'pointerdown', { x: 200, y: 140 });
    clickAt(planPicture(), 200, 140);
    expect(Math.abs(lineUm() - l.pxToAt(140))).toBeLessThanOrEqual(9 / l.k);
    drag(grip('a'), 140, 170, 'touch');
    expect(Math.abs(lineUm() - l.pxToAt(170))).toBeLessThanOrEqual(12 / l.k);
  });

  it('by keys: 0.1 mm, 1 mm, the next stop and both ends, read aloud as a slider', async () => {
    await openSection();
    grip('a').focus();
    const first = atA();
    expect(press('a', 'ArrowUp').defaultPrevented).toBe(true);
    expect(atA()).toBeCloseTo(first + 0.1, 3);
    press('a', 'ArrowLeft');
    press('a', 'ArrowDown', { shiftKey: true });
    expect(atA()).toBeCloseTo(first - 1, 3);
    press('a', 'PageUp');
    expect(lineUm(), 'back at the capacitor').toBe(C11.yUm);
    expect(grip('a').getAttribute('aria-valuetext')).toContain('R1 ↔ C11_S (47µ)');
    expect(text('[data-cut-status]')).toContain('Lead R1.1 ↔ C11_S (47µ)');
    press('a', 'Home');
    expect(atA()).toBe(0);
    press('a', 'End');
    expect(atA()).toBe(+grip('a').getAttribute('aria-valuemax')!);
    expect(['role', 'aria-orientation', 'tabindex'].map((a) => grip('a').getAttribute(a))).toEqual(['slider', 'vertical', '0']);
  });

  it('keys of the grips never reach the tools of the canvas, and shortcuts with Ctrl pass through', async () => {
    await openSection();
    const seen = vi.fn();
    document.addEventListener('keydown', seen);
    press('a', 'ArrowUp');
    press('b', 'PageDown');
    expect(seen).not.toHaveBeenCalled();
    expect(press('a', 'ArrowUp', { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', seen);
  });

  it('the wheel leafs through the section and stops at the places worth a look; Ctrl leaves the zoom to the browser', async () => {
    await openSection();
    expect(wheel(sectionPicture(), 100, { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(lineUm()).toBeNull();
    expect(wheel(sectionPicture(), 100).defaultPrevented).toBe(true);
    expect(lineUm()).toBeCloseTo(C11.yUm + 500, 0);
    wheel(sectionPicture(), -400);
    expect(lineUm(), 'does not jump over the capacitor').toBe(C11.yUm);
  });

  it('grip B lowers the plan from height to height: copper, below the Shield, the lower board', async () => {
    await openSection();
    expect(text('[data-cut-caption="b"]')).toBe('View from above');
    const names: string[] = [];
    for (let i = 0; i < 12; i++) {
      press('b', 'PageDown');
      names.push(text('[data-cut-caption="b"]'));
    }
    const seen = names.map((n) => n.replace(/^Section B–B · /, ''));
    for (const level of ['cutLevelCopperTop', 'cutLevelShield', 'cutLevelCopperBottom', 'cutLevelLeads', 'cutLevelBase']) {
      expect(seen.some((n) => n.endsWith(t(`shield.${level}`))), level).toBe(true);
    }
    expect(store.section.zUm, 'ends in the lower board').toBeLessThan(0);
    press('b', 'End');
    expect([store.section.zUm, text('[data-cut-caption="b"]')]).toEqual([null, 'View from above']);
    wheel(planPicture(), 100);
    expect(store.section.zUm).not.toBeNull();
  });
});

describe('#163 jumps to a place', () => {
  it('a click on a grey part cuts there, a click on the cut only marks the place for the layers', async () => {
    await openSection();
    const { model, l } = pictureOf();
    // From the right edge on, the first part that the pointer calls grey
    const words = (): string => text('[data-cut-look="section"]');
    let at: readonly [number, number] = [0, 0];
    for (let x = 560; x > 60 && !words().includes(t('shield.cutJump')); x -= 7) {
      at = [x, l.zToPx(5_000)];
      pointer(sectionPicture(), 'pointermove', { x: at[0], y: at[1] }, 'mouse');
    }
    const grey = model.parts.find((p) => p.kind !== 'board' && words().includes(p.name))!;
    expect(grey, words()).toBeDefined();
    clickAt(sectionPicture(), ...at);
    expect(lineUm()).not.toBe(C11.yUm);
    expect(lineUm()).toBeGreaterThan(grey.bounds.minY);
    expect(lineUm()).toBeLessThan(grey.bounds.maxY);
    expect(words(), 'now it is cut').not.toContain(t('shield.cutJump'));
    const now = lineUm();
    clickAt(sectionPicture(), l.sToPx(50_000), l.zToPx(-800));
    expect(lineUm()).toBe(now);
    expect(layers()).toContain('Board K-Comp V2');
  });

  it('pointing at a part names it and frames it in both pictures, and leaves no trace afterwards', async () => {
    await openSection();
    const { l } = pictureOf();
    pointer(planPicture(), 'pointermove', { x: l.sToPx(C11.xUm), y: l.atToPx(C11.yUm + 5_080) }, 'mouse');
    expect(text('[data-cut-look="plan"]')).toContain('R1');
    expect(document.querySelectorAll('.cut-frame-mark').length).toBe(2);
    pointer(planPicture(), 'pointerleave', { x: 0, y: 0 }, 'mouse');
    expect(document.querySelectorAll('.cut-frame-mark, .cut-tip').length).toBe(0);
  });

  it('the list leads to each tight spot, also lengthwise, and marks where the line is', async () => {
    await openSection();
    const spots = all('[data-cut-spot]');
    expect(spots.length).toBeGreaterThan(3);
    expect(spots[0].textContent).toBe('R1 ↔ C11_S (47µ)≈\u00a0−0.9\u00a0mm');
    const { model } = pictureOf();
    for (const axis of ['x', 'y'] as const) {
      click(`button[data-cut-axis="${axis}"]`);
      for (const [i, spot] of spots.entries()) {
        q('[data-shield-section-slot]').scrollTop = 500;
        q(`[data-cut-spot="${i}"]`).click();
        expect(q('[data-shield-section-slot]').scrollTop, 'the pictures come into view').toBe(0);
        const { xUm, yUm } = model.spots[i];
        expect([store.section.atUm, store.section.nearUm], spot.textContent!).toEqual(axis === 'x' ? [yUm, xUm] : [xUm, yUm]);
        expect(reading(), 'the value of the list is the value of the cut').toContain(spot.querySelector('em')!.textContent!.replace(/\s+/g, ' '));
      }
    }
  });

  it('what a jump or a click has marked no longer counts once the line moves on', async () => {
    await openSection();
    const { l } = pictureOf();
    click('[data-cut-spot="0"]');
    expect(reading()).toContain('Gap at this place');
    click('button[data-cut-axis="y"]'); // along the other direction the same number would be another place
    expect([store.section.nearUm, reading().startsWith('Smallest gap in this cut')]).toEqual([null, true]);
    click('button[data-cut-axis="x"]');
    click('[data-cut-spot="0"]');
    const atGap = layers();
    clickAt(sectionPicture(), l.sToPx(50_000), l.zToPx(-800));
    expect(layers(), 'the layers at the click').not.toContain('C11_S');
    press('a', 'ArrowUp');
    press('a', 'ArrowDown');
    expect(layers(), 'the layers at the gap again').toBe(atGap);
  });

  it('turning the line keeps the place: R1 above C11 is there from the side and from the front', async () => {
    await openSection();
    click('button[data-cut-axis="y"]');
    expect(all('button[data-cut-axis]').map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(text('[data-cut-caption="a"]')).toMatch(/^Section A–A · X 787\.\d mil · ≈ −0\.9 mm/);
    expect(Math.abs(lineUm() - C11.xUm)).toBeLessThan(200);
    // On the turned sheet, up is towards larger x
    const before = lineUm();
    press('a', 'ArrowUp');
    expect(lineUm() - before).toBeCloseTo(100, 3);
    click('button[data-cut-axis="x"]');
    expect(Math.abs(lineUm() - C11.yUm)).toBeLessThan(200);
  });

  it('a finding of the pre-flight coach opens the view exactly there: R1 above C11', async () => {
    open();
    store.section.axis = 'y';
    click('[data-shield-phase="check"]');
    const card = all('[data-coach-focus]').find((c) => c.textContent!.includes('R1.1') && c.textContent!.includes('C11_S'))!;
    const button = card.querySelector<HTMLElement>('[data-coach-section]')!;
    expect(button.textContent).toBe('Show in section');
    button.click();
    expect(store.viewMode).toBe('section');
    await isDrawn();
    expect(store.section).toMatchObject({ axis: 'y', atUm: C11.xUm, nearUm: C11.yUm });
    expect(reading()).toContain('≈ −0.9 mm');
    expect(reading()).toContain('Lead R1.1 ↔ C11_S (47µ)');
    // The other lead of the same resistor lies on the same line
    all('[data-coach-section]').find((b) => b.parentElement!.textContent!.includes('R1.2'))!.click();
    const pin2 = padOf(store.doc!, 'R1.2');
    expect(store.section).toMatchObject({ atUm: C11.xUm, nearUm: pin2.yUm });
    expect(reading()).toContain('Lead R1.2');
  });

  it.each(['wing-carrier-70x76', 'compact-carrier-35x72'])('%s: a relay below the DevKit is shown there with the height the coach names (#159)', async (preset) => {
    board = ESP32;
    useBoard(ESP32.id);
    const circuit = circuitOf(ESP32, { k1: ['relay'] });
    const shield = placedAt(withModules(ESP32, createShieldFromBoard(ESP32, preset), [], circuit), { k1: { xUm: 12_700, yUm: 34_500, rotationDeg: 0 } });
    Object.assign(state, { boardId: ESP32.id, circuit, shield });
    open();
    click('[data-shield-phase="check"]');
    const cards = all('[data-coach-focus]').filter((c) => c.querySelector('.shield-badge')!.textContent === 'MECHANICS');
    expect(cards.map((c) => c.querySelector('strong')!.textContent)).toEqual(['No room below the ESP32-S3 DevKit']);
    expect(cards[0].textContent).toContain('K1 (SRD-05V) needs 4.20 mm more room below the ESP32-S3 DevKit.');
    cards[0].querySelector<HTMLElement>('[data-coach-section]')!.click();
    await isDrawn();
    expect(store.section).toMatchObject({ atUm: 34_500, nearUm: 12_700 });
    expect(reading()).toContain('−4.2 mm');
    expect(reading()).not.toContain('≈');
    expect(all('[data-cut-spot]').map((b) => b.textContent)).toEqual(['ESP32-S3 DevKit ↔ K1−4.2\u00a0mm']);
    expect(q('[data-cut-spot]').getAttribute('aria-current')).toBe('true');
    click('button[data-cut-axis="y"]');
    expect(reading()).toContain('−4.2 mm');
  });

  it('on a phone the finding also brings the board into view, and the view has its own way back to 2D', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 });
    open();
    mod!.onViewportChange!({ size: 'compact' });
    mod!.onSectionChange!('check');
    asked.length = 0;
    click('[data-coach-section]');
    expect([asked, store.viewMode]).toEqual([['board'], 'section']);
    await isDrawn();
    expect(text('[data-cut-caption="a"]')).toContain('R1 ↔ C11_S (47µ)');
    click('[data-cut-back]');
    expect([store.viewMode, q('.shield-canvas').classList.contains('hidden')]).toEqual(['2d', false]);
  });

  it('only findings about heights, covered joints and wire vias without room lead to the section', () => {
    open();
    click('[data-shield-phase="check"]');
    const withButton = all('[data-coach-section]').map((b) => store.preflight!.issues.find((i) => i.id === b.dataset.coachSection)!);
    expect(withButton.length).toBeGreaterThan(0);
    for (const i of withButton) {
      expect(i.category === 'mechanics' || i.code === 'DRC_COVERED_JOINT' || i.code === 'DRC_VIA_NO_ROOM', i.code).toBe(true);
      expect([typeof i.xUm, typeof i.yUm]).toEqual(['number', 'number']);
    }
  });
});

describe('#163 the same picture on every level', () => {
  it('Beginner has grip A, the grey parts, the gap and the list; the rest begins at Intermediate', async () => {
    const extras = ['[data-cut-grip="b"]', '[data-cut-map]', '[data-cut-layers]'];
    const pictures: string[] = [];
    for (const level of ['beginner', 'intermediate', 'professional'] as const) {
      await openSection(level);
      expect(extras.map((sel) => document.querySelector(sel) !== null), level).toEqual(extras.map(() => level !== 'beginner'));
      expect([all('[data-cut-grip="a"]').length, all('[data-cut-spot]').length > 0, reading().includes('−0.9')], level).toEqual([1, true, true]);
      pictures.push(q('[data-cut-side]').innerHTML);
      mod!.unmount();
      document.body.innerHTML = '';
      state.shield = shieldWithR1();
    }
    expect(new Set(pictures).size).toBe(1);
    mod = null;
  });

  it('the wheel over the plan moves the line where there is no height to move', async () => {
    await openSection('beginner');
    wheel(planPicture(), 100);
    expect([lineUm(), store.section.zUm]).toEqual([C11.yUm + 500, null]);
  });

  it('the map of the gaps is off at first, and touching parts are not drawn as overlapping', async () => {
    await openSection();
    expect([q('[data-cut-map]').getAttribute('aria-pressed'), q('[data-cut-gaps]').innerHTML]).toEqual(['false', '']);
    click('[data-cut-map]');
    expect(q('[data-cut-map]').getAttribute('aria-pressed')).toBe('true');
    const area = (cls: string): number => (q('[data-cut-gaps]').querySelector(`.${cls}`)?.getAttribute('d') ?? '').length;
    expect(area('is-warn')).toBeGreaterThan(0);
    expect(area('is-err'), 'the lead of R1').toBeGreaterThan(0);
    // Copper makes the Shield 35 µm thicker: in the model the capacitors stand in it, in the picture they only touch it
    const bare = createShieldFromBoard(KCOMP);
    const { board, doc, assembly } = stackOf(KCOMP, { ...bare, zones: [createDefaultGndZone(bare, 'B.Cu')] });
    const { map } = buildCutModel({ board, doc, assembly, pours: computeShieldCopperPours(doc, board).islands, pads: resolveAllPads(doc) });
    const lowest = Math.min(...Array.from({ length: map.rows * map.columns }, (_, i) => gapAtCellUm(map, i % map.columns, Math.floor(i / map.columns))));
    expect(Math.round(lowest)).toBe(-35);
    expect(String(gapMapSvg(map))).toContain('is-warn');
    expect(String(gapMapSvg(map))).not.toContain('is-err');
    expect(text('[data-cut-legend]')).toContain(t('shield.cutKeyOverlap'));
  });
});

describe('#163 words in all languages', () => {
  it.each(['en', 'de', 'sq'])('%s: every text is translated', async (lang) => {
    await loadLocale(lang);
    setLocale(lang, false);
    await openSection();
    click('[data-cut-map]');
    press('b', 'PageDown');
    const html = q('[data-shield-section-slot]').innerHTML;
    expect(html).not.toMatch(/shield\.[a-z]/);
    expect(html).toContain(t('shield.cutAcross'));
    expect(text('.shield-canvas-hud [data-view-mode="section"]')).toBe({ en: 'Section', de: 'Schnitt', sq: 'Prerje' }[lang]);
    expect(html).not.toMatch(/undefined|NaN/);
  });
});

describe('#163 the view belongs to the session', () => {
  it('neither the project nor the share link nor undo knows about it', async () => {
    await openSection();
    const before = [JSON.stringify(serializeProjectDocument()), (await buildShareLink()).url, JSON.stringify(state.shield)];
    click('[data-cut-map]');
    press('a', 'PageDown');
    press('b', 'PageDown');
    click('button[data-cut-axis="y"]');
    const after = [JSON.stringify(serializeProjectDocument()), (await buildShareLink()).url, JSON.stringify(state.shield)];
    expect(after.map((v, i) => v === before[i])).toEqual([true, true, true]);
    expect(mod!.history!.canUndo()).toBe(false);
  });

  it('the place stays on the way to 2D and back and after an edit; a new design begins at its own tightest place', async () => {
    await openSection();
    press('a', 'ArrowDown', { shiftKey: true });
    const at = lineUm();
    click('[data-view-mode="2d"]');
    click('[data-view-mode="section"]');
    expect(lineUm()).toBe(at);
    state.circuit = null;
    mod!.onProjectChange!(project());
    await isDrawn();
    expect([lineUm(), all('[data-cut-spot]').some((s) => s.textContent!.includes('R1'))]).toEqual([at, false]);
    state.shield = null;
    mod!.onProjectChange!(project());
    expect(store.section).toEqual({ axis: 'x', atUm: null, zUm: null, nearUm: null, showMap: false });
  });
});

describe('#163 when the view cannot be loaded', () => {
  it('goes back to 2D and says why, unless the user has left already', async () => {
    vi.doMock('../workspaces/views/shield/section/index', () => { throw new Error('offline'); });
    const toasts: string[] = [];
    const off = appBus.on('ui:toast', ({ msg }) => { toasts.push(msg); });
    const session = new ShieldSessionStore();
    session.hydrateForBoard(KCOMP);
    const slot = document.createElement('div');
    const onLeave = vi.fn(() => { session.viewMode = '2d'; });
    const make = () => createShieldSectionHost(session, {
      getSlot: () => slot, getContext: () => ({ t }) as unknown as WorkspaceContext, getCaps: () => getShieldSkillCapabilities('professional'), renderLoadingHtml: (x) => html`${x}`, onLeave
    });
    session.viewMode = 'section';
    make().ensure();
    expect(slot.textContent).toBe(t('shield.cutLoading'));
    await vi.waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(toasts).toEqual([t('shield.cutLoadFailed')]);
    session.viewMode = 'section';
    make().ensure();
    session.viewMode = '3d';
    await new Promise((done) => setTimeout(done, 30));
    expect([onLeave.mock.calls.length, toasts.length, session.viewMode]).toEqual([1, 1, '3d']);
    off();
    vi.doUnmock('../workspaces/views/shield/section/index');
  });
});
