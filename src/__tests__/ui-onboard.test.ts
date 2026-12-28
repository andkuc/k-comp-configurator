// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Onboard Peripheral UI Regressions: USB-Serial anchors, Onboard catalog tab & info modal, Modules tab onboard section (#37, #39, #43; split from architecture.test.ts in #53)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, boardOf } from '../boards';
import { buildSketchRenderData } from '../core/codegen';
import { t } from '../i18n/index';
import { projectStore } from '../store';
import { addComponent } from '../store/project';
import { BOARD_USB_SERIAL_ANCHOR_ID } from '../types';
import { renderActiveComponentsInspector, renderOnboardBar } from '../ui/inspector';
import { searchCatalog, showCatalogCategory } from '../ui/inspector/catalog-panel';
import { openComponentInfo } from '../ui/modals';
import { mountBoardSvg, setHwHover } from '../ui/workbench';
import { updateBoardSvgState } from '../ui/workbench/board-layer';
import { cascade, declarations, selectors } from './helpers/css-cascade';
import { resetArchEnv } from './helpers/test-env';
import { derive, state } from './helpers/project-state';

describe('Onboard Peripherals & Board Anchors UI (v0.4.3)', () => {
  beforeEach(() => resetArchEnv('esp32-s3-devkit'));

  it('highlights passive board USB-Serial anchors from C++/MicroPython host-console lines without overriding module hwIds (#37)', async () => {
    // 1. Declarative boardAnchors present on both K-Comp V2 (1 primary USB-B) and ESP32-S3 (primary UART + secondary USB)
    const k2Usb = KCOMP_V2_BOARD.boardAnchors?.find((a) => a.id === BOARD_USB_SERIAL_ANCHOR_ID);
    const espUsb = ESP32_S3_DEVKIT_BOARD.boardAnchors?.find((a) => a.id === BOARD_USB_SERIAL_ANCHOR_ID);
    expect(k2Usb?.rects).toHaveLength(1);
    expect(espUsb?.rects).toHaveLength(2);
    expect(espUsb?.rects.filter((r) => !r.secondary)).toHaveLength(1);
    expect(espUsb?.rects.filter((r) => r.secondary)).toHaveLength(1);

    // 2. K-Comp V2 C++: host Serial.begin / Serial.println get board_usb_serial; the Serial.println of a module keeps its hwId!
    resetArchEnv('kcomp-v2');
    await addComponent('bmp280');
    const moduleInst = state.active.find((a) => a.compId === 'bmp280')!;
    const cppRender = buildSketchRenderData(state, derive());
    const serialBegin = cppRender.model.lines.find((l) => l.text.includes('Serial.begin(115200)'));
    const moduleErrSerial = cppRender.model.lines.find((l) => /Serial\.println\(.*BMP280/.test(l.text));
    expect(serialBegin?.hwId).toBe(BOARD_USB_SERIAL_ANCHOR_ID);
    expect(moduleErrSerial?.hwId).toBe(moduleInst.instanceId);

    // 3. ESP32-S3 MicroPython: host print(...) gets board_usb_serial
    resetArchEnv('esp32-s3-devkit');
    state.codeProfile = 'micropython-esp32';
    const pyRender = buildSketchRenderData(state, derive());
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
    searchCatalog('');
    showCatalogCategory('Onboard');
    renderOnboardBar(derive().onboardStates);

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
    const oledZone = KCOMP_V2_BOARD.onboardZones?.find((z) => z.id === 'onboard_oled');
    expect(oledZone).toBeDefined();
    expect(k2Vb).toHaveLength(4);
    expect(k2Vb[0]).toBeLessThan(oledZone!.x);
    expect(k2Vb[0] + k2Vb[2]).toBeGreaterThan(oledZone!.x + oledZone!.w);
    expect(k2Crop?.querySelectorAll('.ob-hl.active').length).toBe(1);

    // Every pin has its colored dot, as in the info of a module, and the dot stays beside a name of two lines (#158)
    openComponentInfo('onboard_wireless');
    const names = [...document.querySelectorAll<HTMLElement>('#infoModalBody .info-pin-left')];
    expect(names.map((n) => n.textContent!.trim())).toEqual(['RX (Wireless Slot) (S1-7)', 'TX (Wireless Slot) (S1-8)']);
    const rules = cascade().filter((r) => /\.(?:pin-dot|info-pin-left)\b/.test(r.selector) && r.media.length === 0);
    const styleOf = (e: Element): Record<string, string> => Object.assign({}, ...rules.filter((r) => selectors(r).some((s) => e.matches(s))).map(declarations));
    for (const name of names) {
      const dot = name.firstElementChild as HTMLElement;
      expect(dot.style.background).not.toBe('');
      expect(styleOf(dot)).toMatchObject({ width: '8px', height: '8px', 'flex-shrink': '0' });
      expect(styleOf(name)).toMatchObject({ display: 'flex', 'flex-wrap': 'nowrap' });
    }

    // 2. ESP32-S3: searching "Wi-Fi" in All tab surfaces onboard_wifi and opens its info modal with cropped board SVG
    resetArchEnv('esp32-s3-devkit');
    mountDom();
    const espSvg = readFileSync(resolve(process.cwd(), 'src/boards/esp32-s3-devkit/board.svg'), 'utf-8');
    mountBoardSvg(espSvg);
    showCatalogCategory('All');
    searchCatalog('wi-fi');
    renderOnboardBar(derive().onboardStates);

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

  it('a part of the board that a module keeps off is off in the strip, the catalog, its info, the lists and on the board (#54)', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    // DIP switches decide on the first board, the second one has none
    for (const [boardId, onboardId] of [['kcomp-v2', 'onboard_led'], ['esp32-s3-devkit', 'onboard_rgb_led']] as const) {
      resetArchEnv(boardId);
      document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
      mountBoardSvg(readFileSync(resolve(process.cwd(), `src/boards/${boardId}/board.svg`), 'utf-8'));
      showCatalogCategory('All');
      const pin = boardOf(state).onboardPeripherals.find((o) => o.id === onboardId)!.pins![0].pinId;
      state.onboard[onboardId] = true;
      const whatIsOn = (): Record<string, boolean> => {
        const derived = projectStore.recompute();
        renderOnboardBar(derived.onboardStates);
        renderActiveComponentsInspector(derived);
        searchCatalog('onboard');
        updateBoardSvgState(derived);
        openComponentInfo(onboardId);
        const has = (sel: string, cls: string): boolean => document.querySelector(sel)!.classList.contains(cls);
        return {
          strip: has(`[data-ob-pill="${onboardId}"]`, 'active'),
          catalog: has(`[data-ob-card="${onboardId}"]`, 'added'),
          info: document.querySelector('#infoModalBadges')!.textContent!.includes(t('info.onboardStatusActive')),
          board: has(`#ob-hl-${onboardId}`, 'active'),
          list: document.querySelector(`#activeComponentsList [data-ob-flash="${onboardId}"]`) !== null
        };
      };
      expect(whatIsOn(), boardId).toEqual({ strip: true, catalog: true, info: true, board: true, list: true });
      state.active = [{ instanceId: 'inst_1', compId: 'ds18b20', i2cHeader: null, pinMap: { DQ: pin }, customPos: null, rotation: 0 }];
      expect(whatIsOn(), boardId).toEqual({ strip: false, catalog: false, info: false, board: false, list: false });
    }
  });

  it('renders right-sidebar Modules tab with SVG icons, inline pin/address badges & always-visible compact Onboard section (#43)', async () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf-8');
    resetArchEnv('kcomp-v2');
    document.body.innerHTML = html.slice(html.indexOf('<main'), html.lastIndexOf('</div>') + 6);
    const k2Svg43 = readFileSync(resolve(process.cwd(), 'src/boards/kcomp-v2/board.svg'), 'utf-8');
    mountBoardSvg(k2Svg43);
    state.onboard.onboard_oled = true;
    state.onboard.onboard_led = true;
    await addComponent('bmi160');
    await addComponent('sg90-180');
    renderActiveComponentsInspector(derive());

    const modList = document.querySelector<HTMLElement>('#activeComponentsList')!;
    const extCards = modList.querySelectorAll('.active-external-section .comp-card');
    expect(extCards.length).toBe(2);
    // Every external card has a left SVG icon; BMI160 always shows its I2C address + connector under [i] [x]; SG90 shows its assigned PWM pin
    expect(modList.querySelectorAll('.comp-card .comp-card-icon img.comp-card-svg-icon').length).toBe(2);
    const bmiCard = Array.from(extCards).find((c) => c.textContent?.includes('GY-BMI160'))!;
    expect(bmiCard.querySelector('.comp-card-conn-badges .badge-i2c')?.textContent).toBe('0x69');
    expect(bmiCard.querySelector('.comp-card-conn-badges .badge[data-i2c-header]')?.textContent).toMatch(/^H[1-3]$/);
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
