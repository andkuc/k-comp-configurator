// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Eagle-Style Command Line Tokenizer, Coordinate Parser (mm/mil, @dx dy), Autocomplete & History (100% DOM-Free)
import type { IntUm, PointUm, ShieldLayerId } from '../../types';
import { unitToUm, type ShieldUnit } from './grid';

export type ShieldCliCommandId =
  | 'grid'
  | 'layer'
  | 'move'
  | 'rotate'
  | 'name'
  | 'value'
  | 'route'
  | 'ripup'
  | 'via'
  | 'poly'
  | 'wire'
  | 'arc'
  | 'circle'
  | 'text'
  | 'ratsnest'
  | 'drc'
  | 'mark'
  | 'undo'
  | 'redo'
  | 'fit'
  | 'zoom'
  | 'help';

export interface ShieldCliCommandMeta {
  readonly id: ShieldCliCommandId;
  readonly name: string;
  readonly aliases: ReadonlyArray<string>;
  readonly syntax: string;
  readonly summary: string;
}

export const SHIELD_CLI_COMMANDS: ReadonlyArray<ShieldCliCommandMeta> = [
  { id: 'grid', name: 'GRID', aliases: ['gr', 'grid'], syntax: 'GRID [mm|mil|dots|lines|off|<size>|alt <size>|reset]', summary: 'Configure grid unit, pitch, style or alt-grid' },
  { id: 'layer', name: 'LAYER', aliases: ['la', 'lay', 'layer'], syntax: 'LAYER <1|16|20|21|22|top|bot|F.Cu|B.Cu|F.SilkS|B.SilkS|Edge.Cuts>', summary: 'Switch active copper or drawing layer' },
  { id: 'move', name: 'MOVE', aliases: ['m', 'mov', 'move'], syntax: 'MOVE [<refDes> [x y | @dx dy]]', summary: 'Activate Move tool or move a part to absolute/relative coordinates' },
  { id: 'rotate', name: 'ROTATE', aliases: ['ro', 'rot', 'rotate'], syntax: 'ROTATE [[refDes] [deg]]', summary: 'Activate Rotate tool or rotate selected/named part' },
  { id: 'name', name: 'NAME', aliases: ['na', 'nam', 'name'], syntax: 'NAME [<refDes> <newName>]', summary: 'Activate Name tool or rename a part (synced with Circuit)' },
  { id: 'value', name: 'VALUE', aliases: ['val', 'value'], syntax: 'VALUE [<refDes> <newValue>]', summary: 'Activate Value tool or update part value (synced with Circuit)' },
  { id: 'route', name: 'ROUTE', aliases: ['rou', 'route'], syntax: 'ROUTE [[net] <x1 y1> <x2 y2> ...]', summary: 'Activate Route tool or draw 45° copper trace segments' },
  { id: 'ripup', name: 'RIPUP', aliases: ['rip', 'ripup'], syntax: 'RIPUP [@|all|pour|<net>|<x y>]', summary: 'Activate Ripup tool or remove traces/vias/pour' },
  { id: 'via', name: 'VIA', aliases: ['vi', 'via'], syntax: 'VIA [[net] <x y | @dx dy>]', summary: 'Activate Via tool or place a via at coordinates' },
  { id: 'poly', name: 'POLY', aliases: ['p', 'po', 'pol', 'poly', 'polygon'], syntax: 'POLY [<x1 y1> <x2 y2> <x3 y3> ...]', summary: 'Activate Polygon tool or create copper pour / graphic polygon' },
  { id: 'wire', name: 'WIRE', aliases: ['w', 'wi', 'wir', 'wire'], syntax: 'WIRE [<x1 y1> <x2 y2> ...]', summary: 'Activate Wire draw tool or place graphic polyline' },
  { id: 'arc', name: 'ARC', aliases: ['a', 'ar', 'arc'], syntax: 'ARC [<x1 y1> <x2 y2> <x3 y3>]', summary: 'Activate Arc tool or place 3-point graphic arc' },
  { id: 'circle', name: 'CIRCLE', aliases: ['c', 'ci', 'cir', 'circle'], syntax: 'CIRCLE [<cx cy> <r | px py>]', summary: 'Activate Circle tool or place graphic circle' },
  { id: 'text', name: 'TEXT', aliases: ['t', 'te', 'tex', 'text'], syntax: "TEXT ['label' [x y | @dx dy]]", summary: 'Activate Text tool or place vector text' },
  { id: 'ratsnest', name: 'RATSNEST', aliases: ['rat', 'rats', 'ratsnest'], syntax: 'RATSNEST', summary: 'Re-pour copper zones and report open airwires' },
  { id: 'drc', name: 'DRC', aliases: ['drc'], syntax: 'DRC', summary: 'Run ERC/DRC pre-flight check and open Check phase' },
  { id: 'mark', name: 'MARK', aliases: ['ma', 'mar', 'mark'], syntax: 'MARK [<x y | @dx dy> | clear]', summary: 'Set or clear relative coordinate origin (@dx dy)' },
  { id: 'undo', name: 'UNDO', aliases: ['u', 'un', 'und', 'undo'], syntax: 'UNDO', summary: 'Undo last Shield PCB action' },
  { id: 'redo', name: 'REDO', aliases: ['re', 'red', 'redo'], syntax: 'REDO', summary: 'Redo last undone Shield PCB action' },
  { id: 'fit', name: 'FIT', aliases: ['f', 'fit'], syntax: 'FIT', summary: 'Fit entire Shield PCB into viewport' },
  { id: 'zoom', name: 'ZOOM', aliases: ['z', 'zo', 'zoo', 'zoom'], syntax: 'ZOOM [fit|in|out|<x y>]', summary: 'Zoom or pan canvas viewport' },
  { id: 'help', name: 'HELP', aliases: ['?', 'h', 'he', 'hel', 'help'], syntax: 'HELP [command]', summary: 'List available commands or show syntax' }
];

const CMD_BY_ALIAS = new Map<string, ShieldCliCommandMeta>();
for (const cmd of SHIELD_CLI_COMMANDS) {
  CMD_BY_ALIAS.set(cmd.name.toLowerCase(), cmd);
  for (const a of cmd.aliases) CMD_BY_ALIAS.set(a.toLowerCase(), cmd);
}

/** Splits CLI input into tokens, preserving quoted text payloads and treating `()` / `,` outside quotes as delimiters. */
export function tokenizeShieldCliInput(raw: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;

  const flush = (): void => {
    if (cur.length > 0) {
      tokens.push(cur);
      cur = '';
    }
  };

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === '\\' && i + 1 < raw.length && raw[i + 1] === quote) {
        cur += quote;
        i += 1;
      } else if (ch === quote) {
        tokens.push(cur);
        cur = '';
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      flush();
      quote = ch;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '(' || ch === ')' || ch === ',') {
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return tokens;
}

/** Resolves a command token (exact alias or unambiguous prefix) to its command descriptor. */
export function resolveShieldCliCommand(token: string): ShieldCliCommandMeta | null {
  const low = token.trim().toLowerCase();
  if (!low) return null;
  const exact = CMD_BY_ALIAS.get(low);
  if (exact) return exact;
  const matches = SHIELD_CLI_COMMANDS.filter((c) => c.name.toLowerCase().startsWith(low));
  return matches.length === 1 ? matches[0] : null;
}

/** Parses a numeric length with optional `mm` or `mil` unit suffix into integer micrometers. */
export function parseCliLengthUm(token: string, defaultUnit: ShieldUnit): IntUm | null {
  const m = token.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))(mm|mil)?$/i);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const unit: ShieldUnit = m[2] ? (m[2].toLowerCase() === 'mil' ? 'mil' : 'mm') : defaultUnit;
  return unitToUm(num, unit);
}

/** Parses an absolute (`x y`) or relative (`@dx dy`) coordinate pair starting at `startIndex`. */
export function parseCliCoordPair(
  tokens: ReadonlyArray<string>,
  startIndex: number,
  defaultUnit: ShieldUnit,
  originUm: PointUm
): { readonly point: PointUm; readonly nextIndex: number; readonly relative: boolean } | null {
  if (startIndex >= tokens.length) return null;
  let idx = startIndex;
  let relative = false;
  let tx = tokens[idx];

  if (tx === '@') {
    relative = true;
    idx += 1;
    if (idx >= tokens.length) return null;
    tx = tokens[idx];
  } else if (tx.startsWith('@')) {
    relative = true;
    tx = tx.slice(1);
  }
  if (idx + 1 >= tokens.length) return null;
  let ty = tokens[idx + 1];
  if (ty.startsWith('@')) {
    relative = true;
    ty = ty.slice(1);
  }

  let effectiveUnit: ShieldUnit = defaultUnit;
  let nextIndex = idx + 2;
  const hasInlineUnit = /(?:mm|mil)$/i.test(tx) || /(?:mm|mil)$/i.test(ty);
  if (!hasInlineUnit && nextIndex < tokens.length) {
    const maybeUnit = tokens[nextIndex].toLowerCase();
    if (maybeUnit === 'mm' || maybeUnit === 'mil') {
      effectiveUnit = maybeUnit;
      nextIndex += 1;
    }
  }

  const dxUm = parseCliLengthUm(tx, effectiveUnit);
  const dyUm = parseCliLengthUm(ty, effectiveUnit);
  if (dxUm === null || dyUm === null) return null;

  return {
    point: relative
      ? { xUm: Math.round(originUm.xUm + dxUm), yUm: Math.round(originUm.yUm + dyUm) }
      : { xUm: dxUm, yUm: dyUm },
    nextIndex,
    relative
  };
}

/** Parses 1+ consecutive coordinate pairs, chaining relative `@dx dy` offsets from each previous point. */
export function parseCliCoordList(
  tokens: ReadonlyArray<string>,
  startIndex: number,
  defaultUnit: ShieldUnit,
  initialOriginUm: PointUm
): { readonly points: PointUm[]; readonly nextIndex: number } {
  const points: PointUm[] = [];
  let idx = startIndex;
  let origin = initialOriginUm;
  while (idx < tokens.length) {
    const parsed = parseCliCoordPair(tokens, idx, defaultUnit, origin);
    if (!parsed) break;
    points.push(parsed.point);
    origin = parsed.point;
    idx = parsed.nextIndex;
  }
  return { points, nextIndex: idx };
}

/** Resolves Eagle layer numbers (`1`, `16`, `20`, `21`, `22`) or KiCad/friendly names to `ShieldLayerId`. */
export function parseCliLayerToken(token: string): ShieldLayerId | null {
  const low = token.trim().toLowerCase();
  if (low === '1' || low === 'top' || low === 'f.cu' || low === 'fcu' || low === 'topcu') return 'F.Cu';
  if (low === '16' || low === 'bot' || low === 'bottom' || low === 'b.cu' || low === 'bcu' || low === 'botcu') return 'B.Cu';
  if (low === '21' || low === 'tplace' || low === 'tsilk' || low === 'f.silks' || low === 'fsilk' || low === 'fsilks' || low === 'silk') return 'F.SilkS';
  if (low === '22' || low === 'bplace' || low === 'bsilk' || low === 'b.silks' || low === 'bsilks') return 'B.SilkS';
  if (low === '20' || low === 'dim' || low === 'dimension' || low === 'edge' || low === 'edge.cuts' || low === 'edgecuts' || low === 'outline') return 'Edge.Cuts';
  return null;
}

export interface ShieldCliAutocompleteContext {
  readonly availableLayers: ReadonlyArray<ShieldLayerId>;
  readonly partRefDesList: ReadonlyArray<string>;
  readonly netLabels: ReadonlyArray<string>;
}

export interface ShieldCliAutocompleteResult {
  readonly completed: string;
  readonly candidates: ReadonlyArray<string>;
  readonly changed: boolean;
}

function longestCommonPrefix(items: ReadonlyArray<string>): string {
  if (items.length === 0) return '';
  let prefix = items[0];
  for (let i = 1; i < items.length; i++) {
    const cur = items[i];
    let j = 0;
    while (j < prefix.length && j < cur.length && prefix[j].toLowerCase() === cur[j].toLowerCase()) {
      j += 1;
    }
    prefix = prefix.slice(0, j);
    if (!prefix) break;
  }
  return prefix;
}

/** Deterministic Tab-autocomplete for command names, layers, Grid options, placed RefDes & net labels. */
export function completeShieldCliInput(
  rawInput: string,
  ctx: ShieldCliAutocompleteContext
): ShieldCliAutocompleteResult {
  const endsWithSpace = /\s$/.test(rawInput);
  const trimmedStart = rawInput.replace(/^\s+/, '');
  const parts = trimmedStart.length === 0 ? [] : trimmedStart.split(/\s+/);

  // Stage 1: Command name completion
  if (parts.length === 0 || (parts.length === 1 && !endsWithSpace)) {
    const prefix = (parts[0] || '').toLowerCase();
    const matches = SHIELD_CLI_COMMANDS.map((c) => c.name).filter((n) => n.toLowerCase().startsWith(prefix));
    if (matches.length === 0) return { completed: rawInput, candidates: [], changed: false };
    if (matches.length === 1) {
      const next = `${matches[0]} `;
      return { completed: next, candidates: matches, changed: next !== rawInput };
    }
    const lcp = longestCommonPrefix(matches);
    const next = lcp.length > prefix.length ? lcp : rawInput;
    return { completed: next, candidates: matches, changed: next !== rawInput };
  }

  // Stage 2: First argument completion based on resolved command
  const cmd = resolveShieldCliCommand(parts[0]);
  if (!cmd) return { completed: rawInput, candidates: [], changed: false };

  const argIdx = endsWithSpace ? parts.length - 1 : parts.length - 2;
  if (argIdx > 0 && cmd.id !== 'grid') {
    return { completed: rawInput, candidates: [], changed: false };
  }
  const argPrefix = endsWithSpace ? '' : parts[parts.length - 1];
  const basePrefix = endsWithSpace ? rawInput : rawInput.slice(0, rawInput.length - argPrefix.length);

  let pool: string[] = [];
  if (cmd.id === 'grid') {
    pool = ['mm', 'mil', 'dots', 'lines', 'off', 'alt', 'reset'];
  } else if (cmd.id === 'layer') {
    pool = [...ctx.availableLayers, 'top', 'bot'];
  } else if (cmd.id === 'move' || cmd.id === 'rotate' || cmd.id === 'name' || cmd.id === 'value') {
    pool = [...ctx.partRefDesList];
  } else if (cmd.id === 'route' || cmd.id === 'via') {
    pool = [...ctx.netLabels];
  } else if (cmd.id === 'ripup') {
    pool = ['all', 'pour', ...ctx.netLabels];
  } else if (cmd.id === 'zoom') {
    pool = ['fit', 'in', 'out'];
  } else if (cmd.id === 'mark') {
    pool = ['clear'];
  } else if (cmd.id === 'help') {
    pool = SHIELD_CLI_COMMANDS.map((c) => c.name);
  }

  const uniquePool = Array.from(new Set(pool));
  const lowPrefix = argPrefix.toLowerCase();
  const matches = uniquePool.filter((cand) => cand.toLowerCase().startsWith(lowPrefix));
  if (matches.length === 0) return { completed: rawInput, candidates: [], changed: false };
  if (matches.length === 1) {
    const next = `${basePrefix}${matches[0]} `;
    return { completed: next, candidates: matches, changed: next !== rawInput };
  }
  const lcp = longestCommonPrefix(matches);
  const next = lcp.length > argPrefix.length ? `${basePrefix}${lcp}` : rawInput;
  return { completed: next, candidates: matches, changed: next !== rawInput };
}

/** Pure ring-buffer command history controller for Up/Down arrow navigation. */
export class ShieldCliHistory {
  private readonly items: string[] = [];
  private cursor = 0;
  private draft = '';
  private readonly maxEntries: number;

  constructor(maxEntries = 50) {
    this.maxEntries = Math.max(5, maxEntries);
  }

  push(cmdLine: string): void {
    const clean = cmdLine.trim();
    if (!clean) return;
    if (this.items[this.items.length - 1] !== clean) {
      this.items.push(clean);
      if (this.items.length > this.maxEntries) this.items.shift();
    }
    this.cursor = this.items.length;
    this.draft = '';
  }

  prev(currentDraft: string): string | null {
    if (this.items.length === 0) return null;
    if (this.cursor === this.items.length) this.draft = currentDraft;
    if (this.cursor > 0) this.cursor -= 1;
    return this.items[this.cursor];
  }

  next(): string | null {
    if (this.items.length === 0 || this.cursor >= this.items.length) return null;
    this.cursor += 1;
    if (this.cursor === this.items.length) return this.draft;
    return this.items[this.cursor];
  }

  resetNavigation(): void {
    this.cursor = this.items.length;
    this.draft = '';
  }

  getAll(): ReadonlyArray<string> {
    return this.items;
  }
}
