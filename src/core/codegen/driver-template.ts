// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The code a driver, a board or a module brings along: picks the template, fills in pins and address, puts it into the sketch
import type { BoardProfile, DriverCodeTemplate, DriverSpec } from '../../types';
import { CPP_PIN_MODE, cppPinValue } from './cpp-scaffold';
import type { SketchModule } from './module-pins';
import { makeLine, type SketchBuffers } from './types';

export function resolveDriverTemplate(
  driver: DriverSpec | null | undefined,
  compId: string,
  variantKey?: string
): DriverCodeTemplate | null {
  const templates = driver?.codeTemplates;
  if (!templates) return null;
  if (variantKey && templates[variantKey]) return templates[variantKey];
  if (templates[compId]) return templates[compId];
  return templates.default ?? null;
}

function resolveVars(text: string, board: BoardProfile, { inst, def, suffix }: SketchModule, servoSlot: number, i2cAddr: string): string {
  let out = text;
  for (const p of def.pins) {
    if (p.codeKey) out = out.replaceAll(`{{PIN_${p.codeKey}}}`, cppPinValue(board, inst, p));
  }
  out = out.replaceAll('{{SUFFIX}}', suffix).replaceAll('{{SERVO_SLOT}}', String(servoSlot));
  return i2cAddr ? out.replaceAll('{{I2C_ADDR}}', i2cAddr) : out;
}

/** The template with the pins and the address of this module, and with a line for each of its optional pins. */
export function fillDriverTemplate(
  template: DriverCodeTemplate,
  driver: DriverSpec | null | undefined,
  board: BoardProfile,
  module: SketchModule,
  servoSlot: number
): DriverCodeTemplate {
  const { inst, def, extras, constBase } = module;
  const { includes, defines = [], globals = [], helpers = [], setup = [], loop = [] } = template;
  const ownAddr = def.i2cAddr && inst.i2cAddrOverride !== def.i2cAddr ? inst.i2cAddrOverride : null;
  const addrMacro = ownAddr ? `${constBase}_I2C_ADDR` : '';
  const fill = (line: string): string => resolveVars(line, board, module, servoSlot, addrMacro || def.i2cAddr || '');

  // A driver whose template has no place for the address takes it as an argument of its init function.
  const init = addrMacro && driver?.api.functions.find((f) => f.phase === 'init' && f.params.some((p) => /addr/i.test(p.name)))?.name;
  const fillSetup = (line: string): string =>
    init && !line.includes('{{I2C_ADDR}}') ? fill(line).replace(`${init}()`, `${init}(${addrMacro})`) : fill(line);

  return {
    includes,
    defines: [
      ...defines.map(fill),
      ...(ownAddr ? [`#define ${addrMacro} ${ownAddr} // Configured via address pin`] : []),
      ...extras.map(({ spec, constName }) => `#define ${constName} ${cppPinValue(board, inst, spec)} // Optional ${spec.id}`)
    ],
    globals: globals.map(fill),
    helpers: helpers.map(fill),
    setup: [
      ...extras.map(({ spec, constName, use }) => `pinMode(${constName}, ${CPP_PIN_MODE[use]}); // ${def.name} optional ${spec.id}`),
      ...setup.map(fillSetup)
    ],
    loop: loop.map(fill)
  };
}

/** Puts each part of a template where it belongs in the sketch. Every line is marked with the hardware it comes from. */
export function pushTemplate(buf: SketchBuffers, template: DriverCodeTemplate, hwId: string): void {
  const { includes = [], defines = [], globals = [], helpers = [], setup = [], loop = [] } = template;
  includes.forEach((line) => buf.pushInclude(line, null, hwId));
  defines.forEach((line) => buf.pushDefine(line, null, hwId));
  globals.forEach((line) => buf.pushGlobal(line, null, hwId));
  helpers.forEach((line) => buf.helpers.push(makeLine(line, null, hwId)));
  setup.forEach((line) => buf.pushSetup(line, null, hwId));
  buf.pushHwLoop(loop, hwId);
}
