// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Inkscape-Safe SVG Conceptual Diagrams — Signal, Output, Safety & Hardware Context
import {
  svgArrow,
  svgBox,
  svgFooterNote,
  wrapDiagramSvg,
  type DiagramPalette,
  type PatternDiagramRenderer
} from './diagram-primitives';

export const SIGNAL_HW_DIAGRAMS: Record<
  | 'map_clamp'
  | 'moving_average'
  | 'hysteresis'
  | 'slew_ramp'
  | 'telemetry'
  | 'status_codes'
  | 'safety_guard'
  | 'kcomp_btn_callbacks'
  | 'kcomp_oled_grid'
  | 'joy_4way'
  | 'ir_switch'
  | 'battery_monitor',
  PatternDiagramRenderer
> = {
  map_clamp: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 24, 110, 50, p.card, p.border, 'Raw ADC', p.ink, '0..1023 / 4095', p.muted)}
       ${svgArrow(130, 49, 166, 49, p.acc)}
       ${svgBox(169, 24, 122, 50, p.hiBg, p.acc, 'scaleLinear()', p.acc, 'int32 + clamp', p.ink)}
       ${svgArrow(293, 49, 329, 49, p.okInk)}
       ${svgBox(332, 24, 110, 50, p.okBg, p.okInk, 'Output', p.okInk, '0 .. 100 %', p.ink)}
       ${svgFooterNote(p, 'Overflow-safe 32-bit scaling • div-by-zero & range guard')}`
    ),

  moving_average: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<rect x="18" y="18" width="188" height="64" rx="6" fill="${p.card}" stroke="${p.border}"/>
       <polyline points="26,64 46,32 66,68 86,28 106,62 126,34 146,66 166,30 186,58 198,42" fill="none" stroke="${p.errInk}" stroke-width="1.6"/>
       <text x="112" y="77" fill="${p.errInk}" font-size="8.2" font-weight="700" text-anchor="middle" font-family="Consolas,monospace">Noisy raw signal</text>
       ${svgArrow(210, 50, 244, 50, p.acc)}
       <rect x="248" y="18" width="194" height="64" rx="6" fill="${p.card}" stroke="${p.okInk}" stroke-width="1.5"/>
       <polyline points="256,50 280,48 304,49 328,47 352,48 376,47 400,48 434,47" fill="none" stroke="${p.okInk}" stroke-width="2.4"/>
       <text x="345" y="77" fill="${p.okInk}" font-size="8.2" font-weight="700" text-anchor="middle" font-family="Consolas,monospace">Smooth O(1) avg (N=8)</text>
       ${svgFooterNote(p, 'sum = sum - oldest + newest  →  avg = sum / count')}`
    ),

  hysteresis: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<rect x="22" y="16" width="234" height="68" rx="6" fill="${p.card}" stroke="${p.border}"/>
       <line x1="34" y1="34" x2="244" y2="34" stroke="${p.errInk}" stroke-width="1.3" stroke-dasharray="4,3"/>
       <line x1="34" y1="62" x2="244" y2="62" stroke="${p.okInk}" stroke-width="1.3" stroke-dasharray="4,3"/>
       <rect x="34" y="34" width="210" height="28" fill="${p.warnBg}" opacity="0.45"/>
       <text x="238" y="30" fill="${p.errInk}" font-size="8" font-weight="800" text-anchor="end" font-family="Consolas,monospace">HIGH_TH (ON)</text>
       <text x="238" y="74" fill="${p.okInk}" font-size="8" font-weight="800" text-anchor="end" font-family="Consolas,monospace">LOW_TH (OFF)</text>
       <polyline points="36,70 76,56 108,26 144,44 176,50 208,72 240,68" fill="none" stroke="${p.acc}" stroke-width="2"/>
       ${svgArrow(262, 50, 294, 50, p.acc)}
       ${svgBox(298, 24, 144, 52, p.okBg, p.okInk, 'Clean Switch', p.okInk, 'Zero chatter zone', p.ink)}
       ${svgFooterNote(p, 'Deadband between LOW_TH and HIGH_TH filters sensor noise')}`
    ),

  slew_ramp: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<rect x="20" y="16" width="246" height="68" rx="6" fill="${p.card}" stroke="${p.border}"/>
       <polyline points="32,72 86,72 86,28 250,28" fill="none" stroke="${p.muted}" stroke-width="1.5" stroke-dasharray="4,3"/>
       <polyline points="32,72 86,72 114,61 142,50 170,39 198,28 250,28" fill="none" stroke="${p.okInk}" stroke-width="2.4"/>
       <text x="242" y="25" fill="${p.muted}" font-size="8" text-anchor="end" font-family="Consolas,monospace">target</text>
       <text x="150" y="68" fill="${p.okInk}" font-size="8.2" font-weight="800" font-family="Consolas,monospace">+MAX_STEP</text>
       ${svgArrow(272, 50, 304, 50, p.okInk)}
       ${svgBox(308, 24, 134, 52, p.okBg, p.okInk, 'Smooth Motion', p.okInk, '±step / interval', p.ink)}
       ${svgFooterNote(p, 'Gentle servo, LED fade & motor acceleration without delay()')}`
    ),

  telemetry: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 24, 114, 52, p.card2, p.border, 'loop()', p.ink, '~1000× / sec', p.errInk)}
       ${svgArrow(134, 50, 168, 50, p.acc)}
       ${svgBox(172, 28, 108, 44, p.hiBg, p.acc, '250 ms Gate', p.acc, 'Non-blocking', p.ink, 20)}
       ${svgArrow(282, 50, 316, 50, p.okInk)}
       ${svgBox(320, 24, 122, 52, p.okBg, p.okInk, 'Plotter / Log', p.okInk, 'val1:…,val2:…', p.ink)}
       ${svgFooterNote(p, 'Clean USB serial frames • directly plottable in Device Workspace')}`
    ),

  status_codes: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 20, 118, 58, p.card, p.border, '#define ERR_*', p.acc, '0:OK 1:TIMEOUT', p.ink)}
       ${svgArrow(138, 49, 174, 49, p.acc)}
       ${svgBox(178, 24, 114, 50, p.warnBg, p.warnInk, 'lastError', p.warnInk, '!= ERR_OK ?', p.ink)}
       ${svgArrow(294, 49, 328, 49, p.errInk)}
       ${svgBox(332, 24, 110, 50, p.errBg, p.errInk, 'Recover', p.errInk, 'Log & safe state', p.ink)}
       ${svgFooterNote(p, 'Explicit procedural fault codes (1 B SRAM, zero exceptions)')}`
    ),

  safety_guard: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 26, 106, 50, p.card, p.border, 'Logic / Cmd', p.ink, 'output request', p.muted)}
       ${svgArrow(126, 51, 162, 51, p.muted)}
       ${svgBox(166, 20, 126, 62, p.errBg, p.errInk, 'outputArmed?', p.errInk, 'Default: false', p.warnInk)}
       ${svgArrow(294, 51, 330, 51, p.okInk)}
       ${svgBox(334, 26, 108, 50, p.okBg, p.okInk, 'Actuator', p.okInk, 'Safe output', p.ink)}
       ${svgFooterNote(p, 'Fail-safe interlock on boot + optional deadman auto-timeout')}`
    ),

  kcomp_btn_callbacks: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 26, 108, 50, p.card, p.okInk, 'START / SEL', p.ink, 'K-Comp V2', p.okInk)}
       ${svgArrow(128, 51, 164, 51, p.okInk)}
       ${svgBox(168, 26, 116, 50, p.card2, p.border, 'updateButton()', p.ink, 'Debounce edge', p.muted)}
       ${svgArrow(286, 51, 322, 51, p.acc)}
       ${svgBox(326, 26, 116, 50, p.okBg, p.okInk, 'onStartClicked', p.okInk, '1× per click', p.ink)}
       ${svgFooterNote(p, 'Hardware Context: kcomp_button_start.h / kcomp_button_select.h')}`
    ),

  kcomp_oled_grid: (p: DiagramPalette) => {
    const gx = 30;
    const gy = 14;
    const cs = 24;
    let cells = '';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const x = gx + c * cs;
        const y = gy + r * cs;
        const cur = r === 1 && c === 1;
        cells += `<rect x="${x}" y="${y}" width="${cs}" height="${cs}" fill="${cur ? p.hiBg : p.card}" stroke="${cur ? p.acc : p.border}" stroke-width="${cur ? '1.8' : '1'}"/>`;
      }
    }
    return wrapDiagramSvg(
      p,
      `${cells}
       ${svgArrow(110, 50, 146, 50, p.acc)}
       ${svgBox(150, 16, 290, 68, p.card, p.border, 'getGridCell / setGridCell', p.acc, 'renderGrid() • Full & Paged OLED', p.okInk)}
       ${svgFooterNote(p, 'Hardware Context: kcomp_oled_grid.h (ATmega328P K-Comp V2)')}`
    );
  },

  joy_4way: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<circle cx="88" cy="50" r="36" fill="${p.card}" stroke="${p.border}" stroke-width="1.5"/>
       <circle cx="88" cy="50" r="13" fill="${p.hiBg}" stroke="${p.acc}" stroke-width="1.3" stroke-dasharray="3,2"/>
       <text x="88" y="27" fill="${p.okInk}" font-size="10" font-weight="800" text-anchor="middle">▲</text>
       <text x="88" y="80" fill="${p.okInk}" font-size="10" font-weight="800" text-anchor="middle">▼</text>
       <text x="61" y="54" fill="${p.okInk}" font-size="10" font-weight="800" text-anchor="middle">◀</text>
       <text x="115" y="54" fill="${p.okInk}" font-size="10" font-weight="800" text-anchor="middle">▶</text>
       ${svgArrow(134, 50, 168, 50, p.acc)}
       ${svgBox(172, 20, 268, 60, p.card, p.border, 'Tilt > ±250  →  1 crisp step', p.okInk, 'joyNeutral locks repeat until center', p.ink)}
       ${svgFooterNote(p, 'Hardware Context: kcomp_joystick.h with neutral deadzone lock')}`
    ),

  ir_switch: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 22, 96, 54, p.card, p.border, '21-Btn IR', p.ink, '38 kHz NEC', p.muted)}
       ${svgArrow(116, 49, 152, 49, p.acc)}
       ${svgBox(156, 22, 126, 54, p.hiBg, p.acc, 'isIRAvailable()', p.acc, 'getIRCommand()', p.ink)}
       ${svgArrow(284, 49, 318, 49, p.okInk)}
       ${svgBox(322, 22, 120, 54, p.okBg, p.okInk, 'switch (irCmd)', p.okInk, 'IR_BTN_POWER…', p.ink)}
       ${svgFooterNote(p, 'Hardware Context: kcomp_ir_receiver.h (D2 / ~D3 interrupt)')}`
    ),

  battery_monitor: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 22, 96, 54, p.card, p.border, 'Battery', p.ink, '8× AA', p.muted)}
       ${svgArrow(116, 49, 152, 49, p.acc)}
       ${svgBox(156, 22, 126, 54, p.hiBg, p.acc, 'R1 + R2', p.acc, 'analogRead()', p.ink)}
       ${svgArrow(284, 49, 318, 49, p.warnInk)}
       ${svgBox(322, 22, 120, 54, p.warnBg, p.warnInk, 'Battery low', p.warnInk, '< BATTERY_WARN_V', p.ink)}
       ${svgFooterNote(p, 'volts = pin voltage × (R1 + R2) / R2')}`
    )
};
