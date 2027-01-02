// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The description of a library function: names, constants, pins, types and numbers in it look like in the code window.
import { highlightCppCode } from '../core/codegen';
import { html, type Html } from '../core/html';

/** What can be code in a sentence, in the order it is tried. */
const PIECES = {
  text: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/,
  call: /\b[a-zA-Z_][a-zA-Z0-9_]*\([^()]*\)/,
  header: /\b[a-zA-Z0-9_]+\.h\b/,
  number: /\b0x[0-9a-fA-F]+\b/,
  constant: /\b(?:[A-Z][A-Z0-9]*_[A-Z0-9_]+(?:\.\.\.|…)?|PROGMEM|HIGH|LOW|OFF|ON)(?![a-zA-Z0-9_])/,
  pin: /(?:~D(?:3|5|6|9|10|11)|\bD(?:1[0-3]|[0-9])|\bA[0-5]|\bS1-[1-8]|\bVIN[+\-−]|\bLO[+\-−]|\b(?:GND|VCC|SDA|SCL|SCK|DT|RX|TX))(?![a-zA-Z0-9_])/,
  field: /\.[a-zA-Z_][a-zA-Z0-9_]*/,
  keyword: /\b(?:true|false|void|bool|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|float_t|float|double|char|byte|long|int|uint|ulong)\b/,
  type: /\b(?:BMI160Data|GPSData|GPSCardinal|AS7343Data|GY302Mode|joystickState|GridRenderCallback|GridCursorCallback|[A-Za-z][A-Za-z0-9_]*_t)\b/,
  name: /\b[a-zA-Z_][a-zA-Z0-9_]*\b/
} as const;
type Piece = keyof typeof PIECES;
const KINDS = Object.keys(PIECES) as Piece[];
const ANY_PIECE = new RegExp(KINDS.map((kind) => `(?<${kind}>${PIECES[kind].source})`).join('|'), 'g');

/** A call is code of its own, with a color for each part. A name has one only if it is known. */
const COLORS: Readonly<Record<Exclude<Piece, 'call' | 'name'>, string>> = {
  text: 'tok-str', header: 'tok-hdr', number: 'tok-num', constant: 'tok-const', pin: 'tok-pin', field: 'tok-var', keyword: 'tok-kw', type: 'tok-type'
};

/** Names of parameters that are words of a sentence, too. They count as code only where the text explains them. */
const EVERYDAY_WORDS = new Set([
  'x', 'y', 'w', 'h', 'r', 'c', 'k', 'id', 'pin', 'mode', 'speed', 'state', 'time', 'data',
  'text', 'value', 'color', 'size', 'start', 'final', 'enable', 'enabled', 'invert', 'dim',
  'angle', 'ratio', 'slot', 'hours', 'type', 'row', 'col', 'rows', 'cols', 'array', 'buffer',
  'length', 'notes', 'durations', 'duration', 'intensity', 'samples', 'address', 'buttons',
  'wheel', 'cycles', 'trim', 'percent', 'bitmap', 'callback', 'valid', 'clear', 'signal'
]);

interface KnownNames {
  /** Parameters of the function and struct fields of the library. */
  readonly variables: ReadonlySet<string>;
  readonly macros: ReadonlySet<string>;
}

/** A piece and the text on both sides of it. */
interface Place { readonly raw: string; readonly before: string; readonly after: string }

function paramNames(sig: string): string[] {
  const params = /\(([^)]*)\)/.exec(sig)?.[1] ?? '';
  return params.split(',').flatMap((param) => {
    const name = param.replace(/=[\s\S]*$/, '').replace(/\[[\s\S]*\]$/, '').trim().split(/[\s*&]+/).filter(Boolean).pop() ?? '';
    return name !== 'void' && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) && !/^[A-Z][A-Z0-9_]{2,}$/.test(name) ? [name] : [];
  });
}

/** "ON" and "OFF" are constants only in brackets, in a list and after a DIP switch: "(ON)", "ON/OFF", "S1-4 OFF". */
const isConstant = ({ raw, before, after }: Place): boolean =>
  (raw !== 'ON' && raw !== 'OFF') || /[(/:-]\s*$/.test(before) || /^\s*[)/]/.test(after) || /S1-\d\s+$/.test(before);

/** Where a text explains an everyday word: "• speed:", "• x, y:", "with speed", "(valid, latitude, …)". */
function isExplained({ raw, before, after }: Place): boolean {
  if (/(?:•|,|\/|\()\s*$/.test(before) && /^\s*(?::|,|\/|\)|is\b|ist\b|është\b)/.test(after)) return true;
  if (raw.length === 1) return false;
  return /\b(?:um|von|for|with|mit|over|über|mbi|into|in|aus|from|under|unter|bei|at|te|als|set|sets)\s+$/.test(before)
    || (/\([^)]*$/.test(before) && /^[,)]/.test(after.trim()));
}

/** `cellW`, `time_ms`, `x0`: nobody writes a word like that. */
const isWrittenLikeCode = (name: string): boolean => /^(?:[xy][0-2]|[a-z]+[A-Z][a-zA-Z0-9]*|[a-z][a-z0-9]*_[a-z0-9_]+)$/.test(name);

function colorOfName(place: Place, known: KnownNames): string | null {
  const { raw } = place;
  if (known.macros.has(raw)) return 'tok-const';
  if (isWrittenLikeCode(raw)) return 'tok-var';
  if (!known.variables.has(raw)) return null;
  return !EVERYDAY_WORDS.has(raw) || isExplained(place) ? 'tok-var' : null;
}

function colorOf(kind: Exclude<Piece, 'call'>, place: Place, known: KnownNames): string | null {
  if (kind === 'name') return colorOfName(place, known);
  if (kind === 'constant' && !isConstant(place)) return null;
  if (kind === 'field' && /[a-zA-Z0-9_]$/.test(place.before)) return null;
  return COLORS[kind];
}

function pieceHtml(kind: Piece, place: Place, known: KnownNames): Html | string {
  if (kind === 'call') return html`<code class="api-inline-code">${highlightCppCode(place.raw)}</code>`;
  const color = colorOf(kind, place, known);
  return color ? html`<code class="api-inline-code ${color}">${place.raw}</code>` : place.raw;
}

/** `sig` is the function the text is about, `library` what else has a name there. */
export function formatApiDescription(text: string, sig: string, library: { fields?: ReadonlyArray<string>; macros?: ReadonlyArray<string> } = {}): Html {
  const known: KnownNames = { variables: new Set([...paramNames(sig), ...(library.fields ?? [])]), macros: new Set(library.macros) };
  const parts: Array<Html | string> = [];
  let end = 0;
  for (const match of text.matchAll(ANY_PIECE)) {
    const [raw] = match;
    const kind = KINDS.find((k) => match.groups?.[k] !== undefined)!;
    parts.push(text.slice(end, match.index));
    end = match.index + raw.length;
    parts.push(pieceHtml(kind, { raw, before: text.slice(Math.max(0, match.index - 14), match.index), after: text.slice(end, end + 10) }, known));
  }
  return html`${parts}${text.slice(end)}`;
}
