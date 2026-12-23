// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Catalog UI Regressions: grouping, project menu, wire legend, base modules per preset & unified info modal (#34, #36, #40, #41, #45, #46; split from architecture.test.ts in #53)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD } from '../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  clearRuntimeModuleGuideOverrides,
  loadDriverPackL10n,
  loadModuleGuides,
  setRuntimeModuleGuideOverride
} from '../catalog';
import { buildSketchRenderData } from '../core/codegen';
import { mergeInfoPitfalls } from '../core/doc-sections';
import { addComponent } from '../core/hardware';
import { isCatalogGroupMode, state } from '../core/state';
import { loadLocale, setLocale } from '../i18n';
import { settingsStore } from '../store';
import { renderCatalogList, renderCategoryTabs } from '../ui/inspector';
import { openComponentInfo } from '../ui/modals';
import { WIRE_DASH_PATTERNS, getWireDashPattern } from '../ui/workbench/wires/types';
import { cascade, declarations, selectors } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';

describe('#124 info modal sections in the scrolling body', () => {
  it('scrolls the body instead of squeezing sections with overflow: hidden (Pitfalls & Tips) to their border', () => {
    const rules = cascade();
    const merged = (selector: string): Record<string, string> =>
      Object.assign({}, ...rules.filter((r) => !r.media.length && selectors(r).includes(selector)).map(declarations));
    const body = merged('.info-modal-body');
    expect([body.display, body['flex-direction'], body['overflow-y']]).toEqual(['flex', 'column', 'auto']);
    expect(merged('.info-modal-body > *')['flex-shrink']).toBe('0');
    // Nothing gives a section its shrink factor back.
    const rivals = rules.filter((r) => selectors(r).some((s) => /\.info-(?:section|pitfalls-details|hero-grid)$/.test(s)));
    for (const r of rivals) expect(Object.keys(declarations(r)), r.selector).not.toEqual(expect.arrayContaining([expect.stringMatching(/^flex(?:-shrink)?$/)]));
  });
});

describe('Catalog, Project Menu & Component Info Modal UI (v0.4.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('switches catalog grouping cleanly between Topic and Bus (regression for #34) and keeps the Project Menu focused (Lab Sheet inside; no Auto-Save or Clear-Modules items)', () => {
    expect(isCatalogGroupMode('topic')).toBe(true);
    expect(isCatalogGroupMode('bus')).toBe(true);
    expect(isCatalogGroupMode('interface')).toBe(false);

    // Verify index.html structure: #btnPrintStop lives inside #projectMenuPopover (Auto-Save is in Settings › Project only),
    // #bottomBar is removed, ? help lives in .zoom-hud, and 5V/SRAM/OLED live in top-right #stageResourceHud
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    document.body.innerHTML = html.slice(html.indexOf('<header'), html.indexOf('</main>') + 7);
    const projectMenu = document.querySelector('#projectMenuPopover');
    const zoomHudWrap = document.querySelector('.zoom-hud-wrap');
    const resourceHud = document.querySelector('#stageResourceHud');
    expect(projectMenu?.querySelector('#btnPrintStop')).not.toBeNull();
    expect(projectMenu?.querySelector('#btnAutoSaveToggle')).toBeNull();
    expect(projectMenu?.querySelector('#btnClearAll')).toBeNull();
    expect(projectMenu?.querySelector('[data-i18n="menu.save"]')?.textContent).toBe('Save Project Locally');
    expect(projectMenu?.querySelector('[data-i18n="menu.load"]')?.textContent).toBe('Load Project');
    expect(document.querySelector('#bottomBar')).toBeNull();
    expect(zoomHudWrap?.querySelector('.zoom-hud #btnShortcutsHelp')).not.toBeNull();
    expect(zoomHudWrap?.querySelector('#shortcutsPopover')).not.toBeNull();
    expect(resourceHud?.querySelector('#currentText')).not.toBeNull();
    expect(resourceHud?.querySelector('#sramText')).not.toBeNull();
    expect(resourceHud?.querySelector('#btnOledMode')).not.toBeNull();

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
});
