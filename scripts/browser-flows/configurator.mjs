// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The configurator in a private browser window: what a flow does in it and what it reads from it. Selectors live here, so that a
// change of the page is one edit and the flows read like the steps of a person. What runs in the page itself is in `in-page.mjs`.
import { CdpPage, callText, waitFor } from '../browser/page.mjs';
import { spotOn } from '../browser/spot.mjs';
import { watchIdle } from './idle.mjs';
import {
  centersOf, countWork, findEmptySpot, findLongestWirePiece, readBoardPage, readCardIds, readErrorBox, readList, readMessage, readShieldCanvas, readTooltip, toDrawing, writeWhereMissing
} from './in-page.mjs';
import { User } from './user.mjs';

const WINDOW = { width: 1600, height: 900 };
const START_TIMEOUT_MS = 30000;
const DRAFT_KEY = 'kcomp_autosave_v1';
const UM_PER_UNIT = { mm: 1000, mil: 25.4 };
/** Professional shows everything, and Auto-Save makes the project readable. */
const FIRST_VISIT = {
  kcomp_settings_v1: JSON.stringify({ basePreset: 'professional' }),
  kcomp_autosave_enabled: '1'
};

/** What of a card, a wire or the canvas is a control of its own. */
const CARD_CONTROLS = '.comp-quick-btn, .comp-rotate-handle, .opt-pin-pad, .kcomp-pin-hit';
const OCCUPIED = '.comp-card-svg, .wire-net-group, .circuit-card-group, [data-dip], .ob-pcb-hit, .kcomp-pin-hit, #boardMount';
const SELECTED = {
  module: '#componentsLayer .comp-card-frame[stroke-width="2.2"]',
  part: '#circuitLayer rect[stroke-dasharray="4,3"]',
  wire: '#circuitWiresLayer [data-del-circuit-wire]'
};

/** The same content in the same words: a file that was opened has its keys in another order, which is no change. */
export function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

export class Configurator {
  /** Opens the app like somebody who has never been there. */
  static async open(port, url, { board = 'kcomp-v2' } = {}) {
    const page = await CdpPage.openPrivate(port);
    const app = new Configurator(page, await watchIdle(page), url);
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Log.enable');
    await page.send('Emulation.setDeviceMetricsOverride', { ...WINDOW, deviceScaleFactor: 1, mobile: false });
    await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: callText(writeWhereMissing, FIRST_VISIT) });
    await page.navigate(`${url}?board=${board}`);
    await app.untilStarted();
    return app;
  }

  constructor(page, untilIdle, address) {
    this.page = page;
    this.address = address;
    this.untilIdle = untilIdle;
    this.user = new User(page, untilIdle);
    /** What the browser reports: exceptions, errors and warnings of the console, files that are missing. */
    this.errors = [];
    /** Questions of the browser (`confirm`) and the answer to the next one. */
    this.questions = [];
    this.answer = null;
    this.watchErrorsOf(page);
    page.on('Page.javascriptDialogOpening', ({ message }) => {
      this.questions.push(message);
      if (this.answer === null) this.errors.push(`a question nobody expected: ${message}`);
      void page.send('Page.handleJavaScriptDialog', { accept: this.answer === true });
    });
  }

  watchErrorsOf(page) {
    page.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => this.errors.push(e.exception?.description ?? e.text));
    page.on('Runtime.consoleAPICalled', ({ type, args }) => {
      if (type === 'error' || type === 'warning') this.errors.push(`console.${type}: ${args.map((a) => a.value ?? a.description).join(' ')}`);
    });
    page.on('Log.entryAdded', ({ entry: { level, text, url = '' } }) => {
      // Every browser asks for this one by itself, the app has none
      if (level === 'error' && !url.endsWith('/favicon.ico')) this.errors.push(`${text} ${url}`.trim());
    });
  }

  /** The page in the window that opens, and somebody to use it. What the browser reports there counts like here. */
  async windowOpenedBy(action) {
    const page = await this.page.windowOpenedBy(action);
    this.watchErrorsOf(page);
    await page.send('Runtime.enable');
    // Reports what has been logged so far, too
    await page.send('Log.enable');
    return { page, user: new User(page, async () => {}) };
  }

  close() { this.page.close(); }

  get isOpen() { return !this.page.closed; }

  async untilStarted() {
    await waitFor(this.page, `document.querySelector('#catalogList .cat-item') && document.querySelector('[data-ws-id]')`, START_TIMEOUT_MS, 'the catalog');
    await this.untilIdle();
  }

  /** `draft`: what stands in the storage instead of the draft the app wrote. */
  async reload({ draft = null } = {}) {
    // Without ?board=, which is a wish for the start and not part of the project
    const address = await this.page.call(() => location.origin + location.pathname);
    // Before the app starts and after it has written its own one for the last time
    const source = draft === null ? '' : callText((key, text) => localStorage.setItem(key, text), DRAFT_KEY, draft);
    const { identifier } = await this.page.send('Page.addScriptToEvaluateOnNewDocument', { source });
    await this.page.navigate(address);
    await this.page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await this.untilStarted();
  }

  /** Follows a share link; `payload` is what stands behind `cfg=`. */
  async visitShareLink(payload) {
    await this.page.navigate('about:blank');
    await this.page.navigate(`${this.address}#cfg=${payload}`);
    await this.untilStarted();
  }

  /** These files of the app cannot be loaded from now on, as without a connection. An empty list brings them back. */
  async loseFiles(patterns) {
    await this.page.send('Network.enable');
    await this.page.send('Network.setCacheDisabled', { cacheDisabled: patterns.length > 0 });
    await this.page.send('Network.setBlockedURLs', { urls: patterns });
  }

  /** Takes a file from the disk, as the dialog of the browser would. */
  async openFile(path) {
    const { root } = await this.page.send('DOM.getDocument');
    const { nodeId } = await this.page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#projectFileInput' });
    await this.page.send('DOM.setFileInputFiles', { nodeId, files: [path] });
    await this.untilIdle();
  }

  /** The browser has reported something, and all of it was to be expected. */
  expectReported(pattern) {
    const reported = this.errors.splice(0);
    if (!reported.length || !reported.every((text) => pattern.test(text))) throw new Error(`expected ${pattern}, the browser reports:\n${reported.join('\n')}`);
  }

  // --- Reading ---------------------------------------------------------------------------------------------------------------

  /** The project as Auto-Save wrote it, `null` when there is nothing worth it. */
  async project() {
    return sortKeys(JSON.parse(await this.page.call((key) => localStorage.getItem(key), DRAFT_KEY) ?? 'null'));
  }

  /** The board with all that is on it. */
  async design() { return (await this.project())?.nodes[0] ?? null; }

  async module(compId) { return (await this.design())?.modules.find((m) => m.compId === compId) ?? null; }

  /** Whether ↶ and ↷ can be pressed. */
  async history() {
    const [undo, redo] = await this.page.call((ids) => ids.map((id) => !document.getElementById(id).disabled), ['btnUndo', 'btnRedo']);
    return { undo, redo };
  }

  count(selector) { return this.page.call((sel) => document.querySelectorAll(sel).length, selector); }

  /** The things that look selected on the canvas. */
  async selection() {
    const counts = await Promise.all(Object.values(SELECTED).map((sel) => this.count(sel)));
    return Object.keys(SELECTED).flatMap((kind, i) => Array(counts[i]).fill(kind));
  }

  /** All on the page that depends on the board. */
  boardPage() { return this.page.call(readBoardPage); }

  /** The message at the edge of the page, `null` without one. */
  message() { return this.page.call(readMessage); }

  /** What the box for unexpected errors says, `null` without one. */
  errorBox() { return this.page.call(readErrorBox); }

  /** The name in the tooltip that is open on the canvas, `null` without one. */
  tooltip() { return this.page.call(readTooltip); }

  /** How often the app draws the Shield and writes the project while nobody does anything. */
  workAtRest(ms) { return this.page.call(countWork, ms, DRAFT_KEY); }

  // --- Doing ------------------------------------------------------------------------------------------------------------------

  undo() { return this.user.click('#btnUndo'); }
  redo() { return this.user.click('#btnRedo'); }
  fit() { return this.user.click('#btnZoomFit'); }

  /** Shift and a click: the app looks for a place itself. */
  addModule(compId) { return this.user.click(`.cat-item[data-add="${compId}"]`, { shift: true }); }

  async addResistor() {
    await this.showCatalog('circuit');
    await this.user.click('[data-hw-add-part]', { shift: true });
    await this.showCatalog('modules');
  }

  showCatalog(source) { return this.user.click(`[data-cat-src="${source}"]`); }

  /** Clicks a button in one of the menus that open with another button. */
  async choose(menuButton, item) {
    await this.user.click(menuButton);
    await this.user.click(item);
  }

  async nameProject(name) {
    await this.user.click('#projectNameInput');
    await this.user.press('a', { ctrl: true });
    await this.user.type(name);
    await this.user.press('Tab');
  }

  async openWorkspace(id) {
    await this.user.click(`[data-ws-id="${id}"]`);
    await waitFor(this.page, `(document.body.dataset.workspace || 'hardware') === '${id}'`, START_TIMEOUT_MS, `the workspace ${id}`);
    await this.untilIdle();
  }

  /** Picks an entry of a list with the arrow keys: a real mouse cannot reach the list the operating system draws. */
  async pick(select, value) {
    const { at, values } = await this.page.call(readList, select);
    const to = values.indexOf(value);
    if (to < 0) throw new Error(`${select} has no entry ${value}`);
    await this.page.call((sel) => document.querySelector(sel).focus(), select);
    for (let i = 0; i < Math.abs(to - at); i++) await this.user.press(to > at ? 'ArrowDown' : 'ArrowUp');
    await this.page.call(() => document.activeElement?.blur());
    await this.untilIdle();
  }

  /** The next entry of a list, or the one before when it is at its end. */
  async pickNext(select) {
    const { at, values } = await this.page.call(readList, select);
    await this.pick(select, values[at + 1] ?? values[at - 1]);
  }

  /** Does something the browser asks a question about, and answers it. Returns the questions. */
  async answering(yes, action) {
    this.questions = [];
    this.answer = yes;
    try {
      await action();
    } finally {
      this.answer = null;
    }
    return this.questions;
  }

  // --- Where things are on the canvas ---------------------------------------------------------------------------------------------

  /** A spot on the card of a module that is no button. */
  async cardOf(compId) {
    const index = (await this.design()).modules.findIndex((m) => m.compId === compId);
    const id = (await this.page.call(readCardIds))[index];
    return { id, at: await spotOn(this.page, `#componentsLayer .comp-card-svg[data-inst-id="${id}"]`, { avoid: CARD_CONTROLS }) };
  }

  /** Selects the module, whatever was selected before: a click on a selected card would clear the selection. */
  async selectModule(compId) {
    await this.user.press('Escape');
    const { id, at } = await this.cardOf(compId);
    await this.user.click(at);
    return { id, at };
  }

  /** A spot on the first circuit part that is no leg. */
  part() { return spotOn(this.page, '#masterSvg [data-circuit-card]', { avoid: '[data-circuit-pin]' }); }

  /** A spot on the first wire of the circuit. */
  wire() { return spotOn(this.page, '#circuitWiresLayer .wire-hit-path, #circuitWiresLayer .wire-seg-hit', { avoid: '.wire-drag-handle' }); }

  /** The middle of the longest free piece of a wire, and whether it runs across (`h`) or up (`v`). */
  async longestWireSegment(layer = '#masterSvg') {
    const found = await this.page.call(findLongestWirePiece, layer);
    if (!found) throw new Error(`no free piece of a wire in ${layer}`);
    return found;
  }

  /** The free pins the app offers while the end of a wire is being dragged. */
  pinsThatLightUp() { return this.page.call(centersOf, '#dragOverlayLayer .pin-drop-target'); }

  /** The middle of every part of the board that answers to the pointer. */
  partsOfTheBoard() { return this.page.call(centersOf, '#boardMount .ob-pcb-hit'); }

  /**
   * Where a place of the Shield (µm) is on the screen. The drawing is one picture without elements, but it says which place is
   * under the pointer: two of them give the scale.
   */
  async onShield({ xUm, yUm }) {
    const { left, top, width, height } = await this.page.call(readShieldCanvas);
    const look = async (part) => {
      const at = { x: Math.round(left + width * part), y: Math.round(top + height * part) };
      await this.user.hover(at);
      const { cursor } = await this.page.call(readShieldCanvas);
      const umPerUnit = UM_PER_UNIT[cursor.includes('mil') ? 'mil' : 'mm'];
      const [x, y] = cursor.match(/-?\d+(\.\d+)?/g).map((number) => Number(number) * umPerUnit);
      return { ...at, xUm: x, yUm: y };
    };
    const [a, b] = [await look(0.3), await look(0.7)];
    const between = (from, to, value, start, end) => Math.round(start + ((value - from) / (to - from)) * (end - start));
    return { x: between(a.xUm, b.xUm, xUm, a.x, b.x), y: between(a.yUm, b.yUm, yUm, a.y, b.y) };
  }

  /** The same spot in the coordinates of the drawing, which stay when the view moves. */
  inDrawing({ x, y }) { return this.page.call(toDrawing, x, y); }

  /** A spot on the canvas with nothing on it. */
  async emptySpot() {
    const at = await this.page.call(findEmptySpot, OCCUPIED);
    if (!at) throw new Error('nothing is empty on the canvas');
    return at;
  }
}
