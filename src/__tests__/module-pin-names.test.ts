// @vitest-environment node
// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// #219: a name in a sketch stands for one thing. A second `#define` or a second assignment replaces the first without a word, and
// the pin behind it is never set up. Checked with every module of the catalog, also in the hints a student only has to uncomment.
import { describe, expect, it } from 'vitest';
import { boardOf, boardSupportsExternalModules, listBoards } from '../boards';
import { CATALOG } from '../catalog';
import { getSupportedProfiles } from '../core/code-profiles';
import { buildSketchString, type SketchProject } from '../core/codegen';
import { emitMicroPythonShieldSignals } from '../core/codegen/shield-emitter';
import type { MicroPythonTargets } from '../core/codegen/types';
import { deriveWorkspace } from '../core/derive-workspace';
import { applyPlannedInstance, getCompDef, getSuitableBoardPins, isFreePin, isOptionalPin, planComponentInstance } from '../core/hardware';
import type { CodeProfileId, CodeProfileMeta, EditableInstance, ShieldLogicalSignal } from '../types';
import { emptyDesign } from './helpers/design';

const ESP = 'esp32-s3-devkit';

/** A design with nothing but these modules, all optional pins wired, or `null` when the board does not take them. */
function designWith(boardId: string, codeProfile: CodeProfileId, compIds: string[]): SketchProject | null {
  const active: EditableInstance[] = [];
  const design = { ...emptyDesign(boardId, { codeProfile }), active, nextInst: 1, projectName: '', codeHints: true };
  for (const compId of compIds) {
    const plan = planComponentInstance(design, compId);
    if (plan.blockedReason) return null;
    applyPlannedInstance(design, plan);
  }
  for (const { compId, instanceId, pinMap } of active) {
    const def = getCompDef(compId)!;
    for (const spec of def.pins.filter((p) => isOptionalPin(p) && !pinMap[p.id])) {
      pinMap[spec.id] = getSuitableBoardPins(design, { spec, def, instanceId }).find(isFreePin)?.id ?? null;
    }
  }
  return design;
}

const sketchText = (design: SketchProject): string => buildSketchString(design, deriveWorkspace(design));
const sketchOf = (codeProfile: CodeProfileId, ...compIds: string[]): string => sketchText(designWith(ESP, codeProfile, compIds)!);

const CPP_TYPE = String.raw`(?:(?:static|const|volatile|unsigned) )*(?:bool|byte|char|int|long|float|double|u?int(?:8|16|32)_t|[A-Z]\w*(?:::\w+)?)`;
const DEFINITIONS = {
  cpp: [/^#define (\w+)/, new RegExp(String.raw`^(?:// )?${CPP_TYPE} (\w+) ?(?:=|;|\()`)],
  python: [/^(?:# )?(?:if [^:]+: )?(\w+) = /]
};

interface Definition {
  name: string;
  line: string;
}

/** Every name a sketch gives to something, also in a line that is a comment so far. */
function definitionsIn(sketch: string, { language }: Pick<CodeProfileMeta, 'language'>): Definition[] {
  return sketch.split('\n').flatMap((text) => {
    const line = text.trim();
    const name = DEFINITIONS[language === 'python' ? 'python' : 'cpp'].map((re) => re.exec(line)?.[1]).find(Boolean);
    return name ? [{ name, line }] : [];
  });
}

const namesIn = (sketch: string, language: CodeProfileMeta['language']): string[] => definitionsIn(sketch, { language }).map(({ name }) => name);
const twiceIn = (names: string[]): string[] => names.filter((name, i) => names.indexOf(name) !== i);

describe('names in a sketch', () => {
  const PROFILES = listBoards()
    .filter(boardSupportsExternalModules)
    .flatMap((board) => getSupportedProfiles(board).map((profile) => ({ boardId: board.id, profile })));

  it.each(PROFILES)('$boardId, $profile.id: none is given twice, whichever module it is, once or twice', ({ boardId, profile }) => {
    const twice: Record<string, string[]> = {};
    for (const { id } of CATALOG.components) {
      for (const compIds of [[id], [id, id]]) {
        const design = designWith(boardId, profile.id, compIds);
        const names = design ? twiceIn(namesIn(sketchText(design), profile.language)) : [];
        if (names.length) twice[compIds.join(' + ')] = names;
      }
    }
    expect(twice).toEqual({});
  });

  // Sketches with a driver take their hints from the driver pack, where two modules may use the same name (#229).
  const WITHOUT_DRIVERS = getSupportedProfiles(boardOf({ boardId: ESP })).filter(({ id }) => id === 'generic-scaffold' || id === 'micropython-esp32');

  it.each(WITHOUT_DRIVERS)('$id: two different modules share a name only for the same thing, like the I2C bus', (profile) => {
    const firstWith = new Map<string, { compId: string; line: string }>();
    const shared: string[] = [];
    for (const { id: compId } of CATALOG.components) {
      const design = designWith(ESP, profile.id, [compId]);
      for (const { name, line } of design ? definitionsIn(sketchText(design), profile) : []) {
        const first = firstWith.get(name);
        if (!first) firstWith.set(name, { compId, line });
        else if (first.line !== line) shared.push(`${name}: ${first.compId}, ${compId}`);
      }
    }
    expect(firstWith.size).toBeGreaterThan(CATALOG.components.length);
    expect(shared).toEqual([]);
  });

  it('MicroPython: every button on the Shield has its own', () => {
    const out: MicroPythonTargets = { machineImports: new Set(), constants: [], hwObjects: [], hwLoopHints: [] };
    const button = (id: string, boardPinId: string): ShieldLogicalSignal => ({ id, label: 'Start', boardPinId, kind: 'digital-input', activeLow: true, estimatedCurrentMa: 1, partIds: [] });
    emitMicroPythonShieldSignals(out, boardOf({ boardId: ESP }), [button('a', 'GPIO4'), button('b', 'GPIO5')]);
    const names = namesIn([...out.constants, ...out.hwObjects, ...out.hwLoopHints].map(({ text }) => text).join('\n'), 'python');
    expect(names).toHaveLength(6);
    expect(twiceIn(names)).toEqual([]);
  });

  it('are found in every kind of line', () => {
    const cpp = ['#define A_PIN 4', 'HX711 scale;', 'EspSoftwareSerial::UART swSerial;', '  // int raw = analogRead(A_PIN);', 'pinMode(A_PIN, INPUT); // B = 1', 'return x;'];
    expect(namesIn(cpp.join('\n'), 'cpp')).toEqual(['A_PIN', 'scale', 'swSerial', 'raw']);
    const python = ['A_PIN = 4', 'x = Pin(A_PIN)', '    # raw = x.read()', '# if u.any(): data = u.read()', 'if x == 1:'];
    expect(namesIn(python.join('\n'), 'python')).toEqual(['A_PIN', 'x', 'raw', 'data']);
  });
});

describe('pins whose names differ in a sign only', () => {
  it('C++: LO+ and LO- of the AD8232 are both set up', () => {
    const sketch = sketchOf('generic-scaffold', 'ad8232');
    for (const name of ['AD8232_LO_PLUS_PIN', 'AD8232_LO_MINUS_PIN']) {
      expect(sketch).toMatch(new RegExp(`^#define ${name} \\d+$`, 'm'));
      expect(sketch).toContain(`pinMode(${name}, INPUT);`);
    }
  });

  it('MicroPython: the same constants, and an object for each', () => {
    const sketch = sketchOf('micropython-esp32', 'ad8232');
    expect(sketch).toContain('ad8232_lo_plus = Pin(AD8232_LO_PLUS_PIN, Pin.IN)');
    expect(sketch).toContain('ad8232_lo_minus = Pin(AD8232_LO_MINUS_PIN, Pin.IN)');
  });

  it('a hyphen between two words stays a separator', () => {
    expect(sketchOf('generic-scaffold', 'sg90-180')).toMatch(/^#define SG90_180_PWM_PIN \d+$/m);
  });
});

describe('the value a hint reads', () => {
  const readIn = (sketch: string): string[] => sketch.match(/\braw_\w+(?= = )/g) ?? [];

  it.each(['generic-scaffold', 'micropython-esp32'] as const)('%s: named after the module, and after the pin when the module has several', (profile) => {
    expect(readIn(sketchOf(profile, 'potentiometer'))).toEqual(['raw_potentiometer']);
    expect(readIn(sketchOf(profile, 'potentiometer', 'potentiometer'))).toEqual(['raw_potentiometer_1', 'raw_potentiometer_2']);
    expect(readIn(sketchOf(profile, 'ad8232'))).toEqual(['raw_ad8232']);
    expect(readIn(sketchOf(profile, 'joystick-2axis'))).toEqual(['raw_joystick_2axis_vrx', 'raw_joystick_2axis_vry']);
  });
});
