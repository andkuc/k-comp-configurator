// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog';
import { setActiveBoard } from '../boards';
import { state, getActiveOnboardDefs } from '../core/state';
import { appBus, projectStore } from '../store';
import { initI18n } from '../i18n';
import { addComponent, computeDipStates } from '../core/hardware';
import { allocateBreadboardRails } from '../core/breadboard';
import { buildBreadboardBaseLayer, renderBreadboardActiveRails } from '../ui/workbench/breadboard-svg';
import { buildSketchString } from '../core/codegen';
import { addCodeBlock } from '../core/code-blocks';
import { bindCodeBlocksEvents, renderCodeBlocksUI } from '../ui/code-blocks-panel';

function resetAll() {
  initI18n();
  setActiveBoard('kcomp-v2');
  state.boardId = 'kcomp-v2';
  state.codeProfile = 'board-driver-cpp';
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.nextInst = 1;
  state.nextBlockInst = 1;
  state.onboardVariants = {};
  state.projectName = 'UnitTestBot';
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) {
    state.onboard[ob.id] = false;
  }
  state.onboard.onboard_wireless = false;

  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    const dummy = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    state.svgCache.set(comp.svgFile, dummy);
  }

  projectStore.reset();
}

describe('Breadboard Rail Allocator', () => {
  beforeEach(resetAll);

  it('separates top (+5V) and bottom (GND) breadboard halves when shared rails overflow', () => {
    const wireJobs = [
      { bpId: 'PWR_5V', p: { id: 'VCC', color: '#ef4444' }, start: { x: 100, y: 100 }, end: { x: 400, y: 400 } },
      { bpId: 'PWR_5V', p: { id: 'VCC', color: '#ef4444' }, start: { x: 120, y: 100 }, end: { x: 400, y: 400 } },
      { bpId: 'PWR_GND1', p: { id: 'GND', color: '#64748b' }, start: { x: 100, y: 200 }, end: { x: 410, y: 400 } },
      { bpId: 'PWR_GND1', p: { id: 'GND', color: '#64748b' }, start: { x: 120, y: 200 }, end: { x: 410, y: 400 } }
    ];

    const rails = allocateBreadboardRails(wireJobs);
    const vccRail = rails.find((r) => r.bpId === 'PWR_5V');
    const gndRail = rails.find((r) => r.bpId === 'PWR_GND1');

    expect(vccRail).toBeDefined();
    expect(gndRail).toBeDefined();
    expect(vccRail!.half).toBe('T');
    expect(gndRail!.half).toBe('B');
    expect(vccRail!.isI2cExpansion).toBe(false);
    expect(gndRail!.isI2cExpansion).toBe(false);
  });

  it('allocates a dedicated bottom-half I2C hub when 2+ I2C modules share H3', () => {
    const makeI2cJobs = (yOffset: number) => ([
      { bpId: 'H3_VCC', p: { id: 'VCC', role: 'I2C_VCC', color: '#ef4444' }, start: { x: 900, y: 300 + yOffset }, end: { x: 800, y: 350 } },
      { bpId: 'H3_GND', p: { id: 'GND', role: 'I2C_GND', color: '#64748b' }, start: { x: 900, y: 310 + yOffset }, end: { x: 800, y: 360 } },
      { bpId: 'H3_SCL', p: { id: 'SCL', role: 'I2C_SCL', color: '#f59e0b' }, start: { x: 900, y: 320 + yOffset }, end: { x: 800, y: 370 } },
      { bpId: 'H3_SDA', p: { id: 'SDA', role: 'I2C_SDA', color: '#38bdf8' }, start: { x: 900, y: 330 + yOffset }, end: { x: 800, y: 380 } }
    ]);

    const rails = allocateBreadboardRails([...makeI2cJobs(0), ...makeI2cJobs(40)]);
    expect(rails).toHaveLength(4);
    for (const r of rails) {
      expect(r.isI2cExpansion).toBe(true);
      expect(r.half).toBe('B');
      expect(r.i2cHeader).toBe('H3');
    }
  });

  it('renders Inkscape-safe breadboard base and active rail layers (zero <filter>) via UI SVG module', () => {
    const boardRoot = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const baseLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const railsLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    railsLayer.setAttribute('id', 'kcomp-breadboard-rails');
    boardRoot.appendChild(baseLayer);
    boardRoot.appendChild(railsLayer);
    state.boardSvgEl = boardRoot;

    buildBreadboardBaseLayer(baseLayer);
    expect(baseLayer.querySelectorAll('[data-bb-col]').length).toBeGreaterThan(0);

    const rails = allocateBreadboardRails([
      { bpId: 'PWR_5V', p: { id: 'VCC', color: '#ef4444' }, start: { x: 100, y: 100 }, end: { x: 400, y: 400 } },
      { bpId: 'PWR_5V', p: { id: 'VCC', color: '#ef4444' }, start: { x: 120, y: 100 }, end: { x: 400, y: 400 } }
    ]);
    renderBreadboardActiveRails(rails);
    expect(railsLayer.querySelectorAll('.bb-rail-group').length).toBe(1);
    expect(boardRoot.querySelectorAll('filter').length).toBe(0);
    state.boardSvgEl = null;
  });
});

describe('Flat-C Sketch Code Generator', () => {
  beforeEach(resetAll);

  it('generates clean .ino sketch with OLED paged toggle, fail-fast checks, and structure blocks', async () => {
    state.onboard.onboard_oled = true;
    state.onboardVariants.onboard_oled = 'paged';
    await addComponent('bmi160', { skipUndo: true });
    await addComponent('sg90-180', { pinOverrides: { PWM: 'D9' }, skipUndo: true });
    addCodeBlock('fsm');

    const sketch = buildSketchString(computeDipStates());
    expect(sketch).toContain('#include <kcomp_oled_paged.h>');
    expect(sketch).toContain('#include <kcomp_bmi160.h>');
    expect(sketch).toContain('#include <kcomp_servo_sg90.h>');
    expect(sketch).toContain('UnitTestBot');
    expect(sketch).toContain('void setup()');
    expect(sketch).toContain('void loop()');
    expect(sketch).toContain('#define STATE_IDLE 0');
    expect(sketch).toContain('uint8_t systemState = STATE_IDLE;');
    expect(sketch).not.toMatch(/Arduino/i);
  });

  it('opens the Blocks Guide popup directly from + Blocks without an inline dropdown drawer (#12)', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    expect(html).not.toContain('id="codeBlocksDrawer"');

    document.body.innerHTML = `
      <button id="btnToggleBlocksDrawer" type="button"><span id="blocksCountBadge" class="hidden">0</span></button>
      <button id="btnCodeHints" type="button"></button>
      <div id="codeBlocksActive" class="cb-active-bar is-empty is-collapsed-empty"></div>
      <div id="codeBlockEditor" class="hidden"></div>`;

    let openedPopup = 0;
    const unsub = appBus.on('modal:openBlocksOverview', () => { openedPopup++; });

    bindCodeBlocksEvents();
    renderCodeBlocksUI();
    expect(document.getElementById('blocksCountBadge')?.classList.contains('hidden')).toBe(true);

    document.getElementById('btnToggleBlocksDrawer')!.click();
    expect(openedPopup).toBe(1);

    // Adding a block clears is-collapsed-empty so active chips always show up visibly
    addCodeBlock('fsm');
    renderCodeBlocksUI();
    const activeBar = document.getElementById('codeBlocksActive')!;
    expect(activeBar.classList.contains('is-collapsed-empty')).toBe(false);
    expect(activeBar.classList.contains('is-empty')).toBe(false);
    expect(document.getElementById('blocksCountBadge')?.classList.contains('hidden')).toBe(false);
    expect(document.getElementById('blocksCountBadge')?.textContent).toBe('1');
    expect(document.querySelectorAll('[data-cb-chip]').length).toBe(1);

    // Clicking the chip's remove button removes the block cleanly
    document.querySelector<HTMLButtonElement>('[data-cb-del]')!.click();
    renderCodeBlocksUI();
    expect(state.codeBlocks).toHaveLength(0);
    expect(document.querySelectorAll('[data-cb-chip]').length).toBe(0);
    expect(document.getElementById('blocksCountBadge')?.classList.contains('hidden')).toBe(true);

    unsub();
    document.body.innerHTML = '';
  });
});
