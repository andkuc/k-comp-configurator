// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Headless Onboard & External Hardware Initialization Emitter (Zero Global State)
import { getActiveOnboardVariant } from '../../boards';
import { getDriverById, getDriverForComponent, getDriverPackForProfile } from '../../catalog';
import { buildGenericScaffoldForComponent, getDriverCompat } from '../code-profiles';
import type {
  ActiveComponentInstance,
  BoardProfile,
  ComponentDef,
  DriverCodeTemplate,
  DriverSpec,
  OnboardCodeSnippet
} from '../../types';
import { makeLine, type SketchBuffers, type SketchContext } from './types';

function resolveDriverTemplate(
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

function resolveVars(
  str: string,
  board: BoardProfile,
  inst: ActiveComponentInstance,
  def: ComponentDef,
  suffixStr: string,
  servoSlot: number,
  i2cAddrToken = ''
): string {
  let out = str;
  for (const p of def.pins) {
    if (!p.codeKey) continue;
    const bpId = inst.pinMap[p.id];
    const pinVal = bpId && board.pins[bpId] ? board.pins[bpId].pinNum || bpId : bpId;
    out = out.replaceAll(`{{PIN_${p.codeKey}}}`, pinVal || '/* unassigned */');
  }
  out = out.replaceAll('{{SUFFIX}}', suffixStr);
  out = out.replaceAll('{{SERVO_SLOT}}', String(servoSlot));
  if (i2cAddrToken) {
    out = out.replaceAll('{{I2C_ADDR}}', i2cAddrToken);
  }
  return out;
}

export function emitHardwareInit(buf: SketchBuffers, ctx: SketchContext): void {
  const { board, hardware, activeProfile, useBoardDriverPack, hints, isOnboardActive } = ctx;
  const activeOnboards = hardware.onboardDefs;
  const getCompDef = (compId: string): ComponentDef | undefined => hardware.componentDefs.get(compId);
  const countActiveByCompId = (compId: string): number => hardware.activeCountsByCompId.get(compId) || 0;

  const applyDriverLoopContract = (compId: string, hwId: string): void => {
    const drv = getDriverForComponent(compId, activeProfile, board.mcu, board.defaultDriverPackId);
    if (!drv) return;
    const lc = drv.loopContract;
    if (lc.required && lc.updateFn) {
      const fnStem = lc.updateFn.replace(/\([\s\S]*$/, '').trim();
      const callStmt = lc.updateFn.endsWith(';') ? lc.updateFn : `${lc.updateFn};`;
      const alreadyCalled = fnStem.length > 0 && buf.serviceLoop.some((l) => l.text.includes(`${fnStem}(`));
      if (!alreadyCalled) {
        buf.pushService(callStmt, null, hwId);
      }
      if (hints && lc.maxPeriodMs) {
        const delayNote = lc.delaySensitive ? ' (avoid blocking delay())' : '';
        buf.pushHwLoop(`// Timing: ${lc.updateFn} requires <= ${lc.maxPeriodMs} ms loop cadence${delayNote}`, null, hwId);
      }
    }
  };

  // 1. Onboard hardware initialization (DriverPack.codeTemplates first, BoardProfile fallback for non-pack onboards)
  const activePack = getDriverPackForProfile(activeProfile, board.mcu, board.defaultDriverPackId);
  for (const ob of activeOnboards) {
    if (!isOnboardActive(ob.id)) continue;
    const activeVariant = getActiveOnboardVariant(ob, hardware.onboardVariants);
    let obDriver: DriverSpec | null = null;
    if (activePack) {
      const desiredDriverId = activeVariant?.driverId || ob.driverId;
      if (desiredDriverId) {
        obDriver = getDriverById(desiredDriverId, activePack.packId);
      }
      if (!obDriver) {
        obDriver = getDriverForComponent(ob.id, activeProfile, board.mcu, board.defaultDriverPackId);
      }
    }
    const packTpl = resolveDriverTemplate(obDriver, ob.id, activeVariant?.id);
    const fallbackTpl: OnboardCodeSnippet = (activeVariant?.code || ob.code) || {};
    const tpl: DriverCodeTemplate = packTpl || fallbackTpl;

    (tpl.includes || []).forEach((i) => buf.pushInclude(i, null, ob.id));
    (tpl.defines || []).forEach((d) => buf.pushDefine(d, null, ob.id));
    (tpl.globals || []).forEach((g) => buf.pushGlobal(g, null, ob.id));
    (tpl.helpers || []).forEach((h) => buf.helpers.push(makeLine(h, null, ob.id)));
    (tpl.setup || []).forEach((s) => buf.pushSetup(s, null, ob.id));
    (tpl.loop || []).forEach((l) => buf.pushHwLoop(l, null, ob.id));
    applyDriverLoopContract(ob.id, ob.id);
  }

  // On pin-mux boards (e.g. ESP32-S3), emit explicit I2C bus pin defines & Wire.begin(SDA, SCL) if any I2C device is connected
  const hasAnyI2c = hardware.active.some((i) => getCompDef(i.compId)?.interface === 'I2C');
  if (board.capabilities.hasPinMux && hasAnyI2c && board.defaultI2cPins) {
    const sdaPin = board.pins[board.defaultI2cPins.sda]?.pinNum || board.defaultI2cPins.sda;
    const sclPin = board.pins[board.defaultI2cPins.scl]?.pinNum || board.defaultI2cPins.scl;
    buf.pushInclude('#include <Wire.h>');
    buf.pushDefine(`#define I2C_SDA_PIN ${sdaPin}`);
    buf.pushDefine(`#define I2C_SCL_PIN ${sclPin}`);
    buf.markWireBegun();
    buf.setupLines.push(makeLine('Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN);'));
  }

  // 2. External modules initialization
  let servoSlotIdx = 0;
  const motorShieldCount = countActiveByCompId('tb6612fng');
  const hasRfTx = hardware.active.some((i) => i.compId === 'rf433-tx');
  const hasRfRx = hardware.active.some((i) => i.compId === 'rf433-rx');
  const combinedRf433 = hasRfTx && hasRfRx;
  let motorEmitted = false;
  let rfCombinedEmitted = false;
  const seenCounts: Record<string, number> = {};
  const uartAssigns = hardware.uartAssignments;

  for (const inst of hardware.active) {
    const def = getCompDef(inst.compId);
    if (!def) continue;
    const activeDriver = getDriverForComponent(inst.compId, activeProfile, board.mcu, board.defaultDriverPackId);
    seenCounts[inst.compId] = (seenCounts[inst.compId] || 0) + 1;
    const suffixStr = countActiveByCompId(inst.compId) > 1 ? `_${seenCounts[inst.compId]}` : '';
    const isServo = inst.compId === 'sg90-180' || inst.compId === 'sg90-360' || inst.compId === 'hcsr04-sg90';
    const thisServoSlot = isServo ? servoSlotIdx++ : 0;
    const hwId = inst.instanceId;

    // Non-board-driver CodeProfile resolution ('generic-scaffold' or 'kcomp-portable' with auto-fallback for avr-only drivers)
    if (!useBoardDriverPack) {
      const compat = getDriverCompat(def.id, board, activeProfile);
      const usePortableKcomp = activeProfile === 'kcomp-portable' && compat !== 'avr-only' && compat !== 'unsupported';
      if (!usePortableKcomp) {
        const gen = buildGenericScaffoldForComponent(def, inst, board, suffixStr, uartAssigns[inst.instanceId] || null);
        if (activeProfile === 'kcomp-portable' && compat === 'avr-only') {
          buf.pushGlobal(
            `// NOTE: ${def.name} K-Comp header is ATmega328P-only — using ${board.shortName} pin/bus scaffold`,
            null,
            hwId
          );
        }
        gen.includes.forEach((i) => buf.pushInclude(i, null, hwId));
        gen.defines.forEach((d) => buf.pushDefine(d, null, hwId));
        gen.globals.forEach((g) => buf.pushGlobal(g, null, hwId));
        gen.setup.forEach((s) => buf.pushSetup(s, null, hwId));
        gen.loop.forEach((l) => buf.pushHwLoop(l, null, hwId));
        continue;
      }
      if (compat === 'portable-untested') {
        buf.pushGlobal(`// BETA: ${def.name} K-Comp C-API header not yet verified on ${board.shortName}`, null, hwId);
      }
    }

    if (inst.compId === 'tb6612fng') {
      if (motorEmitted) continue;
      motorEmitted = true;
      const motorTpl = resolveDriverTemplate(activeDriver, inst.compId, motorShieldCount >= 2 ? 'dual' : undefined);
      const fallbackCode = def.code || {};
      const c: DriverCodeTemplate = motorTpl || fallbackCode;
      (c.includes || []).forEach((i) => buf.pushInclude(i, null, hwId));
      (c.defines || []).forEach((d) => buf.pushDefine(d, null, hwId));
      (c.globals || []).forEach((g) => buf.pushGlobal(g, null, hwId));
      (c.helpers || []).forEach((h) => buf.helpers.push(makeLine(h, null, hwId)));
      const fallbackDual = Array.isArray(fallbackCode.setupDual) ? (fallbackCode.setupDual as string[]) : null;
      const stLines: ReadonlyArray<string> = motorTpl
        ? (motorTpl.setup || [])
        : (motorShieldCount >= 2 && fallbackDual ? fallbackDual : fallbackCode.setup || []);
      const customMotorAddr =
        motorShieldCount === 1 && inst.i2cAddrOverride && inst.i2cAddrOverride !== def.i2cAddr
          ? inst.i2cAddrOverride
          : null;
      stLines.forEach((s) => {
        const line = customMotorAddr ? s.replaceAll('0x30', customMotorAddr) : s;
        buf.pushSetup(line, null, hwId);
      });
      (c.loop || []).forEach((l) => buf.pushHwLoop(l, null, hwId));
      applyDriverLoopContract(inst.compId, hwId);
      continue;
    }

    if (inst.compId === 'dc-motor' && motorShieldCount > 0) continue;

    const c: DriverCodeTemplate = resolveDriverTemplate(activeDriver, inst.compId) || def.code || {};

    if (combinedRf433 && (inst.compId === 'rf433-tx' || inst.compId === 'rf433-rx')) {
      (c.includes || []).forEach((i) => buf.pushInclude(i, null, hwId));
      (c.defines || []).forEach((d) => buf.pushDefine(resolveVars(d, board, inst, def, suffixStr, thisServoSlot), null, hwId));
      if (!rfCombinedEmitted) {
        rfCombinedEmitted = true;
        buf.pushGlobal('RH_ASK rfDriver(2000, RF433_RX_PIN, RF433_TX_PIN, 0);', null, hwId);
        buf.pushSetup('if (!rfDriver.init()) {', null, hwId);
        buf.pushSetup('  Serial.println(F("CRITICAL ERROR: 433MHz RF driver init failed! Check wiring."));', null, hwId);
        buf.pushSetup('  while (1);', null, hwId);
        buf.pushSetup('}', null, hwId);
        buf.pushHwLoop('// rfDriver.send((uint8_t*)msg, strlen(msg)); rfDriver.waitPacketSent();', null, hwId);
        buf.pushHwLoop(
          '// uint8_t buf[12]; uint8_t len = sizeof(buf); if (rfDriver.recv(buf, &len)) { /* handle */ }',
          null,
          hwId
        );
      }
      continue;
    }

    (c.includes || []).forEach((i) => buf.pushInclude(i, null, hwId));

    // Defense-in-depth: never emit silent broken duplicate init*() calls when an active DriverPack
    // limits this driver to fewer instances (e.g. singleton loaded from saved file or after profile switch).
    const driverMax = activeDriver?.cardinality.maxInstances ?? null;
    if (activeDriver && driverMax !== null && seenCounts[inst.compId] > driverMax) {
      buf.pushGlobal(
        `#error "${activeProfile}: ${def.name} driver (${activeDriver.entrypoint}) supports at most ${driverMax} instance(s) (${activeDriver.cardinality.multiInstanceMode}) — remove extra instances or switch code profile."`,
        null,
        hwId
      );
      continue;
    }

    (c.defines || []).forEach((d) => buf.pushDefine(resolveVars(d, board, inst, def, suffixStr, thisServoSlot), null, hwId));
    let i2cAddrMacro = '';
    if (inst.i2cAddrOverride && def.i2cAddr && inst.i2cAddrOverride !== def.i2cAddr) {
      const mBase = def.id.toUpperCase().replace(/[^A-Z0-9]+/g, '_') + suffixStr;
      i2cAddrMacro = `${mBase}_I2C_ADDR`;
      buf.pushDefine(`#define ${i2cAddrMacro} ${inst.i2cAddrOverride} // Configured via address pin`, null, hwId);
    }
    const i2cAddrToken = i2cAddrMacro || def.i2cAddr || '';
    for (const optPin of def.pins) {
      if (optPin.tier !== 'optional') continue;
      const bpId = inst.pinMap[optPin.id];
      if (!bpId) continue;
      const pinVal = board.pins[bpId]?.pinNum || bpId;
      const mBase = def.id.toUpperCase().replace(/[^A-Z0-9]+/g, '_') + suffixStr;
      const pMacro = `${mBase}_${optPin.id.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_PIN`;
      buf.pushDefine(`#define ${pMacro} ${pinVal} // Optional ${optPin.id}`, null, hwId);
      const isOut = optPin.id === 'LED' || optPin.id === 'SET' || optPin.id === 'SDN' || optPin.role === 'PWM';
      buf.pushSetup(
        `pinMode(${pMacro}, ${isOut ? 'OUTPUT' : optPin.role === 'INT' ? 'INPUT_PULLUP' : 'INPUT'}); // ${def.name} optional ${optPin.id}`,
        null,
        hwId
      );
    }
    (c.globals || []).forEach((g) => buf.pushGlobal(resolveVars(g, board, inst, def, suffixStr, thisServoSlot, i2cAddrToken), null, hwId));
    (c.helpers || []).forEach((h) => buf.helpers.push(makeLine(resolveVars(h, board, inst, def, suffixStr, thisServoSlot, i2cAddrToken), null, hwId)));
    const initAddrFn = i2cAddrMacro
      ? activeDriver?.api.functions.find((f) => f.phase === 'init' && f.params.some((p) => /addr/i.test(p.name)))
      : null;
    (c.setup || []).forEach((s) => {
      let line = resolveVars(s, board, inst, def, suffixStr, thisServoSlot, i2cAddrToken);
      if (i2cAddrMacro && initAddrFn && !s.includes('{{I2C_ADDR}}')) {
        line = line.replace(`${initAddrFn.name}()`, `${initAddrFn.name}(${i2cAddrMacro})`);
      }
      buf.pushSetup(line, null, hwId);
    });
    (c.loop || []).forEach((l) => buf.pushHwLoop(resolveVars(l, board, inst, def, suffixStr, thisServoSlot, i2cAddrToken), null, hwId));
    applyDriverLoopContract(inst.compId, hwId);
  }
}
