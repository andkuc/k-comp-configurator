// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// MicroPython (ESP32-S3) CodeEmitter, Syntax Highlighter, UI Sync & Persistence Regression Suite
import { beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, setActiveBoard } from '../boards';
import { CATALOG } from '../catalog';
import { initI18n } from '../i18n';
import { state, getActiveOnboardDefs } from '../core/state';
import {
  getCodeProfileMeta,
  getSketchDownloadFilename,
  getSupportedProfiles,
  isCompiledCodeProfile,
  normalizeCodeProfile
} from '../core/code-profiles';
import { addComponent, computeDipStates } from '../core/hardware';
import {
  buildSketchModel,
  getCodeEmitter,
  highlightPythonCode
} from '../core/codegen';
import { renderSketchCode } from '../ui/code-preview';
import { applyProjectDocument, serializeProjectDocument } from '../core/persistence';
import { appBus, projectStore } from '../store';

function resetMicroPythonTestEnv(boardId = 'esp32-s3-devkit') {
  initI18n();
  projectStore.reset();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = boardId === 'esp32-s3-devkit' ? 'micropython-esp32' : board.defaultCodeProfile;
  state.carrierEnabled = Boolean(board.carrier?.defaultEnabled);
  state.catalog = CATALOG;
  state.projectName = '';
  state.active = [];
  state.codeBlocks = [];
  state.codeHints = true;
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
}

describe('MicroPython Profile Registry & Board Scoping', () => {
  beforeEach(() => resetMicroPythonTestEnv('esp32-s3-devkit'));

  it('exposes micropython-esp32 on ESP32-S3, rejects it on ATmega328P, and resolves .py filenames', () => {
    const espProfiles = getSupportedProfiles(ESP32_S3_DEVKIT_BOARD).map((p) => p.id);
    expect(espProfiles).toContain('micropython-esp32');
    expect(espProfiles).toContain('generic-scaffold');

    const meta = getCodeProfileMeta('micropython-esp32', ESP32_S3_DEVKIT_BOARD);
    expect(meta.fileExt).toBe('.py');
    expect(meta.language).toBe('python');
    expect(meta.deployMode).toBe('micropython-repl');
    expect(isCompiledCodeProfile('micropython-esp32', ESP32_S3_DEVKIT_BOARD)).toBe(false);
    expect(isCompiledCodeProfile('generic-scaffold', ESP32_S3_DEVKIT_BOARD)).toBe(true);

    // ATmega328P does not run MicroPython -> falls back to board-driver-cpp
    expect(normalizeCodeProfile('micropython-esp32', KCOMP_V2_BOARD)).toBe('board-driver-cpp');
    expect(getSupportedProfiles(KCOMP_V2_BOARD).map((p) => p.id)).not.toContain('micropython-esp32');

    // Download filename honors active profile extension
    expect(getSketchDownloadFilename('weather-station', 'micropython-esp32', ESP32_S3_DEVKIT_BOARD)).toBe(
      'weather_station.py'
    );
    expect(getSketchDownloadFilename('weather-station', 'generic-scaffold', ESP32_S3_DEVKIT_BOARD)).toBe(
      'weather_station.ino'
    );

    // Registry resolves the Python emitter
    const emitter = getCodeEmitter('micropython-esp32');
    expect(emitter.language).toBe('python');
    expect(emitter.fileExt).toBe('.py');
    expect(emitter.importsJumpLabel).toBe('import');
  });
});

describe('MicroPython (ESP32-S3) Hardware & Structure Block Code Generation', () => {
  beforeEach(() => resetMicroPythonTestEnv('esp32-s3-devkit'));

  it('generates idiomatic ESP32-S3 MicroPython for I2C, UART, ADC, PWM, and onboard peripherals', async () => {
    state.projectName = 'Smart Greenhouse';
    state.onboard.onboard_rgb_led = true;
    state.onboard.onboard_wifi = true;

    await addComponent('bmp280', { skipUndo: true });
    await addComponent('gy-neo6m', { skipUndo: true });
    await addComponent('soil-moisture', { skipUndo: true });
    await addComponent('sg90-180', { skipUndo: true });

    const bmp = state.active.find((a) => a.compId === 'bmp280');
    expect(bmp).toBeDefined();
    expect(state.active).toHaveLength(4);

    const model = buildSketchModel(computeDipStates());
    const code = model.plainText;

    // Imports & header
    expect(code).toContain('# Project: Smart Greenhouse');
    expect(code).toContain('Profile: micropython-esp32');
    expect(code).toContain('from machine import Pin, I2C, ADC, PWM, UART');
    expect(code).toContain('import time');
    expect(code).toContain('import neopixel');
    expect(code).toContain('import network');

    // Onboard ESP32-S3 peripherals
    expect(code).toContain('ONBOARD_RGB_PIN = 48');
    expect(code).toContain('rgb_led = neopixel.NeoPixel(Pin(ONBOARD_RGB_PIN), 1)');
    expect(code).toContain('wlan = network.WLAN(network.STA_IF)');
    expect(code).toContain('wlan.active(True)');

    // External buses & pins
    expect(code).toContain('I2C_SDA_PIN = 8');
    expect(code).toContain('I2C_SCL_PIN = 9');
    expect(code).toContain('i2c = I2C(0, scl=Pin(I2C_SCL_PIN), sda=Pin(I2C_SDA_PIN), freq=I2C_FREQ_HZ)');
    expect(code).toContain('BMP280_ADDR = 0x76');
    expect(code).toContain('found_i2c = i2c.scan()');
    expect(code).toContain('if BMP280_ADDR not in found_i2c:');
    expect(code).toContain('UART(1, baudrate=9600');
    expect(code).toContain('ADC(Pin(');
    expect(code).toContain('atten=ADC.ATTN_11DB');
    expect(code).toContain('PWM(Pin(');
    expect(code).toContain('freq=50');

    // Entrypoint & clean Python structure
    expect(code).toContain('def setup():');
    expect(code).toContain('def loop():');
    expect(code).toContain('if __name__ == "__main__":');

    // Zero C++ leakage and zero forbidden vendor/bus terms
    expect(code).not.toContain('#include');
    expect(code).not.toContain('void setup()');
    expect(code).not.toContain('void loop()');
    expect(code).not.toMatch(/\bArduino\b/i);
    expect(code).not.toMatch(/\bSPI\b/);

    // Bidirectional Code <-> PCB hover links are attached
    expect(model.lines.some((l) => l.hwId === bmp!.instanceId && l.text.includes('BMP280_ADDR'))).toBe(true);
    expect(model.lines.some((l) => l.hwId === 'onboard_rgb_led' && l.text.includes('ONBOARD_RGB_PIN'))).toBe(true);
    expect(model.lines.some((l) => l.isTodo && l.text.includes('# TODO:'))).toBe(true);
  });

  it('emits valid EVA, FSM, non-blocking ticks_ms timers, and global declarations for structure patterns', () => {
    state.codeBlocks = [
      { blockId: 'blk_eva', type: 'eva', config: {} },
      { blockId: 'blk_fsm', type: 'fsm', config: { states: 'IDLE, RUN, DONE', varName: 'systemState' } },
      { blockId: 'blk_timer', type: 'timer', config: { name: 'sensor', intervalMs: 500 } },
      { blockId: 'blk_oneshot', type: 'oneshot', config: { name: 'timeout', durationMs: 2000 } },
      { blockId: 'blk_tel', type: 'telemetry', config: { intervalMs: 1000, format: 'log' } }
    ];

    const model = buildSketchModel(computeDipStates());
    const code = model.plainText;

    expect(code).toContain('STATE_IDLE = 0');
    expect(code).toContain('STATE_RUN = 1');
    expect(code).toContain('system_state = STATE_IDLE');
    expect(code).toContain('SENSOR_INTERVAL_MS = 500');
    expect(code).toContain('TIMEOUT_DURATION_MS = 2000');
    expect(code).toContain('TELEMETRY_INTERVAL_MS = 1000');
    expect(code).toContain('def read_inputs():');
    expect(code).toContain('def update_logic():');
    expect(code).toContain('def render_outputs():');
    expect(code).toContain('time.ticks_ms()');
    expect(code).toContain('time.ticks_diff(now, last_sensor_ms) >= SENSOR_INTERVAL_MS');
    expect(code).toContain('global last_sensor_ms, timeout_active');
    expect(code).toContain('global last_telemetry_ms');
    expect(model.lines.some((l) => l.blockId === 'blk_timer' && l.isTodo)).toBe(true);
  });
});

describe('Python Syntax Highlighter, DOM Sync & Project Persistence', () => {
  beforeEach(() => resetMicroPythonTestEnv('esp32-s3-devkit'));

  it('highlights MicroPython syntax tokens cleanly and escapes HTML entities', () => {
    const html = highlightPythonCode('i2c = I2C(0, freq=400_000)  # <safe> & "ok"');
    expect(html).toContain('<span class="tok-type">I2C</span>');
    expect(html).toContain('<span class="tok-num">400_000</span>');
    expect(html).toContain('<span class="tok-com"># &lt;safe&gt; &amp; &quot;ok&quot;</span>');

    const kwHtml = highlightPythonCode('def setup(): return True');
    expect(kwHtml).toContain('<span class="tok-kw">def</span>');
    expect(kwHtml).toContain('<span class="tok-fn">setup</span>');
    expect(kwHtml).toContain('<span class="tok-kw">return</span>');
    expect(kwHtml).toContain('<span class="tok-kw">True</span>');
  });

  it('syncs Code tab, download button, and jump anchors to Python in renderSketchCode()', () => {
    document.body.innerHTML = `
      <button class="itab" data-tab="tabCode"><span>Code (.ino)</span></button>
      <button id="btnDownloadIno">Download .ino</button>
      <div id="codeJumpBar">
        <button data-jump-target="includes">#include</button>
        <button data-jump-target="setup">setup()</button>
        <button data-jump-target="loop">loop()</button>
      </div>
      <pre id="codeOutput"><code></code></pre>`;

    renderSketchCode(computeDipStates());

    expect(document.querySelector('[data-tab="tabCode"] span')!.textContent).toBe('Code (.py)');
    expect(document.getElementById('btnDownloadIno')!.textContent).toBe('Download .py');
    expect(document.querySelector('[data-jump-target="includes"]')!.textContent).toBe('import');

    const codeHtml = document.querySelector('#codeOutput code')!.innerHTML;
    expect(codeHtml).toContain('data-jump="includes"');
    expect(codeHtml).toContain('data-jump="setup"');
    expect(codeHtml).toContain('data-jump="loop"');
  });

  it('round-trips codeProfile micropython-esp32 through ProjectDocument v1 persistence', async () => {
    await addComponent('bmp280', { skipUndo: true });
    state.codeProfile = 'micropython-esp32';

    const doc = serializeProjectDocument();
    expect(doc.nodes[0].codeProfile).toBe('micropython-esp32');

    // Reset to generic-scaffold and reload document
    state.codeProfile = 'generic-scaffold';
    appBus.handle('board:switch', ({ boardId }) => {
      const b = setActiveBoard(boardId);
      state.boardId = b.id;
      state.codeProfile = b.defaultCodeProfile;
    });
    await applyProjectDocument(doc, false);
    expect(state.codeProfile).toBe('micropython-esp32');
  });
});
