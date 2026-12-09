// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Step 5 (#48) Litmus Test: Standalone TinyArcBuddy (ATtiny85 + USBasp + Onboard-Only + tinyarc-avr-v1 Pack) with ZERO Core Edits
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  boardSupportsExternalModules,
  registerBoardProfile,
  setActiveBoard,
  unregisterBoardProfile,
  validateBoardJson
} from '../boards';
import {
  CATALOG,
  registerDriverPack,
  resetDriverPackRegistry,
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
import type { BoardProfile, DriverPackCore, DriverPackL10n } from '../types';
import { renderCatalogList, renderCategoryTabs } from '../ui/inspector/catalog-panel';
import { openOnboardInfo } from '../ui/modals/onboard-info';
import { initWorkspaceShell, resetWorkspaceShell, setActiveWorkspace } from '../workspaces';

const TINYARC_BOARD: BoardProfile = {
  schema: 'kcomp-board/1',
  id: 'tiny-arc-buddy',
  name: 'TinyArcBuddy (ATtiny85)',
  shortName: 'TinyArcBuddy',
  badge: 'TAB',
  author: 'Andreas Kucher',
  license: 'PolyForm-Noncommercial-1.0.0',
  aliases: ['tinyarc', 'attiny85'],
  svgFile: 'board.svg',
  svgAsset: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 140"></svg>',
  mcu: { id: 'attiny85', family: 'avr', adcBits: 10, adcRefV: 5 },
  viewBox: { width: 200, height: 140 },
  canvasPlacement: { tx: 420, ty: 150, scale: 1.5 },
  electrical: {
    logicVoltage: 5,
    sramBytes: 512,
    sramBaseOverheadBytes: 64,
    flashBytes: 8192,
    usbMaxMa: 500,
    baseCurrentMa: 25
  },
  capabilities: {
    hasPinMux: false,
    hardwareUartCount: 0,
    hasDipSwitches: false,
    hasBreadboard: false,
    hasWirelessSlot: false,
    hasOnboardPeripherals: true,
    supportsExternalModules: false
  },
  powerPinPriority: { GND: [], POWER_5V: [], POWER_3V3: [], RESET: [] },
  i2cHeaderOrder: [],
  defaultI2cPins: { sda: 'PB0', scl: 'PB2' },
  i2cHeaders: {},
  dipSwitches: [],
  onboardPeripherals: [
    {
      id: 'onboard_oled',
      name: 'OLED Display 128x64',
      shortName: 'OLED',
      pinInfo: 'I2C 0x3C (PB0/PB2)',
      defaultEnabled: true,
      hardwired: true,
      sram: 136,
      accent: '#38bdf8',
      currentMa: 18,
      i2cAddr: '0x3C',
      driverId: 'tinyarc_oled',
      selftestRole: 'i2c',
      info: {
        summary: 'Compact 128x64 monochrome OLED driven in paged mode to fit inside 512 B SRAM.',
        ideas: ['Mini arcade game screen', 'Pocket stopwatch display', 'Battery status HUD'],
        electrical: 'Connected over I2C on PB0 (SDA) and PB2 (SCL) at 0x3C.',
        tips: ['Avoid large RAM framebuffers on ATtiny85 (512 B total SRAM).'],
        signalFlow: { dir: 'out', steps: ['ATtiny85', 'PB0/PB2 (I2C)', 'SSD1306', '128x64 OLED'], note: '' }
      }
    },
    {
      id: 'onboard_buttons',
      name: '3 Arcade Buttons',
      shortName: 'Buttons',
      pinInfo: 'PB1 / PB3 / PB4',
      defaultEnabled: true,
      hardwired: true,
      sram: 12,
      accent: '#22c55e',
      currentMa: 2,
      driverId: 'tinyarc_buttons',
      selftestRole: 'digital-pullup',
      pins: [
        { pinId: 'PB1', roleLabel: 'Button Left', hardwired: true },
        { pinId: 'PB3', roleLabel: 'Button Action', hardwired: true },
        { pinId: 'PB4', roleLabel: 'Button Right', hardwired: true }
      ],
      info: {
        summary: 'Three tactile arcade push-buttons wired active-low with internal pull-ups.',
        ideas: ['Left/Right paddle movement', 'Menu selector', 'Reaction speed game'],
        electrical: 'Pressing pulls PB1/PB3/PB4 to GND; debounced in software.',
        tips: ['Call updateTinyButtons() every loop pass.'],
        signalFlow: { dir: 'in', steps: ['Buttons', 'PB1/PB3/PB4', 'ATtiny85'], note: '' }
      }
    },
    {
      id: 'onboard_buzzer',
      name: 'Piezo Buzzer',
      shortName: 'Buzzer',
      pinInfo: 'PB4',
      defaultEnabled: false,
      sram: 8,
      accent: '#facc15',
      currentMa: 15,
      driverId: 'tinyarc_buzzer',
      selftestRole: 'buzzer',
      pins: [{ pinId: 'PB4', roleLabel: 'Buzzer', hardwired: false }],
      info: {
        summary: 'Passive piezo sounder for retro game bleeps and jingles.',
        ideas: ['Arcade sound effects', 'Metronome tick', 'Victory melody'],
        electrical: 'Driven by square-wave frequency modulation on PB4.',
        tips: ['Keep tone sequences non-blocking for responsive controls.'],
        signalFlow: { dir: 'out', steps: ['ATtiny85', 'PB4', 'Piezo Buzzer'], note: '' }
      }
    }
  ],
  defaultCodeProfile: 'board-driver-cpp',
  supportedCodeProfiles: ['board-driver-cpp'],
  defaultDriverPackId: 'tinyarc-avr-v1',
  targetMeta: { flashProtocol: 'external-programmer', defaultBaud: 0 },
  flashProfile: {
    protocol: 'external-programmer',
    uploadBaud: 0,
    flashSizeBytes: 8192,
    resetChain: ['manual'],
    acceptedFileExtensions: ['.hex'],
    supportsVerify: false,
    programmerName: 'USBasp (ISP)',
    cliHint: 'avrdude -c usbasp -p t85 -U flash:w:{file}:i'
  },
  compile: {
    core: 'tinyarc:avr',
    coreVersion: '1.0.0',
    packageIndexUrl: 'https://github.com/andkuc/TinyArcBuddy/releases/download/v1.0.0/package_tinyarc_index.json',
    toolchainGroup: 'tiny',
    fqbn: 'tinyarc:avr:tinyarcbuddy',
    artifactFormat: 'ihex',
    outputFilename: 'tiny-arc-buddy.hex',
    flashMax: 8192,
    ramMax: 512,
    timeoutMs: 30000,
    prewarmSketch: '#include <tinyarc_oled.h>\nvoid setup(){ initTinyOled(); }\nvoid loop(){}\n'
  },
  pins: {
    PB0: { label: 'PB0 (SDA)', group: 'i2c', mcuExpr: '0', caps: ['I2C_SDA', 'DIGITAL'], x: 40, y: 40 },
    PB1: { label: 'PB1 (BTN_L)', group: 'digital', mcuExpr: '1', caps: ['DIGITAL', 'PWM'], x: 40, y: 60 },
    PB2: { label: 'PB2 (SCL)', group: 'i2c', mcuExpr: '2', caps: ['I2C_SCL', 'DIGITAL'], x: 40, y: 80 },
    PB3: { label: 'PB3 (BTN_A)', group: 'digital', mcuExpr: '3', caps: ['DIGITAL', 'ANALOG'], x: 160, y: 60 },
    PB4: { label: 'PB4 (BTN_R/BUZ)', group: 'digital', mcuExpr: '4', caps: ['DIGITAL', 'PWM'], x: 160, y: 80 }
  }
};

const TINYARC_PACK_CORE: DriverPackCore = {
  schema: 'kcomp-driver-pack/3',
  packId: 'tinyarc-avr-v1',
  packVersion: '1.0.0',
  codeProfileId: 'board-driver-cpp',
  language: 'cpp',
  ecosystem: 'tinyarc',
  license: 'PolyForm-Noncommercial-1.0.0',
  sourceRepo: 'andkuc/TinyArcBuddy',
  sourceRef: 'v1.0.0',
  locales: ['en'],
  supportedMcus: ['attiny85'],
  drivers: [
    {
      driverId: 'tinyarc_oled',
      library: 'TinyArcOled',
      entrypoint: 'tinyarc_oled.h',
      componentIds: ['onboard_oled'],
      targets: ['attiny85'],
      compatByMcu: { attiny85: 'verified' },
      cardinality: { maxInstances: 1, multiInstanceMode: 'singleton' },
      sramBytes: { default: 136 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        functions: [
          { name: 'initTinyOled', sig: 'void initTinyOled()', call: 'initTinyOled()', phase: 'init', returns: 'void', params: [] },
          { name: 'clearTinyOled', sig: 'void clearTinyOled()', call: 'clearTinyOled()', phase: 'act', returns: 'void', params: [] }
        ]
      },
      codeTemplates: {
        default: {
          includes: ['#include <tinyarc_oled.h>'],
          setup: ['initTinyOled();'],
          loop: []
        }
      }
    },
    {
      driverId: 'tinyarc_buttons',
      library: 'TinyArcButtons',
      entrypoint: 'tinyarc_buttons.h',
      componentIds: ['onboard_buttons'],
      targets: ['attiny85'],
      compatByMcu: { attiny85: 'verified' },
      cardinality: { maxInstances: 1, multiInstanceMode: 'singleton' },
      sramBytes: { default: 12 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: { required: true, updateFn: 'updateTinyButtons()', maxPeriodMs: 15, blocking: false, delaySensitive: true },
      depends: [],
      api: {
        functions: [
          { name: 'initTinyButtons', sig: 'void initTinyButtons()', call: 'initTinyButtons()', phase: 'init', returns: 'void', params: [] },
          { name: 'updateTinyButtons', sig: 'void updateTinyButtons()', call: 'updateTinyButtons()', phase: 'update', returns: 'void', params: [] }
        ]
      },
      codeTemplates: {
        default: {
          includes: ['#include <tinyarc_buttons.h>'],
          setup: ['initTinyButtons();'],
          loop: []
        }
      }
    },
    {
      driverId: 'tinyarc_buzzer',
      library: 'TinyArcBuzzer',
      entrypoint: 'tinyarc_buzzer.h',
      componentIds: ['onboard_buzzer'],
      targets: ['attiny85'],
      compatByMcu: { attiny85: 'verified' },
      cardinality: { maxInstances: 1, multiInstanceMode: 'singleton' },
      sramBytes: { default: 8 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        functions: [
          { name: 'initTinyBuzzer', sig: 'void initTinyBuzzer()', call: 'initTinyBuzzer()', phase: 'init', returns: 'void', params: [] }
        ]
      },
      codeTemplates: {
        default: {
          includes: ['#include <tinyarc_buzzer.h>'],
          setup: ['initTinyBuzzer();'],
          loop: []
        }
      }
    }
  ]
};

const TINYARC_PACK_L10N_EN: DriverPackL10n = {
  schema: 'kcomp-driver-pack-l10n/3',
  packId: 'tinyarc-avr-v1',
  locale: 'en',
  drivers: {
    tinyarc_oled: {
      title: 'TinyArcBuddy OLED',
      summary: 'Low-RAM paged 128x64 OLED driver for ATtiny85.',
      apiDocs: {
        initTinyOled: { desc: 'Initializes the 128x64 I2C OLED in paged mode.' },
        clearTinyOled: { desc: 'Clears the display screen.' }
      },
      pitfalls: []
    },
    tinyarc_buttons: {
      title: 'TinyArcBuddy Buttons',
      summary: 'Non-blocking 3-button input polling for ATtiny85.',
      apiDocs: {
        initTinyButtons: { desc: 'Configures button pins with pull-ups.' },
        updateTinyButtons: { desc: 'Polls and debounces button edges.' }
      },
      pitfalls: []
    },
    tinyarc_buzzer: {
      title: 'TinyArcBuddy Buzzer',
      summary: 'Lightweight piezo sound output on PB4.',
      apiDocs: {
        initTinyBuzzer: { desc: 'Initializes buzzer output pin.' }
      },
      pitfalls: []
    }
  }
};

describe('Step 5 (#48) — TinyArcBuddy Zero-Core-Edit Litmus Test', () => {
  beforeEach(() => {
    initI18n();
    registerBoardProfile(TINYARC_BOARD);
    registerDriverPack(TINYARC_PACK_CORE, {}, [TINYARC_PACK_L10N_EN]);
    setActiveBoard(TINYARC_BOARD.id);
    state.boardId = TINYARC_BOARD.id;
    state.codeProfile = TINYARC_BOARD.defaultCodeProfile;
    state.catalog = CATALOG;
    state.active = [];
    state.codeBlocks = [];
    state.onboard = { onboard_oled: true, onboard_buttons: true, onboard_buzzer: true };
    state.onboardVariants = {};
    state.projectName = 'SpaceDodge';
    projectStore.reset();
    appBus.handle('board:switch', ({ boardId }) => {
      const b = setActiveBoard(boardId);
      state.boardId = b.id;
      state.codeProfile = b.defaultCodeProfile;
    });
  });

  afterEach(async () => {
    registerCompilerProvider(null);
    await deviceSession.resetForTests();
    resetWorkspaceShell();
    unregisterBoardProfile(TINYARC_BOARD.id);
    resetDriverPackRegistry();
    setActiveBoard('kcomp-v2');
    state.boardId = 'kcomp-v2';
    state.codeProfile = 'board-driver-cpp';
    document.body.innerHTML = '';
  });

  it('validates board-v1 & tinyarc-avr-v1 pack and runs codegen, SRAM, rules & persistence with ZERO Core edits', async () => {
    expect(validateBoardJson(TINYARC_BOARD).errors).toEqual([]);
    expect(validateDriverPackCore(TINYARC_PACK_CORE).errors).toEqual([]);
    expect(validateDriverPackL10n(TINYARC_PACK_L10N_EN, TINYARC_PACK_CORE).errors).toEqual([]);
    expect(boardSupportsExternalModules(TINYARC_BOARD)).toBe(false);
    expect(getActiveOnboardDefs()).toHaveLength(3);

    // Codegen emits tinyarc_* headers + updateTinyButtons() loop contract with ZERO Serial.begin (hardwareUartCount = 0)
    const model = buildSketchModel(computeDipStates());
    expect(model.plainText).toContain('#include <tinyarc_oled.h>');
    expect(model.plainText).toContain('#include <tinyarc_buttons.h>');
    expect(model.plainText).toContain('#include <tinyarc_buzzer.h>');
    expect(model.plainText).toContain('initTinyOled();');
    expect(model.plainText).toContain('initTinyButtons();');
    expect(model.plainText).toContain('updateTinyButtons();');
    expect(model.plainText).not.toContain('Serial.begin');
    expect(model.plainText).not.toMatch(/\b(?:Arduino|SPI)\b/i);

    // ATtiny85 512 B SRAM budget
    const sram = computeSramBreakdown();
    expect(sram.total).toBe(512);
    expect(sram.used).toBe(64 + 136 + 12 + 8);

    // Generic rules run cleanly with zero K-Comp V2 timer false positives
    const warns = computeCriticalWarnings();
    expect(warns.filter((w) => w.critical)).toEqual([]);

    // Persistence round-trip preserves TinyArcBuddy boardId & onboard state
    const doc = serializeProjectDocument();
    expect(doc.nodes[0].boardId).toBe('tiny-arc-buddy');
    expect(doc.nodes[0].codeProfile).toBe('board-driver-cpp');
    state.onboard.onboard_buzzer = false;
    await applyProjectDocument(doc, false);
    expect(state.boardId).toBe('tiny-arc-buddy');
    expect(state.onboard.onboard_buzzer).toBe(true);
  });

  it('focuses Catalog on onboard peripherals, renders Onboard Info Modal & shows USBasp external-programmer Device UI', () => {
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

    // Catalog hides external modules and focuses on TinyArcBuddy onboard peripherals + hint
    renderCategoryTabs();
    renderCatalogList();
    expect(document.querySelectorAll('#categoryTabs .cat-btn')).toHaveLength(1);
    expect(document.querySelectorAll('#catalogList [data-add]')).toHaveLength(0);
    expect(document.querySelectorAll('#catalogList [data-ob-card]')).toHaveLength(3);
    expect(document.querySelector('#catalogList .cat-empty-hint')?.textContent).toContain('onboard');

    // Onboard Info Modal renders cleanly from board.json + tinyarc-avr-v1 pack
    expect(openOnboardInfo('onboard_oled')).toBe(true);
    const infoBody = document.getElementById('infoModalBody')!;
    expect(infoBody.textContent).toContain('tinyarc_oled.h');
    expect(infoBody.querySelectorAll('.info-idea-chip').length).toBe(3);

    // Device Workspace hides Web Serial Flash button and renders USBasp External Programmer banner
    const mockCompiler: CompilerProvider = {
      id: 'mock-tinyarc',
      name: 'Local Tiny Compiler',
      listSupportedBoards() {
        return ['tiny-arc-buddy'];
      },
      async checkHealth() {
        return { online: true, providerName: 'Local Tiny Compiler', boards: ['tiny-arc-buddy'] };
      },
      async compile(): Promise<CompileResult> {
        return {
          ok: true,
          durationMs: 120,
          diagnostics: [],
          artifacts: [{ format: 'ihex', filename: 'tiny-arc-buddy.hex', data: new Uint8Array([0x3a, 0x30]) }]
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
    expect(extBanner.querySelector('#devExtProgTitle')?.textContent).toContain('USBasp (ISP)');
    expect(extBanner.querySelector('#devExtProgCli')?.textContent).toBe('avrdude -c usbasp -p t85 -U flash:w:tiny-arc-buddy.hex:i');
    expect(stage.querySelector('#btnDevBuildFlash')?.textContent).toContain('Build & Download');
  });
});
