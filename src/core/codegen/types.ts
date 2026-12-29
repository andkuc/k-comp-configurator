// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Shared types and section buffer accumulator for K-Comp sketch code generation
import {
  BOARD_USB_SERIAL_ANCHOR_ID,
  type ActiveComponentInstance,
  type BoardOnboardPeripheral,
  type BoardProfile,
  type CodeBlockInstance,
  type CodeLanguage,
  type CodeProfileId,
  type ComponentDef,
  type DipSwitchState,
  type PatternEvalContext,
  type ShieldLogicalSignal,
  type SketchLine,
  type UartAssignment
} from '../../types';
import type { Html } from '../html';
import { isComment, splitIntoBlocks } from './cpp-blocks';

export type { SketchLine };

export type CodeJumpAnchor = 'includes' | 'setup' | 'loop';

export interface SketchModel {
  lines: SketchLine[];
  plainText: string;
}

export interface HardwareSnapshot {
  readonly board: BoardProfile;
  readonly onboardDefs: ReadonlyArray<BoardOnboardPeripheral>;
  readonly active: ReadonlyArray<ActiveComponentInstance>;
  readonly onboardVariants: Readonly<Record<string, string>>;
  readonly uartAssignments: Readonly<Record<string, UartAssignment>>;
  readonly componentDefs: ReadonlyMap<string, ComponentDef>;
  readonly activeCountsByCompId: ReadonlyMap<string, number>;
  readonly shieldSignals?: ReadonlyArray<ShieldLogicalSignal>;
}

export interface SketchContext {
  board: BoardProfile;
  hardware: HardwareSnapshot;
  activeProfile: CodeProfileId;
  useBoardDriverPack: boolean;
  hints: boolean;
  dipStates: ReadonlyArray<DipSwitchState>;
  blocks: ReadonlyArray<CodeBlockInstance>;
  projTitle: string;
  isOnboardActive: (obId: string) => boolean;
  patternCtx: PatternEvalContext;
}

/** The parts of a MicroPython sketch that modules and Shield signals add lines to. */
export interface MicroPythonTargets {
  machineImports: Set<string>;
  constants: SketchLine[];
  hwObjects: SketchLine[];
  hwLoopHints: SketchLine[];
}

export interface CodeEmitter {
  readonly id: string;
  readonly language: CodeLanguage;
  readonly fileExt: string;
  readonly importsJumpLabel: string;
  matchesProfile(profileId: CodeProfileId): boolean;
  buildModel(ctx: SketchContext): SketchModel;
  highlightLine(line: string): Html;
  detectJumpAnchor(trimmedLine: string, seenImports: boolean): CodeJumpAnchor | null;
}

export interface SketchBuffers {
  includes: SketchLine[];
  defines: SketchLine[];
  globals: SketchLine[];
  helpers: SketchLine[];
  setupLines: SketchLine[];
  serviceLoop: SketchLine[];
  hwCommentLoop: SketchLine[];
  markWireBegun: () => void;
  pushInclude: (line: string, blockId?: string | null, hwId?: string | null) => void;
  pushDefine: (line: string, blockId?: string | null, hwId?: string | null) => void;
  pushGlobal: (line: string, blockId?: string | null, hwId?: string | null) => void;
  pushSetup: (line: string, blockId?: string | null, hwId?: string | null) => void;
  pushService: (line: string, blockId?: string | null, hwId?: string | null) => void;
  /** What a driver does in the loop. A comment for itself becomes a hint below the code, a block stays in one piece. */
  pushHwLoop: (lines: ReadonlyArray<string>, hwId: string) => void;
  pushHint: (arr: SketchLine[], text: string, bid?: string | null) => void;
}

export function makeLine(text: string, blockId: string | null = null, hwId: string | null = null): SketchLine {
  const trimmed = String(text).trim();
  const isTodo =
    /^\/\/\s*TODO\b/i.test(trimmed) || /\/\*\s*TODO\b/i.test(trimmed) || /^#\s*TODO\b/i.test(trimmed);
  return { text, blockId, hwId, isTodo };
}

const CPP_HOST_SERIAL_RE =
  /\bSerial\.(?:begin|print|println|write|read|readString|readStringUntil|available|peek|flush|parseInt|parseFloat)\b/;
const PY_HOST_CONSOLE_RE = /\b(?:print\s*\(|sys\.stdin\b|select\.poll\b)/;

/**
 * Tags unowned host-console Serial / REPL lines with `board_usb_serial` when the active board
 * declares that passive anchor. Never overwrites a module-specific `hwId`.
 */
export function attachHostConsoleHwId(
  lines: SketchLine[],
  language: CodeLanguage,
  board: BoardProfile
): void {
  if (!board.boardAnchors?.some((a) => a.id === BOARD_USB_SERIAL_ANCHOR_ID)) return;
  const pattern = language === 'python' ? PY_HOST_CONSOLE_RE : CPP_HOST_SERIAL_RE;
  const commentToken = language === 'python' ? '#' : '//';
  for (const line of lines) {
    if (line.hwId) continue;
    const trimmed = line.text.trim();
    if (!trimmed || trimmed.startsWith(commentToken)) continue;
    const codePart = trimmed.split(commentToken)[0];
    if (pattern.test(codePart)) {
      line.hwId = BOARD_USB_SERIAL_ANCHOR_ID;
    }
  }
}

export function trimTrailingEmpty(arr: SketchLine[]): SketchLine[] {
  while (arr.length && arr[arr.length - 1].text === '') arr.pop();
  return arr;
}

export function createSketchBuffers(hints: boolean): SketchBuffers {
  const includes: SketchLine[] = [];
  const includeSet = new Set<string>();
  const defines: SketchLine[] = [];
  const globals: SketchLine[] = [];
  const globalsSet = new Set<string>();
  const helpers: SketchLine[] = [];
  const setupLines: SketchLine[] = [];
  const serviceLoop: SketchLine[] = [];
  const serviceSet = new Set<string>();
  const hwCommentLoop: SketchLine[] = [];
  const hwCommentSet = new Set<string>();
  let wireBegun = false;

  const pushService = (line: string, blockId: string | null = null, hwId: string | null = null): void => {
    if (!serviceSet.has(line)) {
      serviceSet.add(line);
      serviceLoop.push(makeLine(line, blockId, hwId));
    }
  };

  return {
    includes,
    defines,
    globals,
    helpers,
    setupLines,
    serviceLoop,
    hwCommentLoop,
    markWireBegun: () => {
      wireBegun = true;
    },
    pushInclude: (line, blockId = null, hwId = null) => {
      if (!includeSet.has(line)) {
        includeSet.add(line);
        includes.push(makeLine(line, blockId, hwId));
      }
    },
    pushDefine: (line, blockId = null, hwId = null) => {
      defines.push(makeLine(line, blockId, hwId));
    },
    pushGlobal: (line, blockId = null, hwId = null) => {
      if (line === '') {
        globals.push(makeLine('', blockId, hwId));
        return;
      }
      if (!globalsSet.has(line)) {
        globalsSet.add(line);
        globals.push(makeLine(line, blockId, hwId));
      }
    },
    pushSetup: (line, blockId = null, hwId = null) => {
      if (line.trim() === 'Wire.begin();') {
        if (wireBegun) return;
        wireBegun = true;
      }
      setupLines.push(makeLine(line, blockId, hwId));
    },
    pushService,
    pushHwLoop: (lines, hwId) => {
      for (const block of splitIntoBlocks(lines)) {
        const [target, seen] = isComment(block[0]) ? [hwCommentLoop, hwCommentSet] : [serviceLoop, serviceSet];
        const text = block.join('\n');
        if (seen.has(text)) continue;
        seen.add(text);
        target.push(...block.map((line) => makeLine(line, null, hwId)));
      }
    },
    pushHint: (arr, text, bid = null) => {
      if (hints) arr.push(makeLine(text, bid));
    }
  };
}
