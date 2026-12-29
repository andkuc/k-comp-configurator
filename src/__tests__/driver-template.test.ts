// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #220: the code a driver brings along reaches the sketch whole. A block of the loop keeps its comments and its braces, and no
// placeholder is left. Checked with every part on every board and with every module of the catalog.
import { describe, expect, it } from 'vitest';
import { boardOf, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString, type SketchProject } from '../core/codegen';
import { createSketchBuffers } from '../core/codegen/types';
import { deriveWorkspace } from '../core/derive-workspace';
import { applyPlannedInstance, planComponentInstance } from '../core/hardware';
import type { CodeProfileId, Design, EditableInstance } from '../types';
import { emptyDesign } from './helpers/design';

const BUDDY = 'tinyarcbuddy';

function sketchOf(boardId: string, over: Partial<Design>, compIds: string[] = []): string | null {
  const active: EditableInstance[] = [];
  const design = { ...emptyDesign(boardId, over), active, nextInst: 1, projectName: '', codeHints: true };
  for (const compId of compIds) {
    const plan = planComponentInstance(design, compId);
    if (plan.blockedReason) return null;
    applyPlannedInstance(design, plan);
  }
  return buildSketchString(design satisfies SketchProject, deriveWorkspace(design));
}

const linesOfLoop = (sketch: string): string[] => sketch.split('void loop() {\n')[1].split('\n}')[0].split('\n');

/** The loop a driver with these lines ends up with, first the code, then the hints. */
function loopOf(...drivers: string[][]): { code: string[]; notes: string[] } {
  const buf = createSketchBuffers(true);
  drivers.forEach((lines, i) => buf.pushHwLoop(lines, `inst_${i}`));
  return { code: buf.serviceLoop.map(({ text }) => text), notes: buf.hwCommentLoop.map(({ text }) => text) };
}

describe('the loop of a driver', () => {
  it('a block keeps the comments inside it, a comment for itself stays a hint', () => {
    const block = ['if (btnClicked(BTN_FIRE)) {', '  // Action on FIRE click', '}'];
    expect(loopOf(['btnUpdate();', '// Buttons:', ...block])).toEqual({ code: ['btnUpdate();', ...block], notes: ['// Buttons:'] });
  });

  it('every block keeps its closing brace, and a block inside another one stays there', () => {
    const lines = ['if (a) {', '  // first', '}', 'if (b) {', '  for (;;) {', '    // inner', '  }', '} else {', '  // second', '}'];
    expect(loopOf(lines)).toEqual({ code: lines, notes: [] });
    expect(loopOf(['if (a) {', '}'], ['if (b) {', '}']).code).toEqual(['if (a) {', '}', 'if (b) {', '}']);
  });

  it('what two modules bring along appears once: a line, a hint and a whole block', () => {
    const lines = ['update();', 'if (a) {', '  // do it', '}', '// hint'];
    expect(loopOf(lines, lines)).toEqual({ code: lines.slice(0, 4), notes: ['// hint'] });
  });

  it.each(['Serial.println("{");', "send('{');", 'send(\'"\'); /* { */', 'update(); // {', 'x = "// \\" {";', "// don't open {"])('%s opens no block', (line) => {
    const { code, notes } = loopOf([line, 'next();', '// hint']);
    expect([code.at(-1), notes.at(-1)]).toEqual(['next();', '// hint']);
  });

  it('a block nobody closes is not lost', () => {
    expect(loopOf(['if (a) {', '  // open']).code).toEqual(['if (a) {', '  // open']);
  });
});

describe('the sketch', () => {
  it.each([[[]], [['timer']]])('TinyArcBuddy with structure patterns %j: the hint for a click stands inside the block', (types) => {
    const codeBlocks = types.map((type, i): Design['codeBlocks'][number] => ({ blockId: `b${i}`, type, config: {} }));
    const loop = linesOfLoop(sketchOf(BUDDY, { onboard: { onboard_buttons: true }, codeBlocks })!);
    const start = loop.indexOf('  if (btnClicked(BTN_FIRE)) {');
    expect(loop.slice(start, start + 3)).toEqual(['  if (btnClicked(BTN_FIRE)) {', '    // Action on FIRE click', '  }']);
  });

  it('the address of the external OLED is in it, also with a second one', () => {
    const [one, two] = [['oled-ssd1306'], ['oled-ssd1306', 'oled-ssd1306']].map((compIds) => sketchOf('kcomp-v2', {}, compIds)!);
    expect(one).toContain('#define OLED_EXT_ADDR 0x3C\n');
    expect(two).toContain('#define OLED_EXT_ADDR_1 0x3C\n');
    expect(two).toMatch(/#define OLED_EXT_ADDR_2 OLED_SSD1306_2_I2C_ADDR\n#define OLED_SSD1306_2_I2C_ADDR 0x3D /);
  });

  const CPP_PROFILES = listBoards().flatMap(({ id }) =>
    getSupportedProfiles(boardOf({ boardId: id })).filter(({ language }) => language === 'cpp').map((profile) => [id, profile.id] as const)
  );

  function* sketchesOf(boardId: string, codeProfile: CodeProfileId): Generator<[name: string, sketch: string]> {
    for (const { id, modeVariants = [] } of boardOf({ boardId }).onboardPeripherals) {
      for (const variant of [undefined, ...modeVariants.map((v) => v.id)]) {
        const onboardVariants: Record<string, string> = variant ? { [id]: variant } : {};
        yield [`${id} ${variant ?? ''}`, sketchOf(boardId, { codeProfile, onboard: { [id]: true }, onboardVariants })!];
      }
    }
    for (const { id } of CATALOG.components) {
      for (const compIds of [[id], [id, id]]) {
        const sketch = sketchOf(boardId, { codeProfile }, compIds);
        if (sketch) yield [compIds.join(' + '), sketch];
      }
    }
  }

  it.each(CPP_PROFILES)('%s, %s: no placeholder is left, and all braces are closed', (boardId, codeProfile) => {
    const wrong: string[] = [];
    let count = 0;
    for (const [name, sketch] of sketchesOf(boardId, codeProfile)) {
      count += 1;
      const code = sketch.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (sketch.includes('{{')) wrong.push(`${name}: ${/.*\{\{.*/.exec(sketch)}`);
      if (code.split('{').length !== code.split('}').length) wrong.push(`${name}: braces`);
    }
    expect(count).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});
