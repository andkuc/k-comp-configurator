// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Structure Patterns Contract Suite (Stages 1 & 2): All 24 Patterns, Board-Aware Defaults, Hard Cut, Zero-Collision Combinatorics & Declarative UI
import { spawnSync } from 'node:child_process';
import { beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, getActiveOnboardDefs, setActiveBoard } from '../boards';
import { CATALOG, getDriverPackForProfile } from '../catalog';
import { initI18n } from '../i18n';
import en from '../i18n/en';
import de from '../i18n/de';
import sq from '../i18n/sq';
import {
  PATTERN_CATEGORIES,
  PATTERN_IDS,
  type BoardProfile,
  type CodeBlockInstance,
  type CodeLanguage,
  type CodeProfileId,
  type PatternEvalContext
} from '../types';
import {
  PATTERN_GUIDE_SNIPPETS,
  PATTERN_LIST,
  PATTERN_REGISTRY,
  PatternNameScope,
  computePatternsSram,
  estimatePatternSram,
  getPatternSpec,
  isPatternId,
  listAvailablePatterns,
  normalizePatternConfig,
  resolveDefaultPatternConfig,
  resolveFieldOptions
} from '../core/patterns';
import { CPP_PATTERN_EMITTERS, emitCppPatterns } from '../core/codegen/patterns/cpp';
import { PY_PATTERN_EMITTERS, emitPythonPatterns } from '../core/codegen/patterns/python';
import { buildSketchModel } from '../core/codegen';
import { computeDipStates } from '../core/hardware';
import { validateProjectDocument } from '../core/document';
import { projectStore } from '../store';
import { buildPatternConfigEditorHtml } from '../ui/code-blocks-panel';
import { PATTERN_DIAGRAMS, renderPatternDiagramSvg } from '../ui/patterns/diagrams';
import { openBlockInfo, openBlocksOverview } from '../ui/block-guide';
import { state } from './helpers/project-state';

function makeEvalCtx(opts: {
  board?: BoardProfile;
  codeProfile?: CodeProfileId;
  language?: CodeLanguage;
  comps?: string[];
  onboards?: string[];
  onboardVariants?: Record<string, string>;
  existing?: CodeBlockInstance[];
} = {}): PatternEvalContext {
  const board = opts.board || KCOMP_V2_BOARD;
  const codeProfile = opts.codeProfile || board.defaultCodeProfile;
  const language = opts.language || (codeProfile === 'micropython-esp32' ? 'python' : 'cpp');
  return {
    board,
    codeProfile,
    language,
    activeCompIds: new Set(opts.comps || []),
    activeOnboardIds: new Set(opts.onboards || []),
    onboardVariants: opts.onboardVariants || {},
    existingInstances: opts.existing || [],
    driverPack: getDriverPackForProfile(codeProfile, board.mcu, board.defaultDriverPackId)
  };
}

function resetWorkbenchForCodegen(boardId: 'kcomp-v2' | 'esp32-s3-devkit', profile: CodeProfileId) {
  initI18n();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = profile;
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.codeHints = true;
  state.onboardVariants = {};
  state.projectName = 'ContractTest';
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
}

describe('Stage 1 — Pattern Completeness, Board-Aware Defaults, Hygiene & Hard Cut (All 24 Patterns)', () => {
  it('registers all 24 canonical PatternIds across Registry, C++ Emitters, Python Emitters and EN/DE/SQ i18n with zero forbidden terms', () => {
    expect(PATTERN_IDS.length).toBe(24);
    expect(PATTERN_LIST.length).toBe(24);

    for (const cat of PATTERN_CATEGORIES) {
      const key = `cb.group.${cat}`;
      expect(en.strings[key], `Missing EN key ${key}`).toBeTruthy();
      expect(de.strings[key], `Missing DE key ${key}`).toBeTruthy();
      expect(sq.strings[key], `Missing SQ key ${key}`).toBeTruthy();
    }

    const avrCtx = makeEvalCtx({
      board: KCOMP_V2_BOARD,
      codeProfile: 'board-driver-cpp',
      comps: ['ir-rx'],
      onboards: ['onboard_start', 'onboard_select', 'onboard_oled', 'onboard_joystick']
    });

    for (const id of PATTERN_IDS) {
      const spec = PATTERN_REGISTRY[id];
      expect(spec).toBeDefined();
      expect(spec.id).toBe(id);
      expect(CPP_PATTERN_EMITTERS[id]).toBeTypeOf('function');
      expect(PY_PATTERN_EMITTERS[id]).toBeTypeOf('function');
      expect(['L1', 'L2', 'L3']).toContain(spec.tier);
      expect(PATTERN_CATEGORIES).toContain(spec.category);

      const defaults = resolveDefaultPatternConfig(spec, avrCtx, 0);
      const normalized = normalizePatternConfig(spec, defaults, avrCtx, 0);
      expect(spec.estimateSram(normalized, avrCtx)).toBeGreaterThanOrEqual(0);
      expect(estimatePatternSram(id, normalized, avrCtx)).toBeGreaterThanOrEqual(0);

      for (const suffix of ['name', 'short', 'desc', 'how', 'why', 'uses', 'tips']) {
        const k = `cb.${id}.${suffix}`;
        for (const [loc, dict] of [['en', en], ['de', de], ['sq', sq]] as const) {
          const val = dict.strings[k];
          expect(val, `Missing ${loc}.${k}`).toBeTruthy();
          expect(val, `Forbidden term in ${loc}.${k}`).not.toMatch(/\bArduino\b/i);
        }
      }

      // Guide snippets & Inkscape-safe SVG diagrams (Dark & Light, zero <filter>, zero Arduino)
      const snippet = PATTERN_GUIDE_SNIPPETS[id];
      expect(snippet.cpp.trim().length, `Empty cpp snippet for ${id}`).toBeGreaterThan(0);
      expect(snippet.python.trim().length, `Empty python snippet for ${id}`).toBeGreaterThan(0);
      expect(snippet.antiPattern.cppBad.trim().length).toBeGreaterThan(0);
      expect(snippet.antiPattern.cppGood.trim().length).toBeGreaterThan(0);
      expect(snippet.antiPattern.pyBad.trim().length).toBeGreaterThan(0);
      expect(snippet.antiPattern.pyGood.trim().length).toBeGreaterThan(0);
      for (const codeStr of [
        snippet.cpp,
        snippet.python,
        snippet.antiPattern.cppBad,
        snippet.antiPattern.cppGood,
        snippet.antiPattern.pyBad,
        snippet.antiPattern.pyGood
      ]) {
        expect(codeStr, `Forbidden term in snippet for ${id}`).not.toMatch(/\bArduino\b/i);
      }
      if (snippet.hasPythonMemoryNote) {
        for (const [loc, dict] of [['en', en], ['de', de], ['sq', sq]] as const) {
          expect(dict.strings[`cb.${id}.pyNote`], `Missing ${loc}.cb.${id}.pyNote`).toBeTruthy();
        }
      }

      expect(PATTERN_DIAGRAMS[id]).toBeTypeOf('function');
      for (const light of [false, true]) {
        const svg = renderPatternDiagramSvg(id, spec.color, light);
        expect(svg).toContain('<svg');
        expect(svg.toLowerCase(), `SVG <filter> found in ${id}`).not.toContain('<filter');
        expect(svg, `Forbidden term in SVG for ${id}`).not.toMatch(/\bArduino\b/i);
      }

      for (const field of spec.configSchema) {
        expect(en.strings[field.labelKey], `Missing labelKey ${field.labelKey}`).toBeTruthy();
        for (const opt of resolveFieldOptions(field, avrCtx)) {
          if (opt.labelKey) {
            expect(en.strings[opt.labelKey], `Missing option labelKey ${opt.labelKey}`).toBeTruthy();
          }
        }
      }
    }
  });

  it('resolves board-aware defaults for ADC range, hysteresis thresholds, and interrupt pins (AVR vs ESP32-S3)', () => {
    const avrCtx = makeEvalCtx({ board: KCOMP_V2_BOARD, codeProfile: 'board-driver-cpp' });
    const espCtx = makeEvalCtx({ board: ESP32_S3_DEVKIT_BOARD, codeProfile: 'generic-scaffold' });

    const mapSpec = getPatternSpec('map_clamp')!;
    expect(resolveDefaultPatternConfig(mapSpec, avrCtx).inMax).toBe(1023);
    expect(resolveDefaultPatternConfig(mapSpec, espCtx).inMax).toBe(4095);

    const hystSpec = getPatternSpec('hysteresis')!;
    expect(resolveDefaultPatternConfig(hystSpec, avrCtx)).toMatchObject({ highTh: 600, lowTh: 550 });
    expect(resolveDefaultPatternConfig(hystSpec, espCtx)).toMatchObject({ highTh: 2400, lowTh: 2200 });
    expect(hystSpec.validate({ highTh: 500, lowTh: 500 }, avrCtx)).toEqual({ key: 'cb.warnHystOrder' });
    expect(mapSpec.validate({ inMin: 100, inMax: 100, outMin: 0, outMax: 100 }, avrCtx)).toEqual({
      key: 'cb.warnEqualRange'
    });

    const irqSpec = getPatternSpec('pin_interrupt')!;
    const avrIrq0 = resolveDefaultPatternConfig(irqSpec, avrCtx, 0);
    const avrIrq1 = resolveDefaultPatternConfig(irqSpec, avrCtx, 1);
    expect(avrIrq0.pin).toBe('D2');
    expect(avrIrq1.pin).toBe('D3');

    const espPinField = irqSpec.configSchema.find((f) => f.key === 'pin')!;
    const espPinOpts = resolveFieldOptions(espPinField, espCtx).map((o) => o.value);
    expect(espPinOpts.length).toBeGreaterThanOrEqual(4);
    expect(espPinOpts).not.toContain('D2');
    expect(espPinOpts).not.toContain('GPIO8'); // default I2C SDA
    expect(espPinOpts).not.toContain('GPIO9'); // default I2C SCL
  });

  it('computes accurate AVR SRAM formulas and clamps/sanitizes invalid inputs across all new patterns', () => {
    const ctx = makeEvalCtx();
    expect(estimatePatternSram('pin_interrupt', { mode: 'flag' }, ctx)).toBe(1);
    expect(estimatePatternSram('pin_interrupt', { mode: 'counter' }, ctx)).toBe(2);
    expect(estimatePatternSram('line_parser', { bufSize: 32 }, ctx)).toBe(34);
    expect(estimatePatternSram('data_struct', {}, ctx)).toBe(7);
    expect(estimatePatternSram('ring_buffer', { capacity: 8 }, ctx)).toBe(19);
    expect(estimatePatternSram('lookup_table', { values: '0, 16, 64, 144, 255' }, ctx)).toBe(5);
    expect(estimatePatternSram('map_clamp', {}, ctx)).toBe(0);
    expect(estimatePatternSram('moving_average', { windowSize: '8' }, ctx)).toBe(22);
    expect(estimatePatternSram('hysteresis', {}, ctx)).toBe(1);
    expect(estimatePatternSram('slew_ramp', {}, ctx)).toBe(8);
    expect(estimatePatternSram('status_codes', {}, ctx)).toBe(1);

    const timerSpec = getPatternSpec('timer')!;
    expect(normalizePatternConfig(timerSpec, { name: 'while', intervalMs: 999999 }, ctx)).toEqual({
      name: 'tick',
      intervalMs: 60000
    });

    const lutSpec = getPatternSpec('lookup_table')!;
    expect(normalizePatternConfig(lutSpec, { name: 'int', values: '-5, 300, abc, 42' }, ctx)).toEqual({
      name: 'curveLut',
      values: '0, 255, 42'
    });

    expect(
      computePatternsSram(
        [
          { blockId: 'b1', type: 'data_struct', config: {} },
          { blockId: 'b2', type: 'ring_buffer', config: { capacity: 8 } },
          { blockId: 'b3', type: 'slew_ramp', config: {} }
        ],
        ctx
      )
    ).toBe(7 + 19 + 8);
  });

  it('enforces hard cut: defensively drops obsolete pre-P1 block IDs in validateProjectDocument()', () => {
    expect(isPatternId('debug_tick')).toBe(false);
    expect(isPatternId('btn_callbacks')).toBe(false);
    expect(isPatternId('oled_grid')).toBe(false);
    expect(isPatternId('motor_seq')).toBe(false);
    expect(isPatternId('hid_guard')).toBe(false);
    expect(isPatternId('edge_debounce')).toBe(false);

    const doc = validateProjectDocument({
      schema: 'kcomp-project/1',
      appVersion: '0.4.6',
      name: 'LegacyTest',
      nodes: [
        {
          id: 'node_0',
          boardId: 'kcomp-v2',
          codeProfile: 'kcomp-avr',
          onboard: {},
          oledPaged: false,
          modules: [],
          codeBlocks: [
            { type: 'fsm', config: { states: 'IDLE, RUN' } },
            { type: 'debug_tick', config: { intervalMs: 500 } },
            { type: 'pin_interrupt', config: { name: 'enc', pin: 'D2', edge: 'RISING', mode: 'counter' } },
            { type: 'edge_debounce', config: {} },
            { type: 'telemetry', config: { intervalMs: 200, format: 'plotter' } }
          ]
        }
      ],
      links: [],
      uiPrefs: { wireMode: 'smart', snapToGrid: true, codeHints: true }
    });

    expect(doc.nodes[0].codeBlocks.map((b) => b.type)).toEqual(['fsm', 'pin_interrupt', 'telemetry']);
  });

  it('strictly hides and never emits K-Comp AVR hw_context patterns on ESP32-S3 profiles', () => {
    const espCppCtx = makeEvalCtx({
      board: ESP32_S3_DEVKIT_BOARD,
      codeProfile: 'generic-scaffold',
      language: 'cpp',
      comps: ['ir-rx'],
      onboards: ['onboard_oled', 'onboard_start', 'onboard_joystick']
    });
    const espPyCtx = makeEvalCtx({
      board: ESP32_S3_DEVKIT_BOARD,
      codeProfile: 'micropython-esp32',
      language: 'python',
      comps: ['ir-rx'],
      onboards: ['onboard_oled', 'onboard_start', 'onboard_joystick']
    });

    for (const ctx of [espCppCtx, espPyCtx]) {
      const avail = listAvailablePatterns(ctx);
      expect(avail.length).toBe(19);
      expect(avail.some((s) => s.category === 'hw_context')).toBe(false);
    }

    const hwOnlyBlocks: CodeBlockInstance[] = [
      { blockId: 'b1', type: 'kcomp_btn_callbacks', config: { buttons: 'both' } },
      { blockId: 'b2', type: 'kcomp_oled_grid', config: { cols: 3, rows: 3 } },
      { blockId: 'b3', type: 'joy_4way', config: {} },
      { blockId: 'b4', type: 'ir_switch', config: {} }
    ];

    expect(emitCppPatterns(hwOnlyBlocks, espCppCtx, true).activePatternIds).toEqual([]);
    expect(emitPythonPatterns(hwOnlyBlocks, espPyCtx, true).activePatternIds).toEqual([]);
  });

  it('allocates collision-free deterministic identifiers in PatternNameScope even for reserved keywords', () => {
    const scope = new PatternNameScope();
    expect(scope.claimVar('tick', 'tick', 'camel')).toBe('tick');
    expect(scope.claimVar('tick', 'tick', 'camel')).toBe('tick2');
    expect(scope.claimVar('loop', 'item', 'camel')).toBe('item');
    expect(scope.claimMacro('STATE_IDLE')).toBe('STATE_IDLE');
    expect(scope.claimMacro('STATE_IDLE')).toBe('STATE_IDLE_2');
    expect(scope.claimType('SensorData')).toBe('SensorData');
    expect(scope.claimType('SensorData')).toBe('SensorData2');
  });
});

describe('Stage 2 — All-19 Universal + Multi-Instance Combinatorics, Ordering & Zero Collisions', () => {
  const all19UniversalPlusMulti: CodeBlockInstance[] = [
    { blockId: 'b_eva', type: 'eva', config: {} },
    { blockId: 'b_toggle', type: 'toggle', config: { varName: 'isActive' } },
    { blockId: 'b_fsm', type: 'fsm', config: { states: 'IDLE, ACTIVE, ERROR', varName: 'systemState' } },
    { blockId: 'b_seq', type: 'step_seq', config: { name: 'seqStep', steps: 4 } },
    { blockId: 'b_t1', type: 'timer', config: { name: 'tick', intervalMs: 100 } },
    { blockId: 'b_t2', type: 'timer', config: { name: 'tick', intervalMs: 250 } },
    { blockId: 'b_t3', type: 'timer', config: { name: 'tick', intervalMs: 500 } },
    { blockId: 'b_o1', type: 'oneshot', config: { name: 'timeout', durationMs: 2000 } },
    { blockId: 'b_o2', type: 'oneshot', config: { name: 'timeout', durationMs: 1000 } },
    { blockId: 'b_irq1', type: 'pin_interrupt', config: { name: 'irqEvent', pin: 'D2', edge: 'FALLING', mode: 'flag' } },
    { blockId: 'b_irq2', type: 'pin_interrupt', config: { name: 'irqEvent', pin: 'D3', edge: 'RISING', mode: 'counter' } },
    { blockId: 'b_parse', type: 'char_parser', config: { source: 'serial', chars: 'S, X, 1' } },
    { blockId: 'b_line', type: 'line_parser', config: { source: 'serial', bufSize: 32 } },
    { blockId: 'b_struct', type: 'data_struct', config: { structName: 'SensorData', varName: 'measurement' } },
    { blockId: 'b_ring', type: 'ring_buffer', config: { name: 'rxRing', capacity: 8 } },
    { blockId: 'b_lut', type: 'lookup_table', config: { name: 'curveLut', values: '0, 16, 64, 144, 255' } },
    { blockId: 'b_map', type: 'map_clamp', config: { inMin: 0, inMax: 1023, outMin: 0, outMax: 100 } },
    { blockId: 'b_avg', type: 'moving_average', config: { name: 'sensorAvg', windowSize: '8' } },
    { blockId: 'b_hyst', type: 'hysteresis', config: { name: 'alarm', highTh: 600, lowTh: 550 } },
    { blockId: 'b_ramp', type: 'slew_ramp', config: { name: 'outputRamp', stepSize: 5, intervalMs: 20 } },
    { blockId: 'b_tel', type: 'telemetry', config: { intervalMs: 250, format: 'plotter' } },
    { blockId: 'b_err', type: 'status_codes', config: { codes: 'OK, TIMEOUT, RANGE, BUS' } },
    { blockId: 'b_guard', type: 'safety_guard', config: { varName: 'outputArmed', timeoutMs: 5000 } }
  ];

  const allHwContext: CodeBlockInstance[] = [
    { blockId: 'b_btn', type: 'kcomp_btn_callbacks', config: { buttons: 'both' } },
    { blockId: 'b_grid', type: 'kcomp_oled_grid', config: { cols: 4, rows: 3, cellSize: 16, cursor: true } },
    { blockId: 'b_joy', type: 'joy_4way', config: { threshold: 260 } },
    { blockId: 'b_ir', type: 'ir_switch', config: {} },
    { blockId: 'b_bat', type: 'battery_monitor', config: {} }
  ];

  beforeEach(() => resetWorkbenchForCodegen('kcomp-v2', 'board-driver-cpp'));

  it('emits all 24 patterns combined on K-Comp V2 (AVR) in strict C order (includes < defines < types < globals < isr < helpers < EVA < setup < loop)', () => {
    state.onboard.onboard_start = true;
    state.onboard.onboard_select = true;
    state.onboard.onboard_oled = true;
    state.onboard.onboard_joystick = true;
    state.codeBlocks = [...all19UniversalPlusMulti, ...allHwContext];

    const code = buildSketchModel(computeDipStates()).plainText;

    const idxInclude = code.indexOf('#include <kcomp_oled_grid.h>');
    const idxDefine = code.indexOf('#define STATE_IDLE 0');
    const idxType = code.indexOf('struct SensorData {');
    const idxGlobal = code.indexOf('volatile bool irqEventFlag = false;');
    const idxIsr = code.indexOf('void onIrqEventIsr() {');
    const idxHelper = code.indexOf('void processSensorData(const SensorData* data)');
    const idxEva = code.indexOf('void readInputs()');
    const idxSetup = code.indexOf('void setup()');
    const idxLoop = code.indexOf('void loop()');

    expect(idxInclude).toBeGreaterThan(-1);
    expect(idxDefine).toBeGreaterThan(idxInclude);
    expect(idxType).toBeGreaterThan(idxDefine);
    expect(idxGlobal).toBeGreaterThan(idxType);
    expect(idxIsr).toBeGreaterThan(idxGlobal);
    expect(idxHelper).toBeGreaterThan(idxIsr);
    expect(idxEva).toBeGreaterThan(idxHelper);
    expect(idxSetup).toBeGreaterThan(idxEva);
    expect(idxLoop).toBeGreaterThan(idxSetup);

    // AVR safety & multi-instance uniqueness
    expect(code).not.toContain('IRAM_ATTR');
    expect(code).toContain('noInterrupts();');
    expect(code).toContain('interrupts();');
    expect(code).toContain('void onIrqEventIsr2() {');
    expect(code).toContain('const uint16_t TICK_INTERVAL_MS_3 = 500;');
    expect(code).toContain('#define ERR_OK 0');
    expect(code).toContain('#define RX_LINE_BUF_SIZE 32');
    expect(code).toContain('int32_t scaleLinear(');
    expect(code).toContain('int16_t updateSensorAvg(');
    expect(code).toContain('bool updateAlarmHyst(');
    expect(code).toContain('bool rxRingPush(');
    expect(code).not.toContain('String ');
    expect(code).not.toContain('moveGridCursor');
    expect(code).not.toMatch(/\bArduino\b/i);
  });

  it('emits all 19 universal patterns on ESP32-S3 (generic-scaffold C++) with IRAM_ATTR ISRs and zero kcomp_* leakage', () => {
    resetWorkbenchForCodegen('esp32-s3-devkit', 'generic-scaffold');
    state.codeBlocks = [...all19UniversalPlusMulti, ...allHwContext];

    const code = buildSketchModel(computeDipStates()).plainText;
    expect(code).toContain('void IRAM_ATTR onIrqEventIsr() {');
    expect(code).toContain('void IRAM_ATTR onIrqEventIsr2() {');
    expect(code).toContain('struct SensorData {');
    expect(code).toContain('#define ERR_BUS 3');
    expect(code).not.toContain('kcomp_');
    expect(code).not.toMatch(/\bArduino\b/i);
  });

  it('emits all 19 universal patterns in MicroPython with Pin.irq, __slots__, tuple LUT and complete global declarations', () => {
    resetWorkbenchForCodegen('esp32-s3-devkit', 'micropython-esp32');
    state.codeBlocks = [...all19UniversalPlusMulti, ...allHwContext];

    const code = buildSketchModel(computeDipStates()).plainText;
    expect(code).toContain('from machine import Pin');
    expect(code).toContain('class SensorData:');
    expect(code).toContain('__slots__ = ("timestamp_ms", "raw_value", "valid")');
    expect(code).toContain('CURVE_LUT = (0, 16, 64, 144, 255)');
    expect(code).toContain('def on_irq_event_irq(_pin):');
    expect(code).toContain('def on_irq_event_irq_2(_pin):');
    expect(code).toContain('.irq(trigger=Pin.IRQ_FALLING, handler=on_irq_event_irq)');
    expect(code).toContain('.irq(trigger=Pin.IRQ_RISING, handler=on_irq_event_irq_2)');
    expect(code).toContain('def rx_ring_push(value):');
    expect(code).toContain('def scale_linear(val, in_min, in_max, out_min, out_max):');
    expect(code).toContain('def update_sensor_avg(raw_sample):');
    expect(code).toContain('def update_alarm_hyst(value):');
    expect(code).toContain('ERR_OK = 0');
    expect(code).not.toContain('kcomp_');

    // Verify input & logic global declarations cover every mutated module variable
    const readInputsBody = code.slice(code.indexOf('def read_inputs():'), code.indexOf('def update_logic():'));
    const inGlobal = readInputsBody.match(/^\s+global\s+(.+)$/m);
    expect(inGlobal).not.toBeNull();
    const inSet = new Set(inGlobal![1].split(',').map((s) => s.trim()));
    for (const v of ['irq_event_flag', 'irq_event_count', 'rx_line_idx']) {
      expect(inSet.has(v), `Missing read_inputs global: ${v}`).toBe(true);
    }

    const updateBody = code.slice(code.indexOf('def update_logic():'), code.indexOf('def render_outputs():'));
    const upGlobal = updateBody.match(/^\s+global\s+(.+)$/m);
    expect(upGlobal).not.toBeNull();
    const upSet = new Set(upGlobal![1].split(',').map((s) => s.trim()));
    for (const v of [
      'seq_step',
      'seq_step_done',
      'last_tick_ms',
      'last_tick_ms_2',
      'last_tick_ms_3',
      'timeout_active',
      'timeout_active_2',
      'output_ramp_current',
      'last_output_ramp_ms',
      'output_armed'
    ]) {
      expect(upSet.has(v), `Missing update_logic global: ${v}`).toBe(true);
    }

    // Stage 3 real-toolchain Python AST syntax check (with/without EVA and with/without hints)
    const pyBin = spawnSync('python', ['--version'], { encoding: 'utf-8' }).status === 0 ? 'python' : null;
    if (pyBin) {
      for (const hints of [true, false]) {
        for (const withEva of [true, false]) {
          state.codeHints = hints;
          state.codeBlocks = withEva
            ? [...all19UniversalPlusMulti]
            : all19UniversalPlusMulti.filter((b) => b.type !== 'eva');
          const pyCode = buildSketchModel(computeDipStates()).plainText;
          const res = spawnSync(pyBin, ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
            input: pyCode,
            encoding: 'utf-8'
          });
          expect(res.status, `Python AST syntax error (hints=${hints}, eva=${withEva}): ${res.stderr}`).toBe(0);
        }
      }
    }
  });

  it('renders declarative config editor HTML directly from PatternSpec.configSchema for all 24 patterns', () => {
    const ctx = makeEvalCtx({
      board: KCOMP_V2_BOARD,
      codeProfile: 'board-driver-cpp',
      onboards: ['onboard_oled', 'onboard_start', 'onboard_joystick']
    });

    for (const spec of PATTERN_LIST) {
      const inst: CodeBlockInstance = {
        blockId: `blk_${spec.id}`,
        type: spec.id,
        config: resolveDefaultPatternConfig(spec, ctx, 0)
      };
      const html = buildPatternConfigEditorHtml(inst, ctx);
      if (spec.configSchema.length === 0) {
        expect(html).toBe('');
      } else {
        for (const field of spec.configSchema) {
          expect(html, `Missing field ${field.key} in editor for ${spec.id}`).toContain(`data-cb-key="${field.key}"`);
        }
      }
    }
  });

  it('renders language-adaptive guide overview (tier filter, grouping, conditional hw_context) and detail sheet (C++ vs MicroPython)', () => {
    document.body.innerHTML = `
      <div id="blockInfoModal" class="hidden">
        <span id="blockModalIcon"></span>
        <h2 id="blockModalTitle"></h2>
        <p id="blockModalSub"></p>
        <div id="blockModalBadges"></div>
        <div id="blockModalBody"></div>
        <button id="btnBlockBackOverview"></button>
        <div id="blockNavGroup">
          <button id="btnBlockPrev"></button>
          <button id="btnBlockNext"></button>
        </div>
        <button id="btnBlockModalRemove"></button>
        <button id="btnBlockModalAdd"></button>
      </div>`;

    // 1. K-Comp V2 with OLED shows all 19 universal + kcomp_oled_grid in hw_context
    resetWorkbenchForCodegen('kcomp-v2', 'board-driver-cpp');
    state.onboard.onboard_oled = true;
    openBlocksOverview();
    expect(document.querySelectorAll('[data-bguide-open]').length).toBe(20);
    expect(document.querySelector('.bguide-hw-section')).not.toBeNull();

    // The filter shows the names of the levels, as the sections do (#98)
    const pills = Array.from(document.querySelectorAll('[data-pguide-tier]'), (b) => b.textContent!.replace(' ★', ''));
    expect(pills).toEqual(['bguide.filterAll', 'bguide.tier.L1', 'bguide.tier.L2', 'bguide.tier.L3'].map((key) => en.strings[key]));

    // Filter to L1 only (5 universal L1 patterns)
    document.querySelector<HTMLButtonElement>('[data-pguide-tier="L1"]')!.click();
    expect(document.querySelectorAll('[data-bguide-open]').length).toBe(5);

    // Group by Tier & reset to All
    document.querySelector<HTMLButtonElement>('[data-pguide-tier="all"]')!.click();
    document.querySelector<HTMLButtonElement>('[data-pguide-group="tier"]')!.click();
    expect(document.querySelectorAll('.bguide-ov-section h3').length).toBe(4); // L1, L2, L3 + hw_context

    // Detail sheet in C++ shows struct & anti-pattern comparison without pyNote
    openBlockInfo('data_struct');
    const cppBody = document.getElementById('blockModalBody')!.innerHTML;
    expect(cppBody).toContain('struct');
    expect(cppBody).toContain('bguide-anti-grid');
    expect(cppBody).not.toContain('bguide-mem-note');

    // 2. ESP32-S3 MicroPython hides hw_context completely and switches detail sheet to MicroPython + pyNote
    resetWorkbenchForCodegen('esp32-s3-devkit', 'micropython-esp32');
    openBlocksOverview();
    expect(document.querySelector('.bguide-hw-section')).toBeNull();
    expect(document.querySelectorAll('[data-bguide-open]').length).toBe(19);

    openBlockInfo('data_struct');
    const pyBody = document.getElementById('blockModalBody')!.innerHTML;
    expect(pyBody).toContain('__slots__');
    expect(pyBody).toContain('bguide-mem-note');
    expect(document.getElementById('blockModalBadges')!.textContent).toContain('MicroPython');

    document.body.innerHTML = '';
  });
});
