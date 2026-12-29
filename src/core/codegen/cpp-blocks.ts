// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Which lines of C++ belong together, because a brace opened in the first one is closed in the last one (#220)

/** Texts and comments. From left to right, so that `"//"` is a text and a quote in a comment opens none. */
const NOT_CODE = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*.*?\*\/|\/\/.*$/g;

export const isComment = (line: string): boolean => line.trim().startsWith('//');

/** How many blocks more than it closes a line opens. */
function openedBy(line: string): number {
  const code = line.replace(NOT_CODE, '');
  return code.split('{').length - code.split('}').length;
}

/** One entry per block, with everything inside it, and one per line outside of a block. */
export function splitIntoBlocks(lines: ReadonlyArray<string>): string[][] {
  const blocks: string[][] = [];
  let depth = 0;
  for (const line of lines) {
    if (depth > 0) blocks[blocks.length - 1].push(line);
    else blocks.push([line]);
    depth = Math.max(0, depth + openedBy(line));
  }
  return blocks;
}
