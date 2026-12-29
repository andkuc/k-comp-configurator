// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #211: a project of somebody else cannot do anything in the files the app writes: guides and templates to print, drawings, lists
// for a spreadsheet, KiCad and sketches.
import { beforeAll, describe, expect, it } from 'vitest';
import { boardOf, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { CODE_PROFILES, getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString } from '../core/codegen';
import { commentText } from '../core/codegen/comment-text';
import { deriveWorkspace } from '../core/derive-workspace';
import { PROJECT_FORMAT } from '../core/format/project-format';
import { buildSelfTestSpec, generateMicroPythonSelfTest, generateSelfTestSketch } from '../core/selftest';
import {
  buildShieldManufacturingFiles, computeShieldCopperPours, generatePrintablePaperTemplateHtml, generateShieldBomCsv, generateShieldCplCsv,
  generateShieldKicadPcb, runShieldPreflightCheck, type ComputedCopperPourReport, type PreflightCoachReport
} from '../core/shield';
import { openProject } from '../store/project';
import type { BoardProfile, ProjectDocument, ShieldDocument } from '../types';
import { evilInHtml, evilInSvg, evilMarkup, withTexts } from './helpers/evil-project';
import { fieldsOf, placesOf, withValueAt } from './helpers/format-walk';
import { fullProject } from './helpers/full-project';
import { viaJson } from './helpers/project-file';
import { derive, state } from './helpers/project-state';

let project: ProjectDocument;
let board: BoardProfile;
beforeAll(async () => {
  project = viaJson(await fullProject());
  board = boardOf(project.nodes[0]);
});

const textOf = (data: string | Uint8Array): string => (typeof data === 'string' ? data : new TextDecoder().decode(data));

/** All files made from a Shield: name → text. The copper areas and the check take long and are the same for many Shields here. */
function filesOf(shield: ShieldDocument, projectName: string, known?: { readonly pours: ComputedCopperPourReport; readonly check: PreflightCoachReport }): Array<readonly [name: string, text: string]> {
  const cached = { cachedIslands: known?.pours.islands, cachedPreflight: known?.check };
  return [
    ...buildShieldManufacturingFiles(shield, board, { projectName, ...cached }).files.map(({ path, data }) => [path, textOf(data)] as const),
    ['paper.html', generatePrintablePaperTemplateHtml(shield, board, projectName)],
    ['shield.kicad_pcb', generateShieldKicadPcb(shield, board, known?.pours)]
  ];
}

/** Texts in quotes away, what is left must not come from the project. */
const outsideOfStrings = (kicad: string): string => kicad.replace(/"(?:[^"\\]|\\.)*"/g, '""');

function escapedFrom(name: string, text: string): string[] {
  if (name.endsWith('.html')) return evilInHtml(text);
  if (name.endsWith('.svg')) return evilInSvg(text);
  if (name.endsWith('.kicad_pcb')) return outsideOfStrings(text).includes('evil') ? ['outside of a string'] : [];
  return [];
}

it('the project of these tests uses every field there is', () => {
  const used = new Set(placesOf(PROJECT_FORMAT, project).map(({ field }) => field));
  expect([...fieldsOf(PROJECT_FORMAT).keys()].filter((field) => !used.has(field))).toEqual([]);
});

describe('files made from a Shield', () => {
  it('show markup in any text as text', () => {
    const evil = withTexts(project, evilMarkup);
    const files = filesOf(evil.nodes[0].shield!, evil.name);
    expect(files.flatMap(([name, text]) => escapedFrom(name, text).map((field) => `${name}: ${field}`))).toEqual([]);
    const shown = files.filter(([, text]) => text.includes('evil-mark')).map(([name]) => name.replace(/.*\/|k-comp-v2-|evil-mark-/g, ''));
    expect(shown.length, shown.join()).toBeGreaterThan(5);
    expect(files.filter(([, text]) => /<script/i.test(text)).map(([, text]) => new DOMParser().parseFromString(text, 'text/html').scripts.length)).toEqual([1]);
  });

  it('show it as text where a number or a name should be, should one ever get past the reader', () => {
    const shield = project.nodes[0].shield!;
    const pours = computeShieldCopperPours(shield, board);
    const known = { pours, check: runShieldPreflightCheck(shield, board, { pours }) };
    const tried = new Set<string>();
    const markup = new Set<string>();
    let written = 0;
    for (const { keys, field, value } of placesOf(PROJECT_FORMAT, project)) {
      if (!field.startsWith('nodes[].shield.') || typeof value === 'object' || tried.has(field)) continue;
      tried.add(field);
      const evil = withValueAt(shield, keys.slice(3), evilMarkup(field));
      let files: ReturnType<typeof filesOf> = [];
      try { files = filesOf(evil, 'Station', known); } catch { /* no file at all is fine */ }
      if (files.length) written++;
      for (const [name, text] of files) {
        if (text.includes('evil-mark') && escapedFrom(name, text).length) markup.add(`${field} in ${name}`);
      }
    }
    expect([...markup]).toEqual([]);
    expect(tried.size).toBeGreaterThan(100);
    expect(written, 'most of them still give files').toBeGreaterThan(50);
  }, 30_000);

  it('hold no formula a spreadsheet would work out', () => {
    for (const formula of ['=HYPERLINK("http://x")', '+1+1', '-1+1', '@SUM(1)', 'LED; =1+1', '\t=1+1']) {
      const shield = withTexts(project, () => formula).nodes[0].shield!;
      for (const csv of [generateShieldBomCsv(shield), generateShieldCplCsv(shield)]) {
        const [, ...rows] = csv.split('\n');
        expect(rows.length).toBeGreaterThan(3);
        const cells = rows.flatMap((row) => row.split(/[,;\t]/)).map((cell) => cell.replace(/^"/, '').trim());
        expect(cells.filter((cell) => /^[=+@]|^-(?!\d)|^-\d+\+/.test(cell)), formula).toEqual([]);
      }
    }
    expect(generateShieldBomCsv(withTexts(project, () => '10 kΩ').nodes[0].shield!)).toContain('\n10 kΩ,');
  });
});

describe('sketches', () => {
  /** Ends every kind of comment and text, then calls something. */
  const BREAKOUT = '*/\nevil(13);\n"""\nevil(13)\n\'\'\'\nevil(13)\n"); evil(13); //\\';
  const CPP_TEXT = /\/\*[\s\S]*?\*\/|\/\/(?:\\\r?\n|[^\n])*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
  const PYTHON_TEXT = /"""[\s\S]*?"""|'''[\s\S]*?'''|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
  const codeOf = (sketch: string, isPython: boolean): string => sketch.replace(isPython ? PYTHON_TEXT : CPP_TEXT, ' ');

  it.each(listBoards().map(({ id }) => id))('%s: no text of the project becomes code', async (boardId) => {
    const doc = viaJson(await fullProject(boardId));
    await openProject(withTexts(doc, () => BREAKOUT));
    const profiles = getSupportedProfiles(boardOf(state));
    expect(profiles.length).toBeGreaterThan(0);
    const broken: string[] = [];
    for (const { id } of profiles) {
      const design = { ...state, codeProfile: id };
      const sketch = buildSketchString(design, deriveWorkspace(design));
      expect(sketch, `${id} shows the name of the project`).toContain('evil(13)');
      if (codeOf(sketch, CODE_PROFILES[id].fileExt === '.py').includes('evil(13)')) broken.push(id);
    }
    const { board: selfTestBoard, netlist, dipStates } = derive();
    const spec = buildSelfTestSpec({ board: selfTestBoard, catalog: CATALOG, active: state.active, onboard: state.onboard, dipStates, netlist });
    if (codeOf(generateSelfTestSketch(spec), false).includes('evil(13)')) broken.push('self-test');
    if (codeOf(generateMicroPythonSelfTest(spec), true).includes('evil(13)')) broken.push('self-test in Python');
    expect(broken).toEqual([]);
  });

  it('a text in a comment is one line that ends nothing and hides nothing', () => {
    expect(commentText(' Weather\r\n\tstation \u2028 2 ')).toBe('Weather station 2');
    expect(commentText('a */ b /* c **/ d')).toBe('a * / b / * c ** / d');
    expect(commentText('C:\\temp\\ \\')).toBe('C:\\temp');
    expect(commentText('a\u202Eb\u2066c')).toBe('a b c');
    expect(commentText('Wetterstation 🌧️ – Größe Ω 100 % // #1')).toBe('Wetterstation 🌧️ – Größe Ω 100 % // #1');
  });
});
