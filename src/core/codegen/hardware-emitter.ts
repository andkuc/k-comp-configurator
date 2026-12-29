// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Headless Onboard & External Hardware Initialization Emitter (Zero Global State)
import { getActiveOnboardVariant } from '../../boards';
import { getDriverById, getDriverForComponent, getDriverPackForProfile } from '../../catalog';
import { getDriverCompat, hasNoDriverYet } from '../code-profiles';
import type { DriverCodeTemplate, DriverSpec } from '../../types';
import { buildModuleScaffold } from './cpp-scaffold';
import { fillDriverTemplate, pushTemplate, resolveDriverTemplate } from './driver-template';
import { listSketchModules } from './module-pins';
import { makeLine, type SketchBuffers, type SketchContext } from './types';

export function emitHardwareInit(buf: SketchBuffers, ctx: SketchContext): void {
  const { board, hardware, activeProfile, useBoardDriverPack, hints, isOnboardActive } = ctx;
  const activeOnboards = hardware.onboardDefs;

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
        buf.pushHwLoop([`// Timing: ${lc.updateFn} requires <= ${lc.maxPeriodMs} ms loop cadence${delayNote}`], hwId);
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
    pushTemplate(buf, resolveDriverTemplate(obDriver, ob.id, activeVariant?.id) || activeVariant?.code || ob.code || {}, ob.id);
    applyDriverLoopContract(ob.id, ob.id);
  }

  // On pin-mux boards (e.g. ESP32-S3), emit explicit I2C bus pin defines & Wire.begin(SDA, SCL) if any I2C device is connected
  const hasAnyI2c = hardware.active.some((i) => hardware.componentDefs.get(i.compId)?.interface === 'I2C');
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
  const motorShieldCount = hardware.activeCountsByCompId.get('tb6612fng') ?? 0;
  let motorEmitted = false;

  for (const module of listSketchModules(hardware)) {
    const { inst, def } = module;
    const activeDriver = getDriverForComponent(inst.compId, activeProfile, board.mcu, board.defaultDriverPackId);
    const isServo = inst.compId === 'sg90-180' || inst.compId === 'sg90-360' || inst.compId === 'hcsr04-sg90';
    const thisServoSlot = isServo ? servoSlotIdx++ : 0;
    const hwId = inst.instanceId;

    // Non-board-driver CodeProfile resolution ('generic-scaffold' or 'kcomp-portable' with auto-fallback for avr-only drivers).
    // A module without a driver keeps the note of its own module.json in every profile.
    if (!useBoardDriverPack && !hasNoDriverYet(def.id)) {
      const compat = getDriverCompat(def.id, board, activeProfile);
      const usePortableKcomp = activeProfile === 'kcomp-portable' && compat !== 'avr-only' && compat !== 'unsupported';
      if (!usePortableKcomp) {
        if (activeProfile === 'kcomp-portable' && compat === 'avr-only') {
          buf.pushGlobal(
            `// NOTE: ${def.name} K-Comp header is ATmega328P-only — using ${board.shortName} pin/bus scaffold`,
            null,
            hwId
          );
        }
        pushTemplate(buf, buildModuleScaffold(board, module, hardware.uartAssignments[hwId]), hwId);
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
      const fallbackDual = Array.isArray(fallbackCode.setupDual) ? (fallbackCode.setupDual as string[]) : null;
      const stLines: ReadonlyArray<string> = motorTpl
        ? (motorTpl.setup || [])
        : (motorShieldCount >= 2 && fallbackDual ? fallbackDual : fallbackCode.setup || []);
      const customMotorAddr =
        motorShieldCount === 1 && inst.i2cAddrOverride && inst.i2cAddrOverride !== def.i2cAddr
          ? inst.i2cAddrOverride
          : null;
      const setup = customMotorAddr ? stLines.map((line) => line.replaceAll('0x30', customMotorAddr)) : stLines;
      pushTemplate(buf, { ...(motorTpl || fallbackCode), setup }, hwId);
      applyDriverLoopContract(inst.compId, hwId);
      continue;
    }

    if (inst.compId === 'dc-motor' && motorShieldCount > 0) continue;

    const template: DriverCodeTemplate = resolveDriverTemplate(activeDriver, inst.compId) || def.code || {};

    // Defense-in-depth: never emit silent broken duplicate init*() calls when an active DriverPack
    // limits this driver to fewer instances (e.g. singleton loaded from saved file or after profile switch).
    const driverMax = activeDriver?.cardinality.maxInstances ?? null;
    if (activeDriver && driverMax !== null && module.nr > driverMax) {
      buf.pushGlobal(
        `#error "${activeProfile}: ${def.name} driver (${activeDriver.entrypoint}) supports at most ${driverMax} instance(s) (${activeDriver.cardinality.multiInstanceMode}) — remove extra instances or switch code profile."`,
        null,
        hwId
      );
      continue;
    }

    pushTemplate(buf, fillDriverTemplate(template, activeDriver, board, module, thisServoSlot), hwId);
    applyDriverLoopContract(inst.compId, hwId);
  }
}
