// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Step 5 (#48) Litmus Test: Real Synced Tiny Arc Buddy (ATtiny85 + USBasp + Onboard-Only + tinyarcbuddy-avr-v1 Pack) with ZERO Core Edits
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BOARDS,
  boardSupportsExternalModules,
  listAllPresets,
  setActiveBoard,
  validateBoardJson
} from '../boards';
import {
  CATALOG,
  getDriverPackById,
  loadDriverPackL10n,
  validateDriverPackCore,
  validateDriverPackL10n
} from '../catalog';
import { buildSketchModel } from '../core/codegen';
import { computeCriticalWarnings, computeDipStates, computeSramBreakdown } from '../core/hardware';
import { applyProjectDocument, serializeProjectDocument } from '../core/persistence';
import { getActiveOnboardDefs, state } from '../core/state';
import { initI18n } from '../i18n';
import {
  deviceSession,
  registerCompilerProvider,
  type CompileResult,
  type CompilerProvider
} from '../services';
import { appBus, projectStore } from '../store';
import { renderCatalogList, renderCategoryTabs } from '../ui/inspector/catalog-panel';
import { openOnboardInfo } from '../ui/modals/onboard-info';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';
import { element, valueAt } from './helpers/css-cascade';

describe('Step 5 (#48) — Real Synced Tiny Arc Buddy (Zero-Core-Edit Litmus Test)', () => {
  beforeEach(() => {
    initI18n();
    const b = setActiveBoard('tinyarcbuddy');
    state.boardId = b.id;
    state.codeProfile = b.defaultCodeProfile;
    state.catalog = CATALOG;
    state.active = [];
    state.codeBlocks = [];
    state.onboard = {
      onboard_oled: true,
      onboard_buttons: true,
      onboard_buzzer: true,
      onboard_eeprom: false
    };
    state.onboardVariants = {};
    state.projectName = 'SpaceInvaders';
    projectStore.reset();
    appBus.handle('board:switch', ({ boardId }) => {
      const next = setActiveBoard(boardId);
      state.boardId = next.id;
      state.codeProfile = next.defaultCodeProfile;
    });
  });

  afterEach(async () => {
    registerCompilerProvider(null);
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    setActiveBoard('kcomp-v2');
    state.boardId = 'kcomp-v2';
    state.codeProfile = 'board-driver-cpp';
    document.body.innerHTML = '';
  });

  it('auto-discovers synced tinyarcbuddy board + tinyarcbuddy-avr-v1 pack and runs codegen, SRAM, rules & persistence with ZERO Core edits', async () => {
    const board = BOARDS['tinyarcbuddy'];
    expect(board).toBeDefined();
    expect(validateBoardJson(board).errors).toEqual([]);
    expect(boardSupportsExternalModules(board)).toBe(false);
    expect(getActiveOnboardDefs()).toHaveLength(4);
    expect(listAllPresets().filter((p) => p.boardId === 'tinyarcbuddy').length).toBeGreaterThanOrEqual(2);

    const svgRaw = readFileSync(resolve(process.cwd(), 'src/boards/tinyarcbuddy/board.svg'), 'utf-8');
    expect(svgRaw).toContain('id="kcomp-board-root"');
    expect(svgRaw).toContain('id="dip-s1-1"');
    expect(svgRaw).toContain('id="kcomp-pin-highlights"');

    const pack = getDriverPackById('tinyarcbuddy-avr-v1');
    expect(pack).toBeDefined();
    expect(validateDriverPackCore(pack!).errors).toEqual([]);
    for (const loc of ['en', 'de', 'sq'] as const) {
      const l10n = await loadDriverPackL10n('tinyarcbuddy-avr-v1', loc);
      expect(l10n, `Missing pack-l10n.${loc}.json for tinyarcbuddy-avr-v1`).toBeDefined();
      expect(validateDriverPackL10n(l10n!, pack!).errors).toEqual([]);
    }

    // Codegen emits <TinyArcBuddy.h> + v3 oledInit()/btnInit()/btnUpdate()/soundInit() with ZERO Serial.begin (hardwareUartCount = 0)
    const model = buildSketchModel(computeDipStates());
    expect(model.plainText).toContain('#include <TinyArcBuddy.h>');
    expect(model.plainText).toContain('oledInit();');
    expect(model.plainText).toContain('btnInit();');
    expect(model.plainText).toContain('btnUpdate();');
    expect(model.plainText).toContain('soundInit();');
    expect(model.plainText).not.toContain('Serial.begin');
    expect(model.plainText).not.toMatch(/\bArduino\b/i);

    // ATtiny85 512 B SRAM budget (20 B base + 0 OLED + 18 Buttons + 1 Buzzer = 39 B)
    const sram = computeSramBreakdown();
    expect(sram.total).toBe(512);
    expect(sram.used).toBe(20 + 0 + 18 + 1);

    // Generic rules run cleanly with zero K-Comp V2 timer false positives
    const warns = computeCriticalWarnings();
    expect(warns.filter((w) => w.critical)).toEqual([]);

    // Persistence round-trip preserves tinyarcbuddy boardId & onboard state
    const doc = serializeProjectDocument();
    expect(doc.nodes[0].boardId).toBe('tinyarcbuddy');
    expect(doc.nodes[0].codeProfile).toBe('board-driver-cpp');
    state.onboard.onboard_buzzer = false;
    await applyProjectDocument(doc, false);
    expect(state.boardId).toBe('tinyarcbuddy');
    expect(state.onboard.onboard_buzzer).toBe(true);
  });

  it('focuses Catalog on onboard peripherals, renders Onboard Info Modal & shows USBasp external-programmer Device UI', async () => {
    await loadDriverPackL10n('tinyarcbuddy-avr-v1', 'en');
    document.body.innerHTML = `
      <div id="categoryTabs"></div>
      <div id="catalogList"></div>
      <div id="compInfoModal" class="hidden">
        <h2 id="infoModalTitle"></h2>
        <p id="infoModalModel"></p>
        <div id="infoModalBadges"></div>
        <div id="infoModalBody"></div>
        <a id="infoModalDocLink"></a>
        <button id="btnInfoAddComp"></button>
      </div>
      <nav id="workspaceSwitchSlot"></nav>
      <main id="workspace" class="workspace"></main>
      <section id="workspaceStage" class="workspace-stage hidden"></section>
    `;

    // Catalog hides external modules and focuses on Tiny Arc Buddy onboard peripherals + hint
    renderCategoryTabs();
    renderCatalogList();
    expect(document.querySelectorAll('#categoryTabs .cat-btn')).toHaveLength(1);
    expect(document.querySelectorAll('#catalogList [data-add]')).toHaveLength(0);
    expect(document.querySelectorAll('#catalogList [data-ob-card]')).toHaveLength(4);
    const hint = document.querySelector('#catalogList [data-onboard-only]');
    expect(hint?.textContent).toContain('onboard');
    // The dashed box of "No external modules placed yet"; on phones and tablets it is as wide as all columns of the cards (#169)
    expect(hint?.className).toBe('empty-state');
    const box = element(`div.catalog-list div.${hint?.className}`);
    for (const [width, catalog] of [[390, 370], [768, 300], [1023, 575]]) expect(valueAt(box, 'grid-column', width, { containers: { catalog } }), `${width}px`).toBe('1 / -1');

    // Onboard Info Modal renders cleanly from board.json + tinyarcbuddy-avr-v1 pack
    expect(openOnboardInfo('onboard_oled')).toBe(true);
    const infoBody = document.getElementById('infoModalBody')!;
    expect(infoBody.textContent).toContain('tab_oled.h');
    expect(infoBody.querySelectorAll('.info-idea-chip').length).toBe(3);

    // Device Workspace hides Web Serial Flash button and renders USBasp External Programmer banner
    const mockCompiler: CompilerProvider = {
      id: 'mock-tinyarcbuddy',
      name: 'Local Tiny Compiler',
      listSupportedBoards() {
        return ['tinyarcbuddy'];
      },
      async checkHealth() {
        return { online: true, providerName: 'Local Tiny Compiler', boards: ['tinyarcbuddy'] };
      },
      async compile(): Promise<CompileResult> {
        return {
          ok: true,
          durationMs: 120,
          diagnostics: [],
          artifacts: [{ format: 'ihex', filename: 'tinyarcbuddy.hex', data: new Uint8Array([0x3a, 0x30]) }]
        };
      }
    };
    registerCompilerProvider(mockCompiler);

    initWorkspaceShell();
    setActiveWorkspace('device');

    const stage = document.getElementById('workspaceStage')!;
    expect(stage.querySelector('#btnDevFlashFile')?.classList.contains('hidden')).toBe(true);
    const extBanner = stage.querySelector<HTMLElement>('#devExtProgBanner')!;
    expect(extBanner.classList.contains('hidden')).toBe(false);
    expect(extBanner.querySelector('#devExtProgTitle')?.textContent).toContain('USBasp (ICSP)');
    expect(extBanner.querySelector('#devExtProgCli')?.textContent).toBe('avrdude -c usbasp -p t85 -U flash:w:tinyarcbuddy.hex:i');
    expect(stage.querySelector('#btnDevBuildFlash')?.textContent).toContain('Build & Download');
  });
});
