// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Architecture Hardening Suite (v0.3.3): UI Session Store, Workspace Lifecycle, Pluggable Rules & Layer Boundaries
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, setActiveBoard } from '../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  clearRuntimeModuleGuideOverrides,
  loadDriverPackL10n,
  loadModuleGuides,
  setRuntimeModuleGuideOverride
} from '../catalog';
import { mergeInfoPitfalls } from '../core/doc-sections';
import { state, getActiveOnboardDefs, isCatalogGroupMode } from '../core/state';
import {
  DEFAULT_CONSTRAINT_RULES,
  addComponent,
  computeCriticalWarnings,
  evaluateConstraintRules,
  reassignComponentPin,
  type HardwareConstraintRule
} from '../core/hardware';
import { initI18n, loadLocale, setLocale } from '../i18n';
import { DEFAULT_NODE_ID, UI_SCALE_FACTORS, appBus, projectStore, settingsStore, uiSessionStore, type DerivedWorkspace } from '../store';
import { SETTINGS_STORAGE_KEY } from '../store/settings';
import { BOARD_USB_SERIAL_ANCHOR_ID } from '../types';
import { buildSketchRenderData } from '../core/codegen';
import { applyUiScaleToDom, syncAutoSaveUI } from '../ui/chrome-prefs';
import { renderActiveComponentsInspector, renderCatalogList, renderCategoryTabs, renderOnboardBar } from '../ui/inspector';
import { openComponentInfo } from '../ui/modals';
import { mountBoardSvg, setHwHover } from '../ui/workbench';
import { WIRE_DASH_PATTERNS, getWireDashPattern } from '../ui/workbench/wires/types';
import { applyProjectDocument, serializeProjectDocument } from '../core/persistence';
import {
  SerialLogRingBuffer,
  SerialPlotRingBuffer,
  SerialPortStateMachine,
  buildCompileCacheKey,
  getArtifactFlashAddress,
  parseCompilerDiagnostics,
  parseSerialPlotLine
} from '../services';
import {
  activateWorkspace,
  getActiveWorkspace,
  initWorkspaceShell,
  registerWorkspaceLoader,
  resetWorkspaceShell,
  setActiveWorkspace,
  type WorkspaceContext,
  type WorkspaceModule
} from '../workspaces';

function resetArchEnv(boardId = 'esp32-s3-devkit') {
  initI18n();
  resetWorkspaceShell();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = board.defaultCodeProfile;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  if (board.capabilities.hasWirelessSlot) state.onboard.onboard_wireless = false;

  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }

  document.body.innerHTML = `
    <nav id="workspaceSwitchSlot"></nav>
    <section id="workspaceStage" class="workspace-stage hidden"></section>
    <main id="workspace" class="workspace"></main>`;
}

describe('Store Separation & Multi-Node Session Foundation (v0.3.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('tracks ephemeral UI session state independently and emits workspace:changed & node:changed events', () => {
    const events: string[] = [];
    const sessionChanges: string[] = [];

    appBus.on('workspace:changed', ({ previousId, workspaceId }) => {
      events.push(`ws:${previousId}->${workspaceId}`);
    });
    appBus.on('node:changed', ({ previousNodeId, nodeId }) => {
      events.push(`node:${previousNodeId}->${nodeId}`);
    });
    const unsub = uiSessionStore.subscribe((_snap, keys) => {
      sessionChanges.push(keys.join(','));
    });

    expect(projectStore.getActiveNodeId()).toBe(DEFAULT_NODE_ID);
    projectStore.setActiveNodeId('node_ai_host');
    expect(projectStore.getActiveNodeId()).toBe('node_ai_host');

    uiSessionStore.patch({ theme: 'light', sidebarCollapsed: true });
    expect(uiSessionStore.get().theme).toBe('light');
    expect(uiSessionStore.get().sidebarCollapsed).toBe(true);

    setActiveWorkspace('device');
    expect(events).toEqual([
      'node:node_0->node_ai_host',
      'ws:hardware->device'
    ]);
    expect(sessionChanges.length).toBe(3);

    unsub();
  });

  it('routes hardware mutation notifications over appBus ui:toast without DOM coupling', async () => {
    const toasts: string[] = [];
    appBus.on('ui:toast', ({ msg }) => toasts.push(msg));

    // Attempting to add K-Comp-V2-only wireless slot module on ESP32-S3 emits a ui:toast event
    await addComponent('hc05', { skipUndo: true });
    expect(toasts.length).toBe(1);
    expect(toasts[0]).toContain('ESP32-S3');
  });
});

describe('Strict Workspace Module Lifecycle & Lazy Loading (v0.3.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));
  afterEach(() => { resetWorkspaceShell(); document.body.innerHTML = ''; });

  it('executes mount(), onProjectChange(), onActiveNodeChange(), and unmount() on lazy-loaded workspaces', async () => {
    const lifecycleLog: string[] = [];
    let loaderCalls = 0;

    const customDeviceMod: WorkspaceModule = {
      id: 'device',
      mount(container: HTMLElement, ctx: WorkspaceContext) {
        lifecycleLog.push(`mount:${ctx.getActiveNodeId()}`);
        container.innerHTML = `<div class="custom-device">${ctx.getDerived().board.id}</div>`;
      },
      onProjectChange(derived: DerivedWorkspace) {
        lifecycleLog.push(`project:${derived.netlist.stats.i2cDevices}`);
      },
      onActiveNodeChange(nodeId: string) {
        lifecycleLog.push(`node:${nodeId}`);
      },
      unmount() {
        lifecycleLog.push('unmount');
      }
    };

    registerWorkspaceLoader('device', async () => {
      loaderCalls++;
      return customDeviceMod;
    });

    initWorkspaceShell();
    expect(getActiveWorkspace()).toBe('hardware');
    expect(loaderCalls).toBe(0);

    await activateWorkspace('device');
    expect(loaderCalls).toBe(1);
    expect(document.getElementById('workspaceStage')!.innerHTML).toContain('esp32-s3-devkit');

    // Node change notifies mounted workspace directly
    projectStore.setActiveNodeId('node_1');

    // Re-activating same workspace does not invoke loader twice and calls onProjectChange
    await addComponent('bmi160', { skipUndo: true });
    await activateWorkspace('device');
    expect(loaderCalls).toBe(1);

    // Switching back to hardware cleanly unmounts the mounted module
    setActiveWorkspace('hardware');
    expect(lifecycleLog).toEqual([
      'mount:node_0',
      'node:node_1',
      'project:1',
      'unmount'
    ]);
  });
});

describe('Declarative Pluggable Hardware Constraint Rules (v0.3.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('registers all 14 built-in rules with unique IDs and supports custom board-scoped rule plugins', () => {
    const ids = DEFAULT_CONSTRAINT_RULES.map((r) => r.id);
    expect(ids.length).toBe(14);
    expect(new Set(ids).size).toBe(14);
    expect(ids).toContain('avr-hardware-timers');
    expect(ids).toContain('driver-cardinality');
    expect(ids).toContain('driver-resources');
    expect(ids).toContain('driver-loop-cadence');

    const customAvrRule: HardwareConstraintRule = {
      id: 'custom-avr-only-rule',
      appliesTo: (b) => b.mcu.id === 'atmega328p',
      evaluate: () => [{ critical: false, advisory: true, text: 'AVR custom advisory' }]
    };

    // Does NOT trigger on ESP32-S3
    const espRes = evaluateConstraintRules(
      { board: ESP32_S3_DEVKIT_BOARD, active: [], onboard: {}, extClaims: {} },
      [customAvrRule]
    );
    expect(espRes).toHaveLength(0);

    // DOES trigger on K-Comp V2 (ATmega328P)
    const avrRes = evaluateConstraintRules(
      { board: KCOMP_V2_BOARD, active: [], onboard: {}, extClaims: {} },
      [customAvrRule]
    );
    expect(avrRes).toHaveLength(1);
    expect(avrRes[0].text).toBe('AVR custom advisory');
    expect(computeCriticalWarnings([])).toEqual([]);
  });
});

describe('Layered Architecture Boundaries & Acyclic Module Graph (v0.3.3)', () => {
  const ROOT = process.cwd();
  const SRC = resolve(ROOT, 'src');

  function walkTs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walkTs(full, out);
      else if (entry.endsWith('.ts')) out.push(full);
    }
    return out;
  }

  function resolveRel(fromFile: string, spec: string): string | null {
    const base = resolve(dirname(fromFile), spec);
    for (const cand of [base, `${base}.ts`, join(base, 'index.ts')]) {
      try {
        if (statSync(cand).isFile()) return cand;
      } catch (_) {}
    }
    return null;
  }

  it('enforces zero UI/Workspace imports from core, store, boards, types & services and zero circular imports', () => {
    const files = walkTs(SRC);
    const forbidden: Record<string, Set<string>> = {
      types: new Set(['boards', 'catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui']),
      boards: new Set(['catalog', 'core', 'store', 'services', 'i18n', 'workspaces', 'ui']),
      services: new Set(['core', 'store', 'i18n', 'workspaces', 'ui']),
      core: new Set(['workspaces', 'ui']),
      store: new Set(['workspaces', 'ui'])
    };

    const graph = new Map<string, string[]>();
    const violations: string[] = [];

    for (const file of files) {
      const rel = relative(ROOT, file).replaceAll('\\', '/');
      const parts = rel.split('/');
      const layer = rel.startsWith('src/__tests__/') ? 'test' : (parts[1] || 'root');
      const code = readFileSync(file, 'utf-8');

      if (!rel.endsWith('vite-env.d.ts')) {
        expect(code, `Missing SPDX header in ${rel}`).toContain('SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0');
      }
      expect(code, `Legacy window global found in ${rel}`).not.toMatch(/window\.(?:KCOMP_|__KCOMP_)/);

      const specs: string[] = [];
      const re = /(?:^|\r?\n)\s*(?:import|export)\s+(?:type\s+)?(?:[^;'"]*?\bfrom\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(code)) !== null) {
        const s = m[1] || m[2];
        if (s && s.startsWith('.') && !s.endsWith('.css') && !s.endsWith('.json')) specs.push(s);
      }

      const deps: string[] = [];
      for (const spec of specs) {
        const target = resolveRel(file, spec);
        expect(target, `Unresolved import "${spec}" in ${rel}`).not.toBeNull();
        if (!target) continue;
        const targetRel = relative(ROOT, target).replaceAll('\\', '/');
        const targetLayer = targetRel.startsWith('src/__tests__/') ? 'test' : (targetRel.split('/')[1] || 'root');
        deps.push(targetRel);

        if (forbidden[layer]?.has(targetLayer)) {
          violations.push(`${rel} (${layer}) -> ${targetRel} (${targetLayer})`);
        }
      }
      if (layer !== 'test') graph.set(rel, deps);
    }

    expect(violations).toEqual([]);

    // Verify strictly acyclic runtime module DAG
    const color = new Map<string, number>();
    const cycles: string[] = [];
    const stack: string[] = [];
    const dfs = (node: string) => {
      color.set(node, 1);
      stack.push(node);
      for (const next of graph.get(node) || []) {
        if (!graph.has(next)) continue;
        const c = color.get(next) || 0;
        if (c === 1) {
          cycles.push([...stack.slice(stack.indexOf(next)), next].join(' -> '));
        } else if (c === 0) {
          dfs(next);
        }
      }
      stack.pop();
      color.set(node, 2);
    };
    for (const n of graph.keys()) {
      if (!color.get(n)) dfs(n);
    }
    expect(cycles).toEqual([]);
  });
});


describe('Device & Compiler Service Foundations (v0.3.4)', () => {
  it('enforces exclusive Web Serial port handoff transitions and rejects illegal jumps', () => {
    const sm = new SerialPortStateMachine();
    const seen: string[] = [];
    const unsub = sm.onStateChange((ev) => seen.push(`${ev.previous}->${ev.current}`));

    expect(sm.getState()).toBe('disconnected');
    sm.transition('connecting');
    sm.transition('monitoring');
    // Cannot jump straight from monitoring -> flashing without releasing lock first!
    expect(sm.canTransition('flashing')).toBe(false);
    expect(() => sm.transition('flashing')).toThrow(/Invalid serial port state transition/);

    sm.transition('releasing');
    sm.transition('flashing');
    sm.transition('reconnecting');
    sm.transition('monitoring');
    sm.transition('disconnected');

    expect(seen).toEqual([
      'disconnected->connecting',
      'connecting->monitoring',
      'monitoring->releasing',
      'releasing->flashing',
      'flashing->reconnecting',
      'reconnecting->monitoring',
      'monitoring->disconnected'
    ]);
    unsub();
  });

  it('caps high-baud serial logs & telemetry samples in fixed-capacity ringbuffers', () => {
    const logBuf = new SerialLogRingBuffer(12);
    const completed = logBuf.pushChunk('line1\r\nline2\npart');
    expect(completed).toEqual(['line1', 'line2']);
    expect(logBuf.pushChunk('ial3\n')).toEqual(['partial3']);
    for (let i = 4; i <= 20; i++) logBuf.pushLine(`line${i}`);
    expect(logBuf.length).toBe(12);
    expect(logBuf.dropped).toBe(8);
    expect(logBuf.getLines()[0]).toBe('line9');
    expect(logBuf.getLines()[11]).toBe('line20');

    const plotBuf = new SerialPlotRingBuffer(10);
    for (let i = 0; i < 15; i++) {
      const sample = parseSerialPlotLine(`temp:${20 + i}, hum:${50 + i}`, 1000 + i * 100);
      if (sample) plotBuf.push(sample);
    }
    expect(plotBuf.length).toBe(10);
    expect(plotBuf.getChannels()).toEqual(['temp', 'hum']);
    expect(plotBuf.getSamples()[0].channels.temp).toBe(25);
  });

  it('parses GCC diagnostics, resolves multi-segment flash offsets, and produces deterministic build cache keys', () => {
    const rawLog = [
      'sketch.ino:14:9: error: expected ";" before "}" token',
      'sketch.ino:22:5: warning: unused variable "x"',
      'unrelated build output line'
    ].join('\n');
    const diags = parseCompilerDiagnostics(rawLog);
    expect(diags).toHaveLength(2);
    expect(diags[0]).toEqual({
      severity: 'error',
      file: 'sketch.ino',
      line: 14,
      column: 9,
      message: 'expected ";" before "}" token'
    });
    expect(diags[1].severity).toBe('warning');

    expect(getArtifactFlashAddress({ format: 'bin', filename: 'app.bin', data: new Uint8Array([1]), address: 0x10000 })).toBe(0x10000);
    expect(getArtifactFlashAddress({ format: 'hex', filename: 'fw.hex', data: new Uint8Array([1]) })).toBe(0);

    const k1 = buildCompileCacheKey({
      boardId: 'esp32-s3-devkit',
      mcu: 'esp32s3',
      codeProfile: 'generic-scaffold',
      libraries: ['Wire', 'BMI160'],
      files: [{ path: 'b.h', content: '// b' }, { path: 'a.ino', content: 'void setup(){}' }]
    });
    const k2 = buildCompileCacheKey({
      boardId: 'esp32-s3-devkit',
      mcu: 'esp32s3',
      codeProfile: 'generic-scaffold',
      libraries: ['BMI160', 'Wire'],
      files: [{ path: 'a.ino', content: 'void setup(){}' }, { path: 'b.h', content: '// b' }]
    });
    expect(k1).toBe(k2);
  });
});

describe('Multi-Node Graph Store & Headless Core Isolation (v0.3.4)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('round-trips secondary nodes and inter-node links through canonical ProjectDocument v1 persistence', async () => {
    await addComponent('bmi160', { skipUndo: true });
    const hostNode = projectStore.addNode('kcomp-v2', 'node_aux');
    expect(hostNode.id).toBe('node_aux');
    projectStore.addLink({
      id: 'link_uart_1',
      fromNodeId: 'node_0',
      toNodeId: 'node_aux',
      bus: 'uart',
      label: 'Telemetry UART'
    });

    const exported = serializeProjectDocument();
    expect(exported.nodes.map((n) => n.id)).toEqual(['node_0', 'node_aux']);
    expect(exported.links).toHaveLength(1);
    expect(exported.links[0].bus).toBe('uart');

    // Reset and restore -> multi-node topology stays intact!
    projectStore.reset();
    appBus.handle('board:switch', ({ boardId }) => {
      const b = setActiveBoard(boardId);
      state.boardId = b.id;
      state.codeProfile = b.defaultCodeProfile;
    });
    await applyProjectDocument(exported, false);
    expect(projectStore.listNodes().map((n) => n.id)).toEqual(['node_0', 'node_aux']);
    expect(projectStore.getLinks()).toHaveLength(1);
    expect(projectStore.getLinks()[0].id).toBe('link_uart_1');
  });

  it('emits decoupled UI sync events over appBus from headless persistence without touching DOM', async () => {
    const events: string[] = [];
    appBus.on('history:updateButtons', () => events.push('history:updateButtons'));
    appBus.on('ui:syncProjectName', () => events.push('ui:syncProjectName'));
    appBus.on('ui:syncWorkbenchToggles', () => events.push('ui:syncWorkbenchToggles'));

    const doc = serializeProjectDocument();
    await applyProjectDocument(doc, true);

    expect(events).toContain('history:updateButtons');
    expect(events).toContain('ui:syncProjectName');
    expect(events).toContain('ui:syncWorkbenchToggles');
  });

  it('keeps pure headless domain modules completely free of document.* DOM access', () => {
    const ROOT = process.cwd();
    const headlessFiles = [
      'src/catalog/driver-pack-validator.ts',
      'src/catalog/driver-pack-registry.ts',
      'src/catalog/module-guide-parser.ts',
      'src/catalog/module-markdown.ts',
      'src/catalog/module-guides.ts',
      'src/catalog/module-catalog.ts',
      'src/catalog/module-validator.ts',
      'src/core/breadboard.ts',
      'src/core/carrier-breadboard.ts',
      'src/core/code-blocks.ts',
      'src/core/code-blocks-sram.ts',
      'src/core/patterns/index.ts',
      'src/core/patterns/validators.ts',
      'src/core/patterns/config-normalizer.ts',
      'src/core/patterns/registry.ts',
      'src/core/patterns/defs-core.ts',
      'src/core/patterns/defs-data.ts',
      'src/core/patterns/defs-signal-safety.ts',
      'src/core/patterns/defs-hw-context.ts',
      'src/core/patterns/guide-snippets.ts',
      'src/core/patterns/guide-snippets-core.ts',
      'src/core/patterns/guide-snippets-signal-hw.ts',
      'src/core/code-profiles.ts',
      'src/core/codegen.ts',
      'src/core/codegen/types.ts',
      'src/core/codegen/cpp-highlighter.ts',
      'src/core/codegen/python-highlighter.ts',
      'src/core/codegen/cpp-emitter.ts',
      'src/core/codegen/micropython-emitter.ts',
      'src/core/codegen/patterns/assembler.ts',
      'src/core/codegen/patterns/cpp/index.ts',
      'src/core/codegen/patterns/cpp/structure-timing.ts',
      'src/core/codegen/patterns/cpp/input-data.ts',
      'src/core/codegen/patterns/cpp/signal-safety.ts',
      'src/core/codegen/patterns/cpp/hw-context.ts',
      'src/core/codegen/patterns/python/index.ts',
      'src/core/codegen/patterns/python/structure-timing.ts',
      'src/core/codegen/patterns/python/input-data.ts',
      'src/core/codegen/patterns/python/signal-safety.ts',
      'src/core/codegen/patterns/python/hw-context.ts',
      'src/core/codegen/registry.ts',
      'src/core/document.ts',
      'src/core/persistence.ts',
      'src/core/state.ts',
      'src/core/netlist.ts',
      'src/core/routing.ts',
      'src/core/routing/geometry.ts',
      'src/core/routing/curved.ts',
      'src/core/routing/corridors.ts',
      'src/core/routing/waypoints.ts',
      'src/core/selftest.ts',
      'src/core/selftest-micropython.ts',
      'src/core/proposal.ts',
      'src/core/hardware/catalog-queries.ts',
      'src/core/hardware/pin-allocator.ts',
      'src/core/hardware/resources.ts',
      'src/core/hardware/mutations.ts',
      'src/core/hardware/rules/driver-cardinality.ts',
      'src/core/hardware/rules/driver-resources.ts',
      'src/core/hardware/rules/driver-loop-cadence.ts',
      'src/services/compiler-provider.ts',
      'src/services/compiler-http.ts',
      'src/services/flash/micropython-repl-flasher.ts',
      'src/services/selftest-runner.ts',
      'src/services/device-transport.ts',
      'src/services/signal-dsp.ts',
      'src/services/web-serial-types.ts',
      'src/services/web-serial-transport.ts',
      'src/services/simulator-transport.ts',
      'src/services/device-session.ts',
      'src/services/program-ir.ts',
      'src/store/bus.ts',
      'src/store/derived.ts',
      'src/store/index.ts',
      'src/store/nodes.ts',
      'src/store/ui-session.ts',
      'src/store/settings.ts'
    ];
    for (const rel of headlessFiles) {
      const code = readFileSync(resolve(ROOT, rel), 'utf-8');
      expect(code, `Unexpected document.* access in headless module ${rel}`).not.toMatch(/\bdocument\./);
    }
  });

  it('keeps codegen emitters 100% pure functional without global state singleton imports', () => {
    const ROOT = process.cwd();
    const pureCodegenEmitters = [
      'src/core/codegen/types.ts',
      'src/core/codegen/hardware-emitter.ts',
      'src/core/codegen/cpp-emitter.ts',
      'src/core/codegen/micropython-emitter.ts',
      'src/core/codegen/registry.ts'
    ];
    for (const rel of pureCodegenEmitters) {
      const code = readFileSync(resolve(ROOT, rel), 'utf-8');
      expect(code, `Unexpected global state import in ${rel}`).not.toMatch(/from\s+['"]\.\.\/state['"]/);
      expect(code, `Unexpected global hardware import in ${rel}`).not.toMatch(/from\s+['"]\.\.\/hardware['"]/);
    }
  });
});


describe('Skill-Level Presets & Granular Feature Settings (v0.4.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('defaults to Professional preset, switches presets cleanly, and auto-detects Custom vs exact preset matches', () => {
    expect(settingsStore.getPreset()).toBe('professional');
    expect(settingsStore.getFeature('optionalPins')).toBe(true);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(true);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(true);
    expect(settingsStore.getFeature('plotterFft')).toBe(true);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(true);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(true);
    expect(settingsStore.getFeature('codeProfiles')).toBe(true);
    expect(settingsStore.getFeature('deviceWorkspace')).toBe(true);

    // Beginner hides advanced pin, power, address, FFT, Shield PCB, Discrete Circuits & preview controls for a clutter-free start
    settingsStore.applyPreset('beginner', false);
    expect(settingsStore.getPreset()).toBe('beginner');
    expect(settingsStore.getFeature('optionalPins')).toBe(false);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(false);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(false);
    expect(settingsStore.getFeature('plotterFft')).toBe(false);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(false);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(false);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(false);
    expect(settingsStore.getFeature('deviceWorkspace')).toBe(true);

    // Intermediate unlocks optional pins, I2C address switcher & Shield PCB Editor without Discrete Circuits, power rail, FFT or Program preview
    settingsStore.applyPreset('intermediate', false);
    expect(settingsStore.getPreset()).toBe('intermediate');
    expect(settingsStore.getFeature('optionalPins')).toBe(true);
    expect(settingsStore.getFeature('i2cAddressSwitch')).toBe(true);
    expect(settingsStore.getFeature('shieldWorkspace')).toBe(true);
    expect(settingsStore.getFeature('discreteCircuits')).toBe(false);
    expect(settingsStore.getFeature('previewWorkspaces')).toBe(false);
    expect(settingsStore.getFeature('powerRailSwitch')).toBe(false);
    expect(settingsStore.getFeature('plotterFft')).toBe(false);

    // Flipping an individual toggle transitions preset to 'custom'
    settingsStore.setFeature('plotterFft', true, false);
    expect(settingsStore.getPreset()).toBe('custom');
    expect(settingsStore.getFeature('plotterFft')).toBe(true);
  });

  it('gates Workspace tabs in the topbar switcher across Beginner, Intermediate & Professional presets', () => {
    initWorkspaceShell();
    const getTabIds = () =>
      Array.from(document.querySelectorAll<HTMLElement>('#workspaceSwitchSlot [data-ws-id]')).map((el) => el.dataset.wsId);

    // Professional default shows all 4 workspace tabs (including Program preview)
    expect(getTabIds()).toEqual(['hardware', 'program', 'device', 'shield']);

    // Intermediate graduates Shield PCB while keeping Program v0.6 preview hidden
    settingsStore.applyPreset('intermediate', false);
    expect(getTabIds()).toEqual(['hardware', 'device', 'shield']);

    // Beginner hides Shield PCB & Program preview so topbar stays compact on small monitors
    settingsStore.applyPreset('beginner', false);
    expect(getTabIds()).toEqual(['hardware', 'device']);

    // Disabling Shield PCB while active returns safely to Hardware
    settingsStore.applyPreset('intermediate', false);
    setActiveWorkspace('shield');
    settingsStore.setFeature('shieldWorkspace', false, false);
    expect(getActiveWorkspace()).toBe('hardware');

    // Disabling Device while active returns safely to Hardware
    setActiveWorkspace('device');
    settingsStore.setFeature('deviceWorkspace', false, false);
    expect(getActiveWorkspace()).toBe('hardware');
  });

  it('persists and restores uiFontScale & codeFontScale (86%-130%, 2% steps), migrates legacy uiScale, and syncs DOM CSS vars', () => {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    settingsStore.reset();
    expect(settingsStore.getUiFontScale()).toBe(1);
    expect(settingsStore.getCodeFontScale()).toBe(1);

    // Independent UI (106%) and Code (124%) scales with 2% snapping & bounds clamping
    settingsStore.setUiFontScale(1.061);
    settingsStore.setCodeFontScale(1.24);
    expect(settingsStore.getUiFontScale()).toBe(1.06);
    expect(settingsStore.getCodeFontScale()).toBe(1.24);

    applyUiScaleToDom();
    expect(document.documentElement.style.getPropertyValue('--ui-font-scale')).toBe('1.06');
    expect(document.documentElement.style.getPropertyValue('--code-font-scale')).toBe('1.24');
    expect(document.documentElement.getAttribute('data-ui-scale')).toBe('custom');

    // Persisted in localStorage and restored on init()
    settingsStore.reset();
    settingsStore.init();
    expect(settingsStore.getUiFontScale()).toBe(1.06);
    expect(settingsStore.getCodeFontScale()).toBe(1.24);

    // Clamping at boundaries (0.5 -> 0.86, 2.0 -> 1.30) and preset tag detection
    settingsStore.setUiFontScale(0.5);
    settingsStore.setCodeFontScale(2.0);
    expect(settingsStore.getUiFontScale()).toBe(0.86);
    expect(settingsStore.getCodeFontScale()).toBe(1.3);

    settingsStore.setUiFontScale(UI_SCALE_FACTORS.large);
    applyUiScaleToDom();
    expect(document.documentElement.getAttribute('data-ui-scale')).toBe('large');

    // Legacy `uiScale` string migrates cleanly, invalid values safely fall back to 1
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ uiScale: 'compact', codeFontScale: 'broken' }));
    settingsStore.reset();
    settingsStore.init();
    expect(settingsStore.getUiFontScale()).toBe(UI_SCALE_FACTORS.compact);
    expect(settingsStore.getCodeFontScale()).toBe(1);
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
  });

  it('enforces SSOT CSS typography tokens (--fs-2xs..--fs-2xl, --fs-code, --ui-font-scale, --code-font-scale) and @media print reset', () => {
    const stylesDir = resolve(process.cwd(), 'src/styles');
    const baseCss = readFileSync(join(stylesDir, '01-base-layout.css'), 'utf-8');
    for (const token of ['--ui-font-scale', '--code-font-scale', '--fs-2xs', '--fs-xs', '--fs-sm', '--fs-md', '--fs-lg', '--fs-xl', '--fs-2xl', '--fs-code']) {
      expect(baseCss, `Missing typography token ${token} in 01-base-layout.css`).toContain(`${token}:`);
    }

    const printCss = readFileSync(join(stylesDir, '02-catalog-inspector.css'), 'utf-8');
    expect(printCss).toMatch(/@media\s+print[\s\S]*--ui-font-scale:\s*0\.92/);
    expect(printCss).toMatch(/@media\s+print[\s\S]*--code-font-scale:\s*0\.92/);

    // Verify all 8 CSS partials use the semantic scale tokens and no rogue tiny (< 10px) px literals remain
    const cssFiles = readdirSync(stylesDir).filter((f) => f.endsWith('.css') && f !== 'style.css');
    const rogueTiny: string[] = [];
    for (const f of cssFiles) {
      const lines = readFileSync(join(stylesDir, f), 'utf-8').split(/\r?\n/);
      let sel = '';
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes('{')) sel = lines[i].split('{')[0].trim();
        const m = lines[i].match(/font-size\s*:\s*([0-9.]+)px/);
        if (m && parseFloat(m[1]) < 10 && !sel.includes('.dev-caret')) {
          rogueTiny.push(`${f}:${i + 1} (${m[1]}px)`);
        }
      }
    }
    expect(rogueTiny).toEqual([]);
  });

  it('switches catalog grouping cleanly between Topic and Bus (regression for #34) and places Lab Sheet & Auto-Save inside Project Menu', () => {
    expect(isCatalogGroupMode('topic')).toBe(true);
    expect(isCatalogGroupMode('bus')).toBe(true);
    expect(isCatalogGroupMode('interface')).toBe(false);

    // Verify index.html structure: #btnPrintStop and #btnAutoSaveToggle live inside #projectMenuPopover,
    // #bottomBar is removed, ? help lives in .zoom-hud, and 5V/SRAM/OLED live in top-right #stageResourceHud
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<header'), html.indexOf('</main>') + 7);
    const projectMenu = document.querySelector('#projectMenuPopover');
    const zoomHudWrap = document.querySelector('.zoom-hud-wrap');
    const resourceHud = document.querySelector('#stageResourceHud');
    expect(projectMenu?.querySelector('#btnPrintStop')).not.toBeNull();
    expect(projectMenu?.querySelector('#btnAutoSaveToggle')).not.toBeNull();
    expect(document.querySelector('#bottomBar')).toBeNull();
    expect(zoomHudWrap?.querySelector('.zoom-hud #btnShortcutsHelp')).not.toBeNull();
    expect(zoomHudWrap?.querySelector('#shortcutsPopover')).not.toBeNull();
    expect(resourceHud?.querySelector('#currentText')).not.toBeNull();
    expect(resourceHud?.querySelector('#sramText')).not.toBeNull();
    expect(resourceHud?.querySelector('#btnOledMode')).not.toBeNull();

    // Auto-Save menu item syncs aria-checked, .is-on, and ON/OFF badge
    state.autoSaveEnabled = false;
    syncAutoSaveUI();
    const asBtn = document.querySelector<HTMLElement>('#btnAutoSaveToggle')!;
    const asLbl = document.querySelector<HTMLElement>('#autoSaveLabel')!;
    expect(asBtn.getAttribute('aria-checked')).toBe('false');
    expect(asBtn.classList.contains('is-on')).toBe(false);
    expect(asLbl.textContent).toBe('OFF');

    state.autoSaveEnabled = true;
    syncAutoSaveUI();
    expect(asBtn.getAttribute('aria-checked')).toBe('true');
    expect(asBtn.classList.contains('is-on')).toBe(true);
    expect(asLbl.textContent).toBe('ON');
    state.autoSaveEnabled = false;

    // Catalog "By Bus" button switches state.groupMode to 'bus' and renders bus categories
    const topicBtn = document.querySelector<HTMLButtonElement>('.grp-mode-btn[data-group-mode="topic"]')!;
    const busBtn = document.querySelector<HTMLButtonElement>('.grp-mode-btn[data-group-mode="bus"]')!;
    expect(topicBtn).not.toBeNull();
    expect(busBtn).not.toBeNull();

    state.groupMode = 'topic';
    renderCategoryTabs();
    const topicCats = Array.from(document.querySelectorAll<HTMLElement>('#categoryTabs .cat-btn')).map((b) => b.dataset.cat);
    expect(topicBtn.classList.contains('active')).toBe(true);
    expect(busBtn.classList.contains('active')).toBe(false);

    // Simulate click guard logic using canonical isCatalogGroupMode
    expect(isCatalogGroupMode(busBtn.dataset.groupMode)).toBe(true);
    if (isCatalogGroupMode(busBtn.dataset.groupMode)) state.groupMode = busBtn.dataset.groupMode;
    renderCategoryTabs();
    renderCatalogList();

    const busCats = Array.from(document.querySelectorAll<HTMLElement>('#categoryTabs .cat-btn')).map((b) => b.dataset.cat);
    expect(state.groupMode).toBe('bus');
    expect(busBtn.classList.contains('active')).toBe(true);
    expect(busBtn.getAttribute('aria-selected')).toBe('true');
    expect(topicBtn.classList.contains('active')).toBe(false);
    expect(busCats).not.toEqual(topicCats);
    expect(busCats.some((c) => /I2C/i.test(c || ''))).toBe(true);
    expect(document.querySelectorAll('#catalogList .cat-item').length).toBeGreaterThan(0);

    // I²C bus dash-dot wire styling SSOT & Pin Legend swatch (#36)
    expect(getWireDashPattern('I2C_SDA', null)).toBe(WIRE_DASH_PATTERNS.i2c);
    expect(getWireDashPattern('I2C_SCL', null)).toBe(WIRE_DASH_PATTERNS.i2c);
    expect(getWireDashPattern('SIGNAL', null, 'NET_I2C_SDA')).toBe(WIRE_DASH_PATTERNS.i2c);
    expect(getWireDashPattern('I2C_VCC', null, 'NET_5V')).toBeNull();
    expect(getWireDashPattern('I2C_GND', null, 'NET_GND')).toBeNull();
    expect(getWireDashPattern('UART_RX', 'sw')).toBe(WIRE_DASH_PATTERNS.swUart);
    expect(getWireDashPattern('UART_RX', 'hw')).toBeNull();

    const legHwUart = document.querySelector('#legHwUart');
    const legSwUart = document.querySelector('#legSwUart');
    const legI2c = document.querySelector('#legI2c');
    expect(legHwUart?.querySelectorAll('svg.leg-wire-svg line').length).toBe(2);
    expect(legSwUart?.querySelectorAll(`svg.leg-wire-svg line[stroke-dasharray="${WIRE_DASH_PATTERNS.swUart}"]`).length).toBe(2);
    expect(legI2c?.querySelectorAll(`svg.leg-wire-svg line[stroke-dasharray="${WIRE_DASH_PATTERNS.i2c}"]`).length).toBe(2);

    // Catalog SVG thumbnail stage scales dynamically with --sidebar-w (#42)
    const catCss = readFileSync(resolve(process.cwd(), 'src/styles/02-catalog-inspector.css'), 'utf-8');
    expect(catCss).toMatch(/\.cat-thumb-stage\s*\{[\s\S]*?height:\s*clamp\([^;]*var\(--sidebar-w\)/);
  });

  it('highlights passive board USB-Serial anchors from C++/MicroPython host-console lines without overriding module hwIds (#37)', async () => {
    // 1. Declarative boardAnchors present on both K-Comp V2 (1 primary USB-B) and ESP32-S3 (primary UART + secondary USB)
    const k2Usb = KCOMP_V2_BOARD.boardAnchors?.find((a) => a.id === BOARD_USB_SERIAL_ANCHOR_ID);
    const espUsb = ESP32_S3_DEVKIT_BOARD.boardAnchors?.find((a) => a.id === BOARD_USB_SERIAL_ANCHOR_ID);
    expect(k2Usb?.rects).toHaveLength(1);
    expect(espUsb?.rects).toHaveLength(2);
    expect(espUsb?.rects.filter((r) => !r.secondary)).toHaveLength(1);
    expect(espUsb?.rects.filter((r) => r.secondary)).toHaveLength(1);

    // 2. K-Comp V2 C++: host Serial.begin / Serial.println get board_usb_serial; combined RF433 Serial.println keeps module hwId!
    resetArchEnv('kcomp-v2');
    await addComponent('rf433-tx', { skipUndo: true });
    await addComponent('rf433-rx', { skipUndo: true });
    const rfInst = state.active.find((a) => a.compId === 'rf433-tx')!;
    const cppRender = buildSketchRenderData([]);
    const serialBegin = cppRender.model.lines.find((l) => l.text.includes('Serial.begin(115200)'));
    const rfErrSerial = cppRender.model.lines.find((l) => l.text.includes('433MHz RF driver init failed'));
    expect(serialBegin?.hwId).toBe(BOARD_USB_SERIAL_ANCHOR_ID);
    expect(rfErrSerial?.hwId).toBe(rfInst.instanceId);

    // 3. ESP32-S3 MicroPython: host print(...) gets board_usb_serial
    resetArchEnv('esp32-s3-devkit');
    state.codeProfile = 'micropython-esp32';
    const pyRender = buildSketchRenderData([]);
    const pyInitPrint = pyRender.model.lines.find((l) => l.text.includes('print("All ESP32-S3'));
    expect(pyInitPrint?.hwId).toBe(BOARD_USB_SERIAL_ANCHOR_ID);

    // 4. DOM mount + setHwHover highlights primary & secondary anchor rects on ESP32-S3 and clears cleanly
    document.body.innerHTML = '<svg id="masterSvg"><g id="boardMount"></g></svg>';
    const espSvg = readFileSync(resolve(process.cwd(), 'src/boards/esp32-s3-devkit/board.svg'), 'utf-8');
    mountBoardSvg(espSvg);
    const anchors = document.querySelectorAll(`[data-board-anchor="${BOARD_USB_SERIAL_ANCHOR_ID}"]`);
    expect(anchors.length).toBe(2);

    setHwHover(BOARD_USB_SERIAL_ANCHOR_ID);
    expect(document.querySelectorAll(`[data-board-anchor="${BOARD_USB_SERIAL_ANCHOR_ID}"].hw-hl`).length).toBe(2);
    expect(document.querySelector('#masterSvg')?.classList.contains('hw-hovering')).toBe(true);

    setHwHover(null);
    expect(document.querySelectorAll('.hw-hl').length).toBe(0);
    expect(document.querySelector('#masterSvg')?.classList.contains('hw-hovering')).toBe(false);

    // 5. Light-mode onboard pill dot specificity regression (#38): active dots must keep var(--ob-accent)
    const themeCss = readFileSync(resolve(process.cwd(), 'src/styles/04-workbench-themes.css'), 'utf-8');
    expect(themeCss).toMatch(/html\[data-theme="light"\]\s+\.ob-pill\.active\s+\.ob-dot\s*\{[\s\S]*?var\(--ob-accent/);
    expect(themeCss).not.toMatch(/html\[data-theme="light"\]\s+\.ob-pill\s+\.ob-dot\s*\{/);
  });

  it('exposes board onboard peripherals in catalog Onboard tab & search, renders tiny i buttons on onboard pills, and opens Onboard Info Modal (#39)', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    const mountDom = () => {
      document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    };

    // 1. K-Comp V2: Onboard tab lists all 9 onboard peripherals (8 + wireless) and onboard pills include tiny i buttons
    resetArchEnv('kcomp-v2');
    mountDom();
    const k2Svg = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
    mountBoardSvg(k2Svg);
    state.category = 'Onboard';
    state.search = '';
    renderCategoryTabs();
    renderCatalogList();
    renderOnboardBar([]);

    const catTabs = Array.from(document.querySelectorAll<HTMLElement>('#categoryTabs .cat-btn')).map((b) => b.dataset.cat);
    expect(catTabs).toContain('Onboard');
    const k2ObCards = document.querySelectorAll('#catalogList .cat-item-onboard');
    expect(k2ObCards.length).toBe(9);
    const k2PillInfoBtns = document.querySelectorAll('#onboardStrip .ob-pill .ob-pill-info[data-ob-info]');
    expect(k2PillInfoBtns.length).toBe(9);

    // Clicking / opening info modal for onboard_oled renders driver-pack header, cropped live board SVG (zero duplicate IDs), and Enable/Disable CTA
    openComponentInfo('onboard_oled');
    expect(document.querySelector('#compInfoModal')?.classList.contains('hidden')).toBe(false);
    expect(document.querySelector('#infoModalBody')?.textContent).toContain('kcomp_oled.h');
    expect((document.querySelector('#btnInfoAddComp') as HTMLElement | null)?.dataset.compId).toBe('onboard_oled');
    const k2Crop = document.querySelector('#infoModalBody .info-onboard-svg-stage svg.info-onboard-crop-svg');
    expect(k2Crop).not.toBeNull();
    expect(k2Crop?.querySelectorAll('[id]').length).toBe(0);
    const k2Vb = (k2Crop?.getAttribute('viewBox') || '').split(/\s+/).map(Number);
    expect(k2Vb).toHaveLength(4);
    expect(k2Vb[0]).toBeLessThan(321);
    expect(k2Vb[0] + k2Vb[2]).toBeGreaterThan(321 + 76);
    expect(k2Crop?.querySelectorAll('.ob-hl.active').length).toBe(1);

    // 2. ESP32-S3: searching "Wi-Fi" in All tab surfaces onboard_wifi and opens its info modal with cropped board SVG
    resetArchEnv('esp32-s3-devkit');
    mountDom();
    const espSvg = readFileSync(resolve(process.cwd(), 'src/boards/esp32-s3-devkit/board.svg'), 'utf-8');
    mountBoardSvg(espSvg);
    state.category = 'All';
    state.search = 'wi-fi';
    renderCategoryTabs();
    renderCatalogList();
    renderOnboardBar([]);

    expect(document.querySelector('#catalogList .cat-item-onboard[data-ob-card="onboard_wifi"]')).not.toBeNull();
    expect(document.querySelectorAll('#onboardStrip .ob-pill .ob-pill-info[data-ob-info]').length).toBe(2);
    openComponentInfo('onboard_wifi');
    expect(document.querySelector('#infoModalBody')?.textContent).toContain('ADC2');
    const espCrop = document.querySelector('#infoModalBody .info-onboard-svg-stage svg.info-onboard-crop-svg');
    expect(espCrop).not.toBeNull();
    expect(espCrop?.querySelectorAll('[id]').length).toBe(0);
    const wifiGlow = espCrop?.querySelector<SVGElement>('.wifi-on');
    expect(wifiGlow?.style.opacity).toBe('1');
  });

  it('ships 7 external base modules usable on ESP32-S3 in all presets while hiding duplicates on K-Comp V2 in Beginner mode (#40)', async () => {
    const BASE_IDS = [
      'oled-ssd1306', 'led-single', 'push-button', 'potentiometer',
      'buzzer-passive', 'joystick-2axis', 'hc-sr04'
    ];
    for (const id of BASE_IDS) {
      const def = CATALOG.components.find((c) => c.id === id);
      expect(def, `Missing base module ${id}`).toBeDefined();
      expect(def?.onboardEquivalent).toBeTruthy();
    }

    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    const mountDom = () => {
      document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    };

    // 1. ESP32-S3 Beginner: ALL 7 base modules visible with ZERO "Also onboard" badges & placeable on breadboard!
    resetArchEnv('esp32-s3-devkit');
    mountDom();
    settingsStore.applyPreset('beginner', false);
    state.category = 'All';
    state.search = '';
    renderCatalogList();
    for (const id of BASE_IDS) {
      const card = document.querySelector(`#catalogList .cat-item[data-add="${id}"]`);
      expect(card, `Base module ${id} should be visible on ESP32-S3 in Beginner mode`).not.toBeNull();
      expect(card?.querySelector('.badge-also-onboard')).toBeNull();
    }

    // Place OLED + Potentiometer + HC-SR04 on ESP32-S3 and verify 3.3V allocation + C++ & MicroPython codegen
    await addComponent('oled-ssd1306', { skipUndo: true });
    await addComponent('potentiometer', { skipUndo: true });
    await addComponent('hc-sr04', { skipUndo: true });
    const potInst = state.active.find((a) => a.compId === 'potentiometer')!;
    expect(ESP32_S3_DEVKIT_BOARD.pins[potInst.pinMap.VCC || '']?.caps).toContain('3V3');
    const cppOut = buildSketchRenderData([]).model.plainText;
    expect(cppOut).toContain('OLED_SSD1306_ADDR');
    expect(cppOut).toContain('POTENTIOMETER_SIG_PIN');
    expect(cppOut).toContain('HC_SR04_TRIG_PIN');
    expect(cppOut).not.toMatch(/Serial\.println\("[^"]*"\s*\(/);
    state.codeProfile = 'micropython-esp32';
    const pyOut = buildSketchRenderData([]).model.plainText;
    expect(pyOut).toContain('OLED_SSD1306_ADDR');
    expect(pyOut).toContain('HC_SR04_TRIG_PIN');

    // 2. K-Comp V2: Beginner hides external onboard duplicates; Pro shows them with .badge-also-onboard!
    resetArchEnv('kcomp-v2');
    mountDom();
    state.category = 'All';
    state.search = '';
    settingsStore.applyPreset('beginner', false);
    renderCatalogList();
    for (const id of BASE_IDS) {
      expect(document.querySelector(`#catalogList .cat-item[data-add="${id}"]`)).toBeNull();
    }

    settingsStore.applyPreset('professional', false);
    renderCatalogList();
    for (const id of BASE_IDS) {
      const card = document.querySelector(`#catalogList .cat-item[data-add="${id}"]`);
      expect(card, `Base module ${id} should be visible on K-Comp V2 in Professional mode`).not.toBeNull();
      expect(card?.querySelector('.badge-also-onboard')).not.toBeNull();
    }
  });

  it('unifies component & onboard info modal layout with structured k-comp-next sections, collapsed pitfalls/API/example, and zero lab tasks (#41, #45)', async () => {
    // 1. Validate structured v3 pack-l10n & DriverSpec.example across ALL 43 physics & 39 driver guides in DE/EN/SQ (zero HTML regex scraping)
    for (const loc of ['de', 'en', 'sq'] as const) {
      const packL10n = await loadDriverPackL10n(KCOMP_AVR_V2_PACK.packId, loc);
      expect(packL10n).not.toBeNull();
      for (const [id, phys] of Object.entries(packL10n!.physics || {})) {
        expect(phys.guideHtml, `${loc} physics ${id} must omit legacy guideHtml`).toBeUndefined();
        expect((phys.summary || '').length, `${loc} physics ${id} summary`).toBeGreaterThan(20);
        expect(phys.electricalSections?.length || 0, `${loc} physics ${id} electricalSections`).toBeGreaterThanOrEqual(1);
        for (const sec of phys.electricalSections || []) {
          expect(sec.bodyHtml, `${loc} physics ${id} must omit PDF SVG`).not.toContain('kcomp-signal-flow');
          expect(sec.bodyHtml.toLowerCase(), `${loc} physics ${id} must omit embedded SVG`).not.toContain('<svg');
        }
        expect(phys.ideas?.length || 0, `${loc} physics ${id} ideas`).toBeGreaterThanOrEqual(2);
      }
      for (const drvCore of KCOMP_AVR_V2_PACK.drivers) {
        const drv = packL10n!.drivers[drvCore.driverId];
        expect(drv, `${loc} missing driver ${drvCore.driverId}`).toBeDefined();
        expect(drv.guideHtml, `${loc} driver ${drvCore.driverId} must omit legacy guideHtml`).toBeUndefined();
        expect(drv.labTasksHtml, `${loc} driver ${drvCore.driverId} must omit legacy labTasksHtml`).toBeUndefined();
        for (const sec of drv.sections || []) {
          expect(sec.title, `${loc} driver ${drvCore.driverId} must omit duplicate Function Reference`).not.toMatch(/funktionsreferenz|function reference|referenca e funksioneve/i);
          expect(sec.title, `${loc} driver ${drvCore.driverId} must omit Sample Program`).not.toMatch(/beispielprogramm|sample program|program shembull/i);
        }
        expect((drvCore.example?.code || '').length, `driver ${drvCore.driverId} DriverSpec.example.code`).toBeGreaterThan(20);
      }
    }

    // 2. Pitfall deduplication merges overlapping BMI160 HW + driver pitfalls cleanly
    const deL10n = (await loadDriverPackL10n(KCOMP_AVR_V2_PACK.packId, 'de'))!;
    const mergedBmiPitfalls = mergeInfoPitfalls(deL10n.physics?.bmi160?.hardwarePitfalls, deL10n.drivers.bmi160.pitfalls);
    expect(mergedBmiPitfalls.length).toBe(4);

    // 3. Render live BMI160 Info Modal on K-Comp V2 (DE) and verify exact section order & collapse states
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    const mountDom = () => {
      document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    };
    resetArchEnv('kcomp-v2');
    mountDom();
    await loadLocale('de');
    setLocale('de');
    openComponentInfo('bmi160');

    const body = document.querySelector<HTMLElement>('#infoModalBody')!;
    const heroText = body.querySelector('.info-hero-text')!;
    expect(heroText.textContent).toContain('Inertialmesseinheit');
    expect(heroText.querySelectorAll('.info-idea-chip').length).toBe(3);

    // Direct open Electrical Explanation & combined Hardware Facts + Signal Flow (zero duplicate PDF SVG)
    const elecBox = body.querySelector('.info-elec-box')!;
    expect(elecBox.textContent).toContain('Beschleunigungssensor');
    expect(elecBox.textContent).toContain('Gyroskop');
    const factsCard = body.querySelector('.info-facts-card')!;
    expect(factsCard.textContent).toContain('0x69');
    expect(factsCard.querySelectorAll('.info-flow-node').length).toBe(5);
    expect(body.querySelector('.kcomp-signal-flow')).toBeNull();

    // Board-aware Pin Mapping header
    expect(body.textContent).toContain('Pin-Mapping & alle möglichen K-Comp V2 Pins');

    // Pitfalls collapsed by default
    const pitfallsDetails = body.querySelector<HTMLDetailsElement>('.info-pitfalls-details')!;
    expect(pitfallsDetails).not.toBeNull();
    expect(pitfallsDetails.open).toBe(false);
    expect(pitfallsDetails.querySelectorAll('.info-pitfall-item').length).toBe(4);

    // Unified Library & API: collapsed interactive API card + Data Structure table + collapsed Example Program + ZERO duplicate Function Reference & ZERO lab tasks
    const apiBody = body.querySelector('.info-api-body')!;
    expect(apiBody.classList.contains('hidden')).toBe(true);
    const libSection = body.querySelector('.info-library-section')!;
    expect(libSection.textContent).toContain('Die Datenstruktur');
    expect(libSection.textContent).toContain('angleX');
    expect(libSection.textContent).not.toContain('Funktionsreferenz');
    const exampleDetails = body.querySelector<HTMLDetailsElement>('.info-example-details')!;
    expect(exampleDetails).not.toBeNull();
    expect(exampleDetails.open).toBe(false);
    expect(exampleDetails.querySelector('#btnInfoCopyExample')).not.toBeNull();
    expect(body.querySelector('.info-lab-tasks')).toBeNull();

    // 4. Same BMI160 on ESP32-S3: board-dependent pin heading, 3.3V power chip, zero K-Comp Prototyping/H1-H3 artifacts, valid API phase labels
    resetArchEnv('esp32-s3-devkit');
    mountDom();
    openComponentInfo('bmi160');
    const espBody = document.querySelector<HTMLElement>('#infoModalBody')!;
    expect(espBody.textContent).toContain('ESP32-S3 DevKit Pins');
    expect(espBody.textContent).not.toContain('Prototyping-Steckfeld');
    expect(espBody.textContent).not.toContain('H1–H3');
    expect(espBody.textContent).not.toContain('api.phase.loop');
    expect(espBody.querySelector('.info-pin-chip.is-power')?.textContent).toBe('3.3V');

    // 5. Full 61/61 parity sweep: EVERY external component (50) + EVERY onboard component (9 K-Comp V2 + 2 ESP32-S3)
    await Promise.all([loadModuleGuides('de'), loadModuleGuides('sq')]);
    resetArchEnv('kcomp-v2');
    mountDom();
    for (const def of CATALOG.components) {
      openComponentInfo(def.id);
      const b = document.querySelector<HTMLElement>('#infoModalBody')!;
      expect(b.querySelectorAll('.info-idea-chip').length, `${def.id} ideas`).toBeGreaterThanOrEqual(2);
      expect(b.querySelector('.info-elec-box'), `${def.id} electrical`).not.toBeNull();
      expect(b.querySelector('.info-facts-card'), `${def.id} hardware facts`).not.toBeNull();
      expect(b.querySelectorAll('.info-flow-node').length, `${def.id} signal flow`).toBeGreaterThanOrEqual(3);
      expect(b.querySelector('.kcomp-signal-flow'), `${def.id} no duplicate PDF SVG`).toBeNull();
      expect(b.querySelector('.info-lab-tasks'), `${def.id} no lab tasks`).toBeNull();
      expect(b.textContent, `${def.id} no raw phase key`).not.toContain('api.phase.loop');
      const pf = b.querySelector<HTMLDetailsElement>('.info-pitfalls-details');
      if (pf) expect(pf.open, `${def.id} pitfalls collapsed`).toBe(false);
      const ex = b.querySelector<HTMLDetailsElement>('.info-example-details');
      if (ex) expect(ex.open, `${def.id} example collapsed`).toBe(false);
      const api = b.querySelector('.info-api-body');
      if (api) expect(api.classList.contains('hidden'), `${def.id} API collapsed`).toBe(true);
    }

    const k2ObIds = KCOMP_V2_BOARD.onboardPeripherals.map((o) => o.id);
    for (const obId of k2ObIds) {
      openComponentInfo(obId);
      const b = document.querySelector<HTMLElement>('#infoModalBody')!;
      expect(b.querySelectorAll('.info-idea-chip').length, `${obId} ideas`).toBeGreaterThanOrEqual(2);
      expect(b.querySelector('.info-elec-box'), `${obId} electrical`).not.toBeNull();
      expect(b.querySelector('.info-facts-card'), `${obId} hardware facts`).not.toBeNull();
      expect(b.querySelectorAll('.info-flow-node').length, `${obId} signal flow`).toBeGreaterThanOrEqual(3);
      expect(b.querySelector('.info-lab-tasks'), `${obId} no lab tasks`).toBeNull();
      const pf = b.querySelector<HTMLDetailsElement>('.info-pitfalls-details');
      if (pf) expect(pf.open, `${obId} pitfalls collapsed`).toBe(false);
      const ex = b.querySelector<HTMLDetailsElement>('.info-example-details');
      if (ex) expect(ex.open, `${obId} example collapsed`).toBe(false);
    }

    resetArchEnv('esp32-s3-devkit');
    mountDom();
    for (const ob of ESP32_S3_DEVKIT_BOARD.onboardPeripherals) {
      openComponentInfo(ob.id);
      const b = document.querySelector<HTMLElement>('#infoModalBody')!;
      expect(b.querySelectorAll('.info-idea-chip').length, `${ob.id} ideas`).toBeGreaterThanOrEqual(2);
      expect(b.querySelector('.info-elec-box'), `${ob.id} electrical`).not.toBeNull();
      expect(b.querySelector('.info-facts-card'), `${ob.id} hardware facts`).not.toBeNull();
      expect(b.querySelectorAll('.info-flow-node').length, `${ob.id} signal flow`).toBeGreaterThanOrEqual(3);
      expect(b.querySelector<HTMLDetailsElement>('.info-pitfalls-details')?.open, `${ob.id} pitfalls collapsed`).toBe(false);
      expect(b.querySelector('.info-lab-tasks'), `${ob.id} no lab tasks`).toBeNull();
    }

    // 6. Layer-1 SSOT priority (#46): catalog/modules/<id>/guide.<lang>.md overrides pack-l10n.physics for external modules
    resetArchEnv('kcomp-v2');
    mountDom();
    await setLocale('en');
    try {
      setRuntimeModuleGuideOverride(
        'bmp280',
        'en',
        [
          '---',
          'docQuality: reviewed',
          'friendlyName: Custom Barometer Override',
          'subtitle: Override Subtitle',
          'summary: Live override summary from guide.en.md SSOT.',
          'ideas:',
          '  - Idea A',
          '  - Idea B',
          'flowDir: in',
          'flow:',
          '  - Air',
          '  - Sensor',
          '  - MCU',
          'hardwarePitfalls:',
          '  - warning: Custom hardware pitfall.',
          '---',
          '',
          'Custom operating principle from guide.en.md.'
        ].join('\n')
      );
      openComponentInfo('bmp280');
      const ovBody = document.querySelector<HTMLElement>('#infoModalBody')!;
      expect(ovBody.textContent).toContain('Live override summary from guide.en.md SSOT.');
      expect(ovBody.textContent).toContain('Custom operating principle from guide.en.md.');
    } finally {
      clearRuntimeModuleGuideOverrides();
    }

    await setLocale('en');
  }, 15000);

  it('renders right-sidebar Modules tab with SVG icons, inline pin/address badges & always-visible compact Onboard section (#43)', async () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    resetArchEnv('kcomp-v2');
    document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    const k2Svg43 = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
    mountBoardSvg(k2Svg43);
    state.onboard.onboard_oled = true;
    state.onboard.onboard_led = true;
    await addComponent('bmi160', { skipUndo: true });
    await addComponent('sg90-180', { skipUndo: true });
    state.wiringSubTab = 'modules';
    renderActiveComponentsInspector([]);

    const modList = document.querySelector<HTMLElement>('#activeComponentsList')!;
    const extCards = modList.querySelectorAll('.active-external-section .comp-card');
    expect(extCards.length).toBe(2);
    // Every external card has a left SVG icon; BMI160 always shows its I2C address + connector under [i] [x]; SG90 shows its assigned PWM pin
    expect(modList.querySelectorAll('.comp-card .comp-card-icon img.comp-card-svg-icon').length).toBe(2);
    const bmiCard = Array.from(extCards).find((c) => c.textContent?.includes('GY-BMI160'))!;
    expect(bmiCard.querySelector('.comp-card-conn-badges .badge-i2c')?.textContent).toBe('0x69');
    expect(bmiCard.querySelector('.comp-card-conn-badges .badge-conn')?.textContent).toMatch(/^H[1-3]$/);
    const servoCard = Array.from(extCards).find((c) => c.textContent?.includes('SG90'))!;
    expect(servoCard.querySelector('.comp-card-conn-badges .comp-pin-pill')?.textContent).toMatch(/PWM → ~?D\d+/);

    // Separate compact Onboard section stays visible alongside external cards with live cropped board SVG icons & zero duplicate IDs
    const obRows = modList.querySelectorAll('.active-onboard-section .ob-active-row');
    expect(obRows.length).toBeGreaterThanOrEqual(2);
    obRows.forEach((row) => expect(row.textContent).not.toMatch(/\(via\s*\)/i));
    const ledRow = Array.from(obRows).find((r) => r.getAttribute('data-ob-flash') === 'onboard_led')!;
    expect(ledRow.querySelector('.ob-active-pin')?.textContent).toBe('S1-2 · ~D5');
    const obCropSvgs = modList.querySelectorAll('.ob-active-icon svg.ob-active-crop-svg');
    expect(obCropSvgs.length).toBe(obRows.length);
    obCropSvgs.forEach((svg) => expect(svg.querySelectorAll('[id]').length).toBe(0));

    // Tab badge counts external + onboard modules together
    expect(Number(modList.querySelector('.wsub-btn[data-wsub="modules"] .wsub-pill')?.textContent)).toBe(2 + obRows.length);
  });
});


describe('ATmega328P Hardware Timer Conflict Guard (v0.4.4)', () => {
  beforeEach(() => resetArchEnv('kcomp-v2'));

  it('flags critical Timer1 ISR collision between Servo and 433 MHz RH_ASK on K-Comp V2, but stays silent on ESP32-S3', async () => {
    await addComponent('sg90-180', { skipUndo: true });
    await addComponent('rf433-tx', { skipUndo: true });

    const k2Warns = computeCriticalWarnings();
    expect(k2Warns.some((w) => w.critical && /Timer1/i.test(w.text))).toBe(true);

    // Same combination on ESP32-S3 has independent LEDC / hardware timers -> zero AVR Timer1 warning!
    resetArchEnv('esp32-s3-devkit');
    await addComponent('sg90-180', { skipUndo: true });
    await addComponent('rf433-tx', { skipUndo: true });
    const espWarns = computeCriticalWarnings();
    expect(espWarns.some((w) => /Timer1|Timer2/i.test(w.text))).toBe(false);
  });

  it('auto-avoids busy Timer1/Timer2 PWM pins on placement and offers 1-click Quick-Fix when manually wired to a conflicting pin', async () => {
    // 1. Place SG90 Servo (claims Timer1) and enable Buzzer (claims Timer2)
    await addComponent('sg90-180', { pinOverrides: { PWM: 'D6' }, skipUndo: true });
    state.onboard.onboard_buzzer = true;

    // 2. Adding vib-motor automatically dodges Timer1 (D9/D10) AND Timer2 (D3/D11) -> picks D5!
    await addComponent('vib-motor', { skipUndo: true });
    const vib = state.active.find((a) => a.compId === 'vib-motor')!;
    expect(vib.pinMap.IN).toBe('D5');
    expect(computeCriticalWarnings().filter((w) => w.critical)).toHaveLength(0);

    // 3. Manually rewire vib-motor onto D10 (Timer1 PWM) -> triggers critical Timer1 PWM warning with Quick-Fix to D5!
    reassignComponentPin(vib.instanceId, 'IN', 'D10');
    const t1Warn = computeCriticalWarnings().find((w) => w.critical && /Timer1/i.test(w.text) && /D10/.test(w.text));
    expect(t1Warn).toBeDefined();
    expect(t1Warn?.quickActions?.[0]?.pinReassign?.newPinId).toBe('D5');

    // 4. Manually rewire vib-motor onto D3 (Timer2 PWM while Buzzer is ON) -> triggers critical Timer2 warning with Quick-Fix to D5!
    reassignComponentPin(vib.instanceId, 'IN', 'D3');
    const t2Warn = computeCriticalWarnings().find((w) => w.critical && /Timer2/i.test(w.text) && /D3/.test(w.text));
    expect(t2Warn).toBeDefined();
    expect(t2Warn?.quickActions?.[0]?.pinReassign?.newPinId).toBe('D5');

    // Applying the 1-click Quick-Fix resolves the conflict cleanly
    const qa = t2Warn!.quickActions![0].pinReassign!;
    reassignComponentPin(qa.instanceId, qa.compPinId, qa.newPinId);
    expect(computeCriticalWarnings().some((w) => w.critical && /Timer2/i.test(w.text))).toBe(false);
  });

  it('emits a non-critical Timer2 advisory when IR-TX is combined with Onboard Buzzer on K-Comp V2', async () => {
    state.onboard.onboard_buzzer = true;
    await addComponent('ir-tx', { skipUndo: true });

    const warns = computeCriticalWarnings();
    const adv = warns.find((w) => !w.critical && w.advisory && /Timer2/i.test(w.text));
    expect(adv).toBeDefined();
    expect(adv!.text).toContain('kcomp_ir_transmitter.h');
  });
});
