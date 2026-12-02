// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Inkscape-Safe SVG Conceptual Diagrams — Core Categories (structure, timing, input, data)
import {
  svgArrow,
  svgBox,
  svgFooterNote,
  wrapDiagramSvg,
  type DiagramPalette,
  type PatternDiagramRenderer
} from './diagram-primitives';

export const CORE_DIAGRAMS: Record<
  | 'eva'
  | 'toggle'
  | 'fsm'
  | 'step_seq'
  | 'timer'
  | 'oneshot'
  | 'pin_interrupt'
  | 'char_parser'
  | 'line_parser'
  | 'data_struct'
  | 'ring_buffer'
  | 'lookup_table',
  PatternDiagramRenderer
> = {
  eva: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 22, 118, 50, p.okBg, p.okInk, '1. INPUT', p.okInk, 'readInputs()', p.ink)}
       ${svgArrow(138, 47, 168, 47, p.acc)}
       ${svgBox(171, 22, 118, 50, p.hiBg, p.acc, '2. LOGIC', p.acc, 'updateLogic()', p.ink)}
       ${svgArrow(291, 47, 321, 47, p.acc)}
       ${svgBox(324, 22, 118, 50, p.warnBg, p.warnInk, '3. OUTPUT', p.warnInk, 'renderOutputs()', p.ink)}
       <path d="M 383 74 L 383 96 L 77 96 L 77 77" fill="none" stroke="${p.muted}" stroke-width="1.6" stroke-dasharray="4,3"/>
       <polygon points="77,73 73.5,80 80.5,80" fill="${p.muted}"/>
       <rect x="192" y="87" width="76" height="16" rx="4" fill="${p.card}" stroke="${p.border}"/>
       <text x="230" y="98" fill="${p.muted}" font-size="9" font-weight="700" text-anchor="middle" font-family="Consolas,monospace">loop() ↺</text>`
    ),

  toggle: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(34, 30, 136, 54, p.card2, p.border, 'false', p.muted, 'Standby / Paused', p.ink)}
       ${svgArrow(174, 45, 286, 45, p.okInk)}
       <line x1="286" y1="69" x2="174" y2="69" stroke="${p.muted}" stroke-width="2"/>
       <polygon points="174,69 181,65.5 181,72.5" fill="${p.muted}"/>
       <rect x="192" y="20" width="76" height="17" rx="4" fill="${p.card}" stroke="${p.acc}"/>
       <text x="230" y="32" fill="${p.acc}" font-size="8.8" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">!isActive</text>
       ${svgBox(290, 30, 136, 54, p.okBg, p.okInk, 'true', p.okInk, 'Active Mode', p.ink)}`
    ),

  fsm: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(20, 22, 106, 48, p.card, p.border, '0: IDLE', p.ink, 'Wait / Ready', p.muted)}
       ${svgArrow(128, 46, 174, 46, p.acc)}
       ${svgBox(177, 22, 106, 48, p.okBg, p.okInk, '1: ACTIVE', p.okInk, 'Running', p.ink)}
       ${svgArrow(285, 46, 331, 46, p.errInk)}
       ${svgBox(334, 22, 106, 48, p.errBg, p.errInk, '2: ERROR', p.errInk, 'Fault / Reset', p.ink)}
       <path d="M 387 72 L 387 92 L 73 92 L 73 75" fill="none" stroke="${p.muted}" stroke-width="1.5" stroke-dasharray="4,3"/>
       <polygon points="73,71 69.5,78 76.5,78" fill="${p.muted}"/>
       ${svgFooterNote(p, '#define STATE_*  •  switch (systemState)  •  1 B SRAM')}`
    ),

  step_seq: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 24, 96, 48, p.hiBg, p.acc, 'Step 0', p.acc, 'seqStep == 0', p.ink)}
       ${svgArrow(116, 48, 146, 48, p.okInk)}
       ${svgBox(149, 24, 96, 48, p.okBg, p.okInk, 'Step 1', p.okInk, 'seqStep == 1', p.ink)}
       ${svgArrow(247, 48, 277, 48, p.warnInk)}
       ${svgBox(280, 24, 96, 48, p.warnBg, p.warnInk, 'Step 2…', p.warnInk, 'seqStep == N-1', p.ink)}
       <path d="M 378 48 L 418 48 L 418 82 L 66 82 L 66 76" fill="none" stroke="${p.muted}" stroke-width="1.5" stroke-dasharray="4,3"/>
       <polygon points="66,73 62.5,79 69.5,79" fill="${p.muted}"/>
       ${svgFooterNote(p, 'if (stepDone) seqStep = (seqStep + 1) % N  •  zero delay()')}`
    ),

  timer: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<text x="20" y="22" fill="${p.muted}" font-size="9" font-weight="700" font-family="Consolas,monospace">millis() / ticks_ms() timeline (loop never freezes)</text>
       <line x1="22" y1="62" x2="432" y2="62" stroke="${p.border}" stroke-width="3" stroke-linecap="round"/>
       <polygon points="438,62 430,57.5 430,66.5" fill="${p.muted}"/>
       ${[60, 175, 290, 405]
         .map(
           (x, idx) =>
             `<line x1="${x}" y1="42" x2="${x}" y2="72" stroke="${p.acc}" stroke-width="2"/>` +
             `<circle cx="${x}" cy="62" r="5.5" fill="${p.acc}"/>` +
             `<rect x="${x - 24}" y="28" width="48" height="15" rx="4" fill="${p.warnBg}" stroke="${p.acc}" stroke-width="1"/>` +
             `<text x="${x}" y="38.5" fill="${p.warnInk}" font-size="8.2" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">+${idx * 250}ms</text>`
         )
         .join('')}
       ${svgFooterNote(p, 'Inputs, sensors & UI stay responsive between every tick')}`
    ),

  oneshot: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 28, 98, 48, p.hiBg, p.acc, 'Trigger', p.acc, 'active = true', p.ink)}
       ${svgArrow(118, 52, 150, 52, p.acc)}
       <rect x="154" y="38" width="144" height="28" rx="6" fill="${p.card2}" stroke="${p.border}" stroke-width="1.4"/>
       <rect x="156" y="40" width="102" height="24" rx="4" fill="${p.warnBg}" stroke="${p.warnInk}" stroke-width="1"/>
       <text x="226" y="56" fill="${p.ink}" font-size="9.2" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">2500 ms…</text>
       ${svgArrow(300, 52, 332, 52, p.okInk)}
       ${svgBox(336, 28, 106, 48, p.okBg, p.okInk, 'Fire 1×', p.okInk, 'active = false', p.ink)}
       ${svgFooterNote(p, 'Re-arm anytime: startTime = millis(); active = true;')}`
    ),

  pin_interrupt: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(16, 24, 98, 50, p.warnBg, p.warnInk, 'GPIO Edge', p.warnInk, 'FALLING/RISING', p.ink)}
       ${svgArrow(116, 49, 146, 49, p.warnInk)}
       ${svgBox(149, 24, 122, 50, p.errBg, p.errInk, 'Fast ISR', p.errInk, 'volatile flag=true', p.ink)}
       ${svgArrow(273, 49, 304, 49, p.okInk)}
       ${svgBox(307, 24, 137, 50, p.okBg, p.okInk, 'Main loop()', p.okInk, 'Safe handle & clear', p.ink)}
       ${svgFooterNote(p, 'Never call Serial.print() / delay() / heap alloc inside an ISR')}`
    ),

  char_parser: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(16, 28, 104, 50, p.card, p.border, 'UART / I²C', p.ink, "'S' 'X' '1'", p.acc)}
       ${svgArrow(122, 53, 154, 53, p.acc)}
       ${svgBox(157, 28, 114, 50, p.hiBg, p.acc, 'switch (cmd)', p.acc, '1 byte • 0 B buf', p.ink)}
       <line x1="273" y1="53" x2="308" y2="26" stroke="${p.okInk}" stroke-width="1.8"/>
       <line x1="273" y1="53" x2="308" y2="53" stroke="${p.errInk}" stroke-width="1.8"/>
       <line x1="273" y1="53" x2="308" y2="80" stroke="${p.warnInk}" stroke-width="1.8"/>
       ${svgBox(312, 15, 130, 22, p.okBg, p.okInk, "case 'S': Start", p.okInk)}
       ${svgBox(312, 42, 130, 22, p.errBg, p.errInk, "case 'X': Stop", p.errInk)}
       ${svgBox(312, 69, 130, 22, p.warnBg, p.warnInk, "case '1': Mode 1", p.warnInk)}`
    ),

  line_parser: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${['S', 'E', 'T', ' ', '1', '\\0', '·', '·']
         .map((ch, i) => {
           const x = 20 + i * 34;
           const filled = i < 5;
           const term = i === 5;
           const bg = term ? p.okBg : filled ? p.hiBg : p.card2;
           const st = term ? p.okInk : filled ? p.acc : p.border;
           return `<rect x="${x}" y="28" width="30" height="32" rx="4" fill="${bg}" stroke="${st}" stroke-width="1.3"/>
                   <text x="${x + 15}" y="48" fill="${term ? p.okInk : p.ink}" font-size="9.5" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">${ch}</text>`;
         })
         .join('')}
       ${svgArrow(296, 44, 326, 44, p.okInk)}
       ${svgBox(330, 22, 114, 48, p.okBg, p.okInk, "On '\\n'", p.okInk, 'Parse & reset idx', p.ink)}
       ${svgFooterNote(p, 'Fixed char rxBuf[N] + overflow guard (idx < N-1) • zero heap String')}`
    ),

  data_struct: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `<rect x="22" y="20" width="214" height="62" rx="7" fill="${p.card}" stroke="${p.acc}" stroke-width="1.6"/>
       <text x="129" y="36" fill="${p.acc}" font-size="9.5" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">struct SensorData (7 B)</text>
       ${svgBox(30, 44, 82, 30, p.hiBg, p.acc, 'timestampMs', p.ink, '4 B', p.muted, 4)}
       ${svgBox(116, 44, 62, 30, p.okBg, p.okInk, 'rawValue', p.ink, '2 B', p.muted, 4)}
       ${svgBox(182, 44, 46, 30, p.warnBg, p.warnInk, 'valid', p.ink, '1 B', p.muted, 4)}
       ${svgArrow(240, 51, 276, 51, p.acc)}
       ${svgBox(280, 26, 162, 50, p.okBg, p.okInk, 'process(&rec)', p.okInk, 'const SensorData*', p.ink)}
       ${svgFooterNote(p, 'Clean grouped data record passed by pointer (zero copy on AVR)')}`
    ),

  ring_buffer: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${Array.from({ length: 8 }, (_, i) => {
         const x = 22 + i * 38;
         const isTail = i === 1;
         const isHead = i === 5;
         const filled = i >= 1 && i < 5;
         const fill = isTail ? p.okBg : isHead ? p.warnBg : filled ? p.hiBg : p.card2;
         const stroke = isTail ? p.okInk : isHead ? p.warnInk : filled ? p.acc : p.border;
         return `<rect x="${x}" y="34" width="34" height="30" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>
                 <text x="${x + 17}" y="53" fill="${p.ink}" font-size="9" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">[${i}]</text>`;
       }).join('')}
       <text x="77" y="25" fill="${p.okInk}" font-size="8.5" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">tail (pop)</text>
       <text x="229" y="25" fill="${p.warnInk}" font-size="8.5" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">head (push)</text>
       ${svgBox(334, 28, 110, 44, p.card, p.border, 'O(1) FIFO', p.acc, '(idx + 1) % N', p.ink)}
       ${svgFooterNote(p, 'Fixed static array • zero shifting • zero heap fragmentation')}`
    ),

  lookup_table: (p: DiagramPalette) =>
    wrapDiagramSvg(
      p,
      `${svgBox(18, 26, 92, 46, p.hiBg, p.acc, 'index', p.acc, '0 .. N-1', p.ink)}
       ${svgArrow(112, 49, 144, 49, p.acc)}
       ${[0, 16, 64, 144, 255]
         .map((v, i) => {
           const x = 148 + i * 38;
           const hi = i === 2;
           return `<rect x="${x}" y="28" width="34" height="42" rx="4" fill="${hi ? p.okBg : p.card}" stroke="${hi ? p.okInk : p.border}" stroke-width="1.4"/>
                   <text x="${x + 17}" y="44" fill="${p.muted}" font-size="8" text-anchor="middle" font-family="Consolas,monospace">[${i}]</text>
                   <text x="${x + 17}" y="60" fill="${hi ? p.okInk : p.ink}" font-size="9.5" font-weight="800" text-anchor="middle" font-family="Consolas,monospace">${v}</text>`;
         })
         .join('')}
       ${svgArrow(340, 49, 368, 49, p.okInk)}
       ${svgBox(371, 26, 72, 46, p.okBg, p.okInk, '64', p.okInk, 'O(1)', p.ink)}
       ${svgFooterNote(p, 'Precomputed curve • clamped index • PROGMEM ready on AVR')}`
    )
};
