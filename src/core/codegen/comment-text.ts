// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Text a person wrote (the name of the project, of a part) for a comment in a sketch (#211)

/**
 * One line that stays inside its comment: a line break would end `// …` and `# …`, a star and a slash would end the block comment,
 * and a backslash at the end would draw the next line of code into the comment. Marks that turn the reading direction go, too:
 * with them a sketch can look different from what the compiler reads.
 */
export function commentText(text: string): string {
  const line = text
    .replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ')
    .replace(/\*(?=\/)/g, '* ')
    .replace(/\/(?=\*)/g, '/ ');
  let end = line.length;
  while (end > 0 && (line[end - 1] === '\\' || line[end - 1] === ' ')) end--;
  return line.slice(0, end).trimStart();
}
