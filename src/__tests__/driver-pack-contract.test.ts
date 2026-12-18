// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Driver-Pack v3 (kcomp-driver-pack/3) Cross-Repo Contract & Multi-Pack Proof Test Suite
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BOARDS, ESP32_S3_DEVKIT_BOARD, KCOMP_V2_BOARD, getActiveOnboardVariant, listAllPresets, registerBoardL10n, setActiveBoard } from '../boards';
import {
  CATALOG,
  KCOMP_AVR_V2_PACK,
  getCachedPhysicsGuide,
  getDriverForComponent,
  getDriverPackForProfile,
  getLocalizedDriverEntry,
  isDriverPackL10nLoaded,
  loadDriverPackL10n,
  registerDriverPack,
  resetDriverPackRegistry,
  resolveDriverPdfLink,
  validateDriverPackCore,
  validateDriverPackL10n
} from '../catalog';
import { buildSketchModel } from '../core/codegen';
import { getDriverCompat } from '../core/code-profiles';
import {
  addComponent,
  canAddComponent,
  computeCriticalWarnings,
  computeDipStates,
  computeSramBreakdown,
  evaluateConstraintRules,
  driverCardinalityRule,
  driverLoopCadenceRule,
  driverResourcesRule,
  getEffectiveMaxPerDesign,
  reassignComponentPin
} from '../core/hardware';
import { state, getActiveOnboardDefs } from '../core/state';
import {
  initI18n,
  registerLocale,
  setLocale,
  tComp,
  tCompInfo,
  tDipName,
  tOnboard,
  tPreset
} from '../i18n';
import {
  DRIVER_PACK_CORE_SCHEMA,
  DRIVER_PACK_L10N_SCHEMA,
  type DriverPackCore,
  type DriverPackL10n
} from '../types';

const SCHEMAS_DIR = resolve(process.cwd(), 'docs/schemas');

const KCOMP_AVR_V2_PILOT_CORE: DriverPackCore = {
  schema: DRIVER_PACK_CORE_SCHEMA,
  packId: 'kcomp-avr-v2',
  packVersion: '2.1.0',
  codeProfileId: 'kcomp-avr',
  language: 'c',
  ecosystem: 'K-Comp',
  license: 'MIT',
  sourceRepo: 'https://github.com/andkuc/k-comp-next',
  sourceRef: 'pilot-v3',
  locales: ['en', 'de', 'sq'],
  supportedMcus: ['atmega328p', 'esp32s3'],
  drivers: [
    {
      driverId: 'bmp280',
      library: 'kcomp_bmp280',
      entrypoint: 'kcomp_bmp280.h',
      domainCode: '02',
      componentIds: ['bmp280'],
      targets: ['atmega328p', 'esp32s3'],
      compatByMcu: { atmega328p: 'verified', esp32s3: 'portable-untested' },
      cardinality: {
        maxInstances: 1,
        multiInstanceMode: 'singleton',
        reasonCode: 'static_calibration_globals'
      },
      sramBytes: { default: 140 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: {
        required: false,
        blocking: false,
        delaySensitive: false
      },
      depends: [],
      api: {
        macros: ['BMP280_I2C_ADDR_PRIMARY', 'BMP280_I2C_ADDR_ALT'],
        functions: [
          {
            name: 'initBMP280',
            sig: 'bool initBMP280(uint8_t address = BMP280_I2C_ADDR_PRIMARY)',
            call: 'if (!initBMP280()) { while (1); }',
            phase: 'init',
            returns: 'bool',
            params: [{ name: 'address', type: 'uint8_t', defaultValue: 'BMP280_I2C_ADDR_PRIMARY', optional: true }]
          },
          {
            name: 'getBMP280Temperature',
            sig: 'float getBMP280Temperature()',
            call: 'float tempC = getBMP280Temperature();',
            phase: 'read',
            returns: 'float',
            params: []
          },
          {
            name: 'getBMP280Pressure',
            sig: 'float getBMP280Pressure()',
            call: 'float pa = getBMP280Pressure();',
            phase: 'read',
            returns: 'float',
            params: []
          }
        ]
      },
      codeTemplates: {
        default: {
          includes: ['#include <kcomp_bmp280.h>'],
          setup: ['if (!initBMP280()) { while (1); }'],
          loop: ['// float tempC = getBMP280Temperature();']
        }
      },
      docRef: { slug: 'bmp280', pdfPath: 'docs/ModuleDocumentation/bmp280.pdf' }
    },
    {
      driverId: 'ds18b20',
      library: 'kcomp_ds18b20',
      entrypoint: 'kcomp_ds18b20.h',
      domainCode: '03',
      componentIds: ['ds18b20'],
      targets: ['atmega328p', 'esp32s3'],
      compatByMcu: { atmega328p: 'verified', esp32s3: 'portable-untested' },
      cardinality: {
        maxInstances: 1,
        multiInstanceMode: 'singleton',
        reasonCode: 'single_bus_static_instance'
      },
      sramBytes: { default: 84 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [{ pinId: 'DATA', requiredCapabilities: ['DIGITAL'] }],
      loopContract: {
        required: false,
        blocking: true,
        maxBlockingMs: 750,
        delaySensitive: false
      },
      depends: [],
      api: {
        functions: [
          {
            name: 'initDS18B20',
            sig: 'bool initDS18B20(uint8_t pin)',
            call: 'initDS18B20(DS18B20_DATA_PIN);',
            phase: 'init',
            returns: 'bool',
            params: [{ name: 'pin', type: 'uint8_t' }]
          },
          {
            name: 'getDS18B20Temperature',
            sig: 'float getDS18B20Temperature()',
            call: 'float tempC = getDS18B20Temperature();',
            phase: 'read',
            returns: 'float',
            params: [],
            blocking: true,
            maxBlockingMs: 750
          }
        ]
      },
      docRef: { slug: 'ds18b20', pdfPath: 'docs/ModuleDocumentation/ds18b20.pdf' }
    },
    {
      driverId: 'button_start',
      library: 'kcomp_button_start',
      entrypoint: 'kcomp_button_start.h',
      domainCode: '01',
      componentIds: ['onboard_start'],
      targets: ['atmega328p'],
      compatByMcu: { atmega328p: 'verified', esp32s3: 'unsupported' },
      cardinality: {
        maxInstances: 1,
        multiInstanceMode: 'singleton',
        reasonCode: 'onboard_fixed_pin'
      },
      sramBytes: { default: 26 },
      mcuResources: {
        dips: [4],
        fixedPinsByMcu: { atmega328p: ['D3'] }
      },
      conflictsWith: [],
      pinConstraints: [],
      loopContract: {
        required: true,
        updateFn: 'updateButtonStart()',
        maxPeriodMs: 20,
        minCallHz: 50,
        blocking: false,
        delaySensitive: true
      },
      depends: [],
      api: {
        types: [{ kind: 'typedef', name: 'ButtonCallback', definition: 'void (*ButtonCallback)()' }],
        functions: [
          {
            name: 'initButtonStart',
            sig: 'void initButtonStart()',
            call: 'initButtonStart();',
            phase: 'init',
            returns: 'void',
            params: []
          },
          {
            name: 'updateButtonStart',
            sig: 'void updateButtonStart()',
            call: 'updateButtonStart();',
            phase: 'update',
            returns: 'void',
            params: []
          }
        ]
      },
      docRef: { slug: 'buttons', pdfPath: 'docs/ModuleDocumentation/buttons.pdf' }
    },
    {
      driverId: 'servo_180',
      library: 'kcomp_servo_180',
      entrypoint: 'kcomp_servo_180.h',
      domainCode: '04',
      componentIds: ['sg90-180'],
      targets: ['atmega328p'],
      compatByMcu: { atmega328p: 'verified', esp32s3: 'avr-only' },
      cardinality: {
        maxInstances: 4,
        multiInstanceMode: 'multi-pin',
        reasonCode: 'timer1_channel_slots'
      },
      sramBytes: { default: 48 },
      mcuResources: {
        timers: ['timer1'],
        disablesPwmOnTimers: ['timer1'],
        exclusiveGroups: ['avr-timer1-isr'],
        usesAnalogWritePwm: false
      },
      conflictsWith: ['rf433-tx', 'rf433-rx'],
      pinConstraints: [{ pinId: 'PWM', requiredCapabilities: ['DIGITAL'] }],
      loopContract: {
        required: false,
        blocking: false,
        delaySensitive: false
      },
      depends: [],
      api: {
        functions: [
          {
            name: 'initServo180',
            sig: 'bool initServo180(uint8_t pin)',
            call: 'initServo180(SG90_180_PWM_PIN);',
            phase: 'init',
            returns: 'bool',
            params: [{ name: 'pin', type: 'uint8_t' }]
          },
          {
            name: 'setServo180Angle',
            sig: 'void setServo180Angle(uint8_t angle)',
            call: 'setServo180Angle(90);',
            phase: 'act',
            returns: 'void',
            params: [{ name: 'angle', type: 'uint8_t' }]
          }
        ]
      },
      docRef: { slug: 'sg90-180', pdfPath: 'docs/ModuleDocumentation/sg90-180.pdf' }
    }
  ]
};

function makePilotL10n(locale: 'en' | 'de' | 'sq'): DriverPackL10n {
  return {
    schema: DRIVER_PACK_L10N_SCHEMA,
    packId: 'kcomp-avr-v2',
    locale,
    physics: {
      bmp280: {
        electrical: `Piezoresistive silicon diaphragm pressure sensor (${locale}).`,
        flowDir: 'in',
        flow: ['Air Pressure', 'Silicon Diaphragm', '20-bit ADC', 'I2C (SDA/SCL)', 'MCU'],
        flowNote: 'Shares SDA/SCL via address 0x76 or 0x77.',
        hardwarePitfalls: [{ id: 'weather_drift', severity: 'tip', category: 'physics', text: 'Calibrate sea-level pressure.' }],
        guideHtml: '<section class="kc-doc-physics"><p>Barometric pressure sensing via I2C.</p></section>'
      }
    },
    drivers: {
      bmp280: {
        title: 'BMP280 Barometer',
        summary: 'Flat-C I2C pressure and temperature driver.',
        cardinalityNote: 'Static calibration struct limits this driver to 1 active instance.',
        apiDocs: {
          initBMP280: { desc: 'Initializes BMP280 over I2C.', returns: 'true on success' },
          getBMP280Temperature: { desc: 'Reads temperature in degrees Celsius.' },
          getBMP280Pressure: { desc: 'Reads barometric pressure in Pascals.' }
        },
        pitfalls: [{ id: 'singleton_driver', severity: 'warning', category: 'api', text: 'Only one BMP280 instance is supported by this driver.' }],
        guideHtml: '<section class="kc-doc-driver"><h3>API</h3></section>',
        labTasksHtml: '<section class="kc-doc-tasks"><ol><li>Measure pressure delta.</li></ol></section>'
      },
      ds18b20: {
        title: 'DS18B20 1-Wire Probe',
        summary: 'Digital 1-Wire temperature sensor driver.',
        apiDocs: {
          initDS18B20: { desc: 'Configures the 1-Wire bus pin.' },
          getDS18B20Temperature: { desc: 'Triggers and waits for a 12-bit temperature conversion.' }
        },
        pitfalls: [{ id: 'blocking_750ms', severity: 'warning', category: 'timing', text: '12-bit conversion blocks for up to 750 ms.' }]
      },
      button_start: {
        title: 'Onboard START Button',
        summary: 'Debounced onboard button with event callbacks.',
        loopHint: 'Call updateButtonStart() at least every 20 ms without blocking delays.',
        apiDocs: {
          initButtonStart: { desc: 'Configures D3 input and resets debounce state.' },
          updateButtonStart: { desc: 'Polls debounce state machine and fires callbacks.' }
        },
        pitfalls: [{ id: 'no_blocking_delay', severity: 'warning', category: 'timing', text: 'Avoid long blocking delays in loop().' }]
      },
      servo_180: {
        title: 'SG90 180-Degree Servo',
        summary: 'Timer1-driven 50 Hz servo pulse driver.',
        apiDocs: {
          initServo180: { desc: 'Attaches a servo output pin on Timer1.' },
          setServo180Angle: { desc: 'Moves servo horn to target angle (0..180).' }
        },
        pitfalls: [{ id: 'timer1_pwm', severity: 'critical', category: 'timing', text: 'Claiming Timer1 disables analogWrite PWM on D9 and D10.' }]
      }
    }
  };
}

const MICROPYTHON_ESP32_MOCK: DriverPackCore = {
  schema: DRIVER_PACK_CORE_SCHEMA,
  packId: 'micropython-esp32',
  packVersion: '0.1.0-mock',
  codeProfileId: 'python-node',
  language: 'python',
  ecosystem: 'MicroPython',
  license: 'MIT',
  sourceRepo: 'https://github.com/andkuc/k-comp-next',
  sourceRef: 'mock-micropython',
  locales: ['en'],
  supportedMcus: ['esp32s3'],
  drivers: [
    {
      driverId: 'bmp280',
      library: 'micropython-bmp280',
      entrypoint: 'bmp280.py',
      componentIds: ['bmp280'],
      targets: ['esp32s3'],
      compatByMcu: { esp32s3: 'verified' },
      cardinality: { maxInstances: 2, multiInstanceMode: 'multi-address', reasonCode: 'i2c_addr_0x76_0x77' },
      sramBytes: { default: 1024 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        types: [{ kind: 'class', name: 'BMP280', fields: ['temperature', 'pressure'] }],
        functions: [
          {
            name: 'BMP280',
            sig: 'BMP280(i2c: I2C, addr: int = 0x76)',
            call: 'bmp = BMP280(i2c, addr=0x76)',
            phase: 'init',
            returns: 'BMP280',
            params: [
              { name: 'i2c', type: 'I2C' },
              { name: 'addr', type: 'int', defaultValue: '0x76', optional: true }
            ]
          },
          {
            name: 'read_temperature',
            sig: 'bmp.temperature -> float',
            call: 'temp_c = bmp.temperature',
            phase: 'read',
            returns: 'float',
            params: []
          }
        ]
      },
      codeTemplates: {
        default: {
          imports: ['from machine import I2C, Pin', 'from bmp280 import BMP280'],
          setup: ['i2c = I2C(0, scl=Pin(9), sda=Pin(8))', 'bmp = BMP280(i2c, addr=0x76)'],
          loop: ['print(bmp.temperature)']
        }
      }
    },
    {
      driverId: 'ds18b20',
      library: 'micropython-ds18x20',
      entrypoint: 'ds18x20.py',
      componentIds: ['ds18b20'],
      targets: ['esp32s3'],
      compatByMcu: { esp32s3: 'verified' },
      cardinality: { maxInstances: null, multiInstanceMode: 'multi-bus' },
      sramBytes: { default: 512 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [{ pinId: 'DATA', requiredCapabilities: ['DIGITAL'] }],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        functions: [
          {
            name: 'convert_temp',
            sig: 'ds.convert_temp()',
            call: 'ds.convert_temp()',
            phase: 'act',
            returns: 'None',
            params: []
          },
          {
            name: 'read_temp',
            sig: 'ds.read_temp(rom: bytes) -> float',
            call: 'temp_c = ds.read_temp(roms[0])',
            phase: 'read',
            returns: 'float',
            params: [{ name: 'rom', type: 'bytes' }]
          }
        ]
      }
    }
  ]
};

const AVR_GCC_BAREMETAL_MOCK: DriverPackCore = {
  schema: DRIVER_PACK_CORE_SCHEMA,
  packId: 'avr-gcc-baremetal',
  packVersion: '0.1.0-mock',
  codeProfileId: 'bare-metal',
  language: 'c',
  ecosystem: 'AVR-GCC Bare-Metal',
  license: 'MIT',
  sourceRepo: 'https://github.com/andkuc/k-comp-next',
  sourceRef: 'mock-baremetal',
  locales: ['en'],
  supportedMcus: ['atmega328p'],
  drivers: [
    {
      driverId: 'bmp280',
      library: 'avr-twi-bmp280',
      entrypoint: 'avr/io.h',
      componentIds: ['bmp280'],
      targets: ['atmega328p'],
      compatByMcu: { atmega328p: 'verified' },
      cardinality: { maxInstances: 2, multiInstanceMode: 'multi-address' },
      sramBytes: { default: 36 },
      mcuResources: {},
      conflictsWith: [],
      pinConstraints: [],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        macros: ['TWBR', 'TWSR', 'TWCR'],
        functions: [
          {
            name: 'twi_bmp280_init',
            sig: 'uint8_t twi_bmp280_init(uint8_t addr7)',
            call: 'twi_bmp280_init(0x76);',
            phase: 'init',
            returns: 'uint8_t',
            params: [{ name: 'addr7', type: 'uint8_t' }]
          }
        ]
      }
    },
    {
      driverId: 'servo_timer1',
      library: 'avr-timer1-pwm',
      entrypoint: 'avr/io.h',
      componentIds: ['sg90-180'],
      targets: ['atmega328p'],
      compatByMcu: { atmega328p: 'verified' },
      cardinality: { maxInstances: 2, multiInstanceMode: 'multi-pin', reasonCode: 'oc1a_oc1b_channels' },
      sramBytes: { default: 0 },
      mcuResources: {
        timers: ['timer1'],
        disablesPwmOnTimers: ['timer1'],
        exclusiveGroups: ['avr-timer1-isr']
      },
      conflictsWith: [],
      pinConstraints: [{ pinId: 'PWM', fixedPinByMcu: { atmega328p: 'D9' } }],
      loopContract: { required: false, blocking: false, delaySensitive: false },
      depends: [],
      api: {
        macros: ['TCCR1A', 'TCCR1B', 'ICR1', 'OCR1A'],
        functions: [
          {
            name: 'servo_t1_init',
            sig: 'void servo_t1_init(void)',
            call: 'servo_t1_init();',
            phase: 'init',
            returns: 'void',
            params: []
          }
        ]
      }
    }
  ]
};

describe('Driver-Pack v3 JSON Schemas & Multi-Pack Contract (#20)', () => {
  it('ships valid Draft 2020-12 JSON Schema files for pack-core, pack-l10n, and kcomp.meta.json', () => {
    const schemaFiles = [
      'kcomp-driver-pack-v3.schema.json',
      'kcomp-driver-pack-l10n-v3.schema.json',
      'kcomp-meta-v3.schema.json'
    ];
    for (const fname of schemaFiles) {
      const fullPath = resolve(SCHEMAS_DIR, fname);
      expect(existsSync(fullPath), `Missing schema file ${fname}`).toBe(true);
      const raw = readFileSync(fullPath, 'utf-8');
      expect(raw).not.toMatch(/\b(?:Arduino|SPI)\b/i);
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      expect(parsed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(parsed.type).toBe('object');
    }
  });

  it('validates kcomp-avr-v2 pilot pack, micropython-esp32 mock pack, and avr-gcc-baremetal mock pack cleanly', () => {
    for (const pack of [KCOMP_AVR_V2_PILOT_CORE, MICROPYTHON_ESP32_MOCK, AVR_GCC_BAREMETAL_MOCK]) {
      const res = validateDriverPackCore(pack);
      expect(res.errors, `Validation failed for ${pack.packId}`).toEqual([]);
      expect(res.valid).toBe(true);
    }

    for (const loc of ['en', 'de', 'sq'] as const) {
      const l10n = makePilotL10n(loc);
      const res = validateDriverPackL10n(l10n, KCOMP_AVR_V2_PILOT_CORE);
      expect(res.errors, `L10n validation failed for ${loc}`).toEqual([]);
      expect(res.valid).toBe(true);
    }
  });

  it('binds every fixture componentId to real catalog/board IDs and every AVR timer to BoardProfile.mcuResources', () => {
    const validCompIds = new Set<string>([
      ...CATALOG.components.map((c) => c.id),
      ...Object.values(BOARDS).flatMap((b) => b.onboardPeripherals.map((ob) => ob.id))
    ]);
    const avrTimerKeys = new Set(Object.keys(KCOMP_V2_BOARD.mcuResources?.timerPwmPins || {}));
    expect(avrTimerKeys.has('timer1')).toBe(true);
    expect(avrTimerKeys.has('timer2')).toBe(true);

    for (const pack of [KCOMP_AVR_V2_PILOT_CORE, MICROPYTHON_ESP32_MOCK, AVR_GCC_BAREMETAL_MOCK]) {
      for (const drv of pack.drivers) {
        for (const cid of drv.componentIds) {
          expect(validCompIds.has(cid), `Unknown componentId "${cid}" in ${pack.packId}.${drv.driverId}`).toBe(true);
        }
        if (drv.targets.includes('atmega328p')) {
          for (const t of [...(drv.mcuResources.timers || []), ...(drv.mcuResources.disablesPwmOnTimers || [])]) {
            expect(avrTimerKeys.has(t), `Unknown AVR timer "${t}" in ${pack.packId}.${drv.driverId}`).toBe(true);
          }
        }
      }
    }
  });

  it('rejects malformed pack-core and unsafe or drifting pack-l10n payloads deterministically', () => {
    const badCore = {
      ...KCOMP_AVR_V2_PILOT_CORE,
      schema: 'kcomp-driver-pack/2',
      drivers: [
        {
          ...KCOMP_AVR_V2_PILOT_CORE.drivers[2],
          cardinality: { maxInstances: 2, multiInstanceMode: 'singleton' },
          loopContract: { required: true, blocking: false, delaySensitive: true },
          depends: ['non_existent_dep']
        }
      ]
    };
    const coreRes = validateDriverPackCore(badCore, { requireInternalDepends: true });
    expect(coreRes.valid).toBe(false);
    expect(coreRes.errors.some((e) => e.includes('schema'))).toBe(true);
    expect(coreRes.errors.some((e) => e.includes('singleton'))).toBe(true);
    expect(coreRes.errors.some((e) => e.includes('updateFn'))).toBe(true);
    expect(coreRes.errors.some((e) => e.includes('non_existent_dep'))).toBe(true);

    const enL10n = makePilotL10n('en');
    const badL10n = {
      ...enL10n,
      drivers: {
        ...enL10n.drivers,
        bmp280: {
          ...enL10n.drivers.bmp280,
          apiDocs: { initBMP280: { desc: 'Only one doc present.' } },
          guideHtml: '<div onclick="alert(1)"><script>x()</script></div>'
        },
        orphan_driver: {
          title: 'Orphan',
          summary: 'Should fail drift check.',
          apiDocs: {},
          pitfalls: []
        }
      }
    };
    const l10nRes = validateDriverPackL10n(badL10n, KCOMP_AVR_V2_PILOT_CORE);
    expect(l10nRes.valid).toBe(false);
    expect(l10nRes.errors.some((e) => e.includes('getBMP280Temperature'))).toBe(true);
    expect(l10nRes.errors.some((e) => e.includes('unsafe HTML'))).toBe(true);
    expect(l10nRes.errors.some((e) => e.includes('orphaned'))).toBe(true);
  });
});

function setupLiveBoardEnv(boardId: 'kcomp-v2' | 'esp32-s3-devkit', codeProfile?: string) {
  initI18n();
  const board = setActiveBoard(boardId);
  state.boardId = board.id;
  state.codeProfile = (codeProfile as any) || board.defaultCodeProfile;
  state.catalog = CATALOG;
  state.active = [];
  state.codeBlocks = [];
  state.codeHints = true;
  state.onboard = {};
  for (const ob of getActiveOnboardDefs()) state.onboard[ob.id] = false;
  if (board.capabilities.hasWirelessSlot) state.onboard.onboard_wireless = false;
  state.svgCache.clear();
  for (const comp of CATALOG.components) {
    state.svgCache.set(comp.svgFile, document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  }
  return board;
}

describe('Live DriverPackRegistry, Rules (#25), Codegen (#27) & Multi-Pack Proof (#28)', () => {
  afterEach(() => {
    resetDriverPackRegistry();
  });

  it('loads real synced kcomp-avr-v2 pilot pack, lazy EN/DE/SQ l10n bundles, Layer-1 physics & localized PDF links', async () => {
    const pack = getDriverPackForProfile('board-driver-cpp', 'atmega328p', 'kcomp-avr-v2');
    expect(pack?.packId).toBe('kcomp-avr-v2');
    expect(pack?.drivers.length).toBeGreaterThanOrEqual(4);

    const bmp = getDriverForComponent('bmp280', 'board-driver-cpp', 'atmega328p', 'kcomp-avr-v2');
    expect(bmp?.entrypoint).toBe('kcomp_bmp280.h');
    expect(bmp?.cardinality.maxInstances).toBe(1);
    expect(bmp?.sramBytes.default).toBe(30);

    const startBtn = getDriverForComponent('onboard_start', 'board-driver-cpp', 'atmega328p', 'kcomp-avr-v2');
    expect(startBtn?.loopContract.required).toBe(true);
    expect(startBtn?.loopContract.updateFn).toBe('updateButtonStart()');
    expect(startBtn?.loopContract.maxPeriodMs).toBe(20);

    // Lazy locale load + structured Layer-1 physics + standalone DriverSpec.example + localized PDF link
    const deL10n = await loadDriverPackL10n(KCOMP_AVR_V2_PACK.packId, 'de');
    expect(deL10n?.locale).toBe('de');
    const physDe = getCachedPhysicsGuide('bmp280', 'de');
    expect(physDe?.flow[physDe.flow.length - 1]).toBe('MCU');
    expect(physDe?.guideHtml).toBeUndefined();
    expect((physDe?.summary || '').length).toBeGreaterThan(20);
    expect(physDe?.electricalSections?.length).toBeGreaterThanOrEqual(1);
    expect(physDe?.facts?.length).toBeGreaterThanOrEqual(2);
    expect(physDe?.ideas?.length).toBeGreaterThanOrEqual(2);
    expect(bmp?.example?.code).toContain('#include <kcomp_bmp280.h>');
    expect(bmp?.example?.ciCompiled).toBe(true);

    const pdfDe = resolveDriverPdfLink(KCOMP_AVR_V2_PACK, bmp!, 'de');
    expect(pdfDe?.filename).toBe('bmp280.de.pdf');
    expect(pdfDe?.url).toContain('/blob/');
  });

  it('enforces min(hardwareMax, driverMax) as hard add limit across all profiles and guards codegen on profile switch', async () => {
    // 1. On kcomp-v2 (kcomp-avr-v2 singleton driver), 2nd BMP280 is blocked hard in all skill levels!
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    const effAvr = getEffectiveMaxPerDesign('bmp280');
    expect(effAvr.hardwareMax).toBe(2);
    expect(effAvr.driverMax).toBe(1);
    expect(effAvr.max).toBe(1);
    expect(effAvr.limitedByDriver).toBe(true);

    await addComponent('bmp280', { skipUndo: true });
    expect(canAddComponent('bmp280')).toBe(false);
    await addComponent('bmp280', { skipUndo: true });
    expect(state.active.filter((a) => a.compId === 'bmp280')).toHaveLength(1);

    // 2. Defense-in-depth: if 2x BMP280 are loaded from a saved .kcomp.json into kcomp-avr,
    //    driver-cardinality warns AND codegen emits #error instead of silent broken double initBMP280()!
    state.active.push({
      instanceId: 'inst_loaded_2',
      compId: 'bmp280',
      i2cHeader: 'H1',
      i2cAddrOverride: '0x77',
      pinMap: {},
      attachments: {},
      customPos: null,
      rotation: 0
    });
    expect(state.active.filter((a) => a.compId === 'bmp280')).toHaveLength(2);

    const avrWarns = computeCriticalWarnings();
    expect(avrWarns.some((w) => w.critical && /kcomp-avr-v2/.test(w.text) && /singleton/i.test(w.text))).toBe(true);
    const guardedSketch = buildSketchModel(computeDipStates()).plainText;
    expect(guardedSketch).toContain('#error "board-driver-cpp: BMP280 driver (kcomp_bmp280.h) supports at most 1 instance');
    expect((guardedSketch.match(/initBMP280\(/g) || []).length).toBe(1);

    // 3. Shared multi-component driver limit: servo_sg90 allows max 4 across sg90-180 + sg90-360
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    await addComponent('sg90-180', { skipUndo: true });
    await addComponent('sg90-180', { skipUndo: true });
    await addComponent('sg90-180', { skipUndo: true });
    expect(canAddComponent('sg90-180')).toBe(false); // hardwareMax 3 reached
    expect(canAddComponent('sg90-360')).toBe(true);  // 4th servo slot free
    await addComponent('sg90-360', { skipUndo: true });
    expect(canAddComponent('sg90-360')).toBe(false); // shared driverMax 4 reached

    // 4. Register MicroPython mock pack (supports 2x BMP280 via multi-address) on ESP32-S3 -> 2x BMP280 allowed + ZERO warning!
    registerDriverPack(MICROPYTHON_ESP32_MOCK);
    setupLiveBoardEnv('esp32-s3-devkit', 'python-node');
    await addComponent('bmp280', { skipUndo: true });
    await addComponent('bmp280', { skipUndo: true });
    expect(state.active.filter((a) => a.compId === 'bmp280')).toHaveLength(2);

    const mpPack = getDriverPackForProfile('python-node', 'esp32s3');
    expect(mpPack?.packId).toBe('micropython-esp32');
    const mpWarns = evaluateConstraintRules(
      { board: ESP32_S3_DEVKIT_BOARD, active: state.active, onboard: state.onboard, extClaims: {}, codeProfileId: 'python-node', driverPack: mpPack },
      [driverCardinalityRule]
    );
    expect(mpWarns).toHaveLength(0);

    // Uncovered module (aht10) in partial MicroPython pack gracefully returns null (generic fallback)
    expect(getDriverForComponent('aht10', 'python-node', 'esp32s3')).toBeNull();
  });

  it('evaluates driver-resources (Timer1 PWM, forbidden pins) & driver-loop-cadence dynamically across AVR packs', async () => {
    // 1. Bare-metal AVR-GCC mock pack claims Timer1 for sg90-180 -> same generic rule catches D10 PWM conflict!
    registerDriverPack(AVR_GCC_BAREMETAL_MOCK);
    setupLiveBoardEnv('kcomp-v2', 'bare-metal');
    await addComponent('sg90-180', { pinOverrides: { PWM: 'D6' }, skipUndo: true });
    await addComponent('vib-motor', { pinOverrides: { IN: 'D10' }, skipUndo: true });

    const bmPack = getDriverPackForProfile('bare-metal', 'atmega328p');
    expect(bmPack?.packId).toBe('avr-gcc-baremetal');
    const bmWarns = evaluateConstraintRules(
      { board: KCOMP_V2_BOARD, active: state.active, onboard: state.onboard, extClaims: {}, codeProfileId: 'bare-metal', driverPack: bmPack },
      [driverResourcesRule]
    );
    const t1Pwm = bmWarns.find((w) => w.critical && /avr-gcc-baremetal/.test(w.text) && /Timer1/.test(w.text) && /D10/.test(w.text));
    expect(t1Pwm).toBeDefined();
    expect(t1Pwm?.quickActions?.[0]?.pinReassign?.newPinId).toBeTruthy();

    // 2. Real kcomp-avr-v2 driver pinConstraint forbids D0/D1 for ds18b20 on ATmega328P
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    await addComponent('ds18b20', { skipUndo: true });
    const ds = state.active[0];
    reassignComponentPin(ds.instanceId, 'DATA', 'D0');
    const pinWarns = computeCriticalWarnings([driverResourcesRule]);
    expect(pinWarns.some((w) => w.critical && /D0/.test(w.text))).toBe(true);

    // 3. Loop-cadence advisory fires when a blocking driver (> 20 ms) is combined with delaySensitive onboard_start
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    state.onboard.onboard_start = true;
    await addComponent('ds18b20', { skipUndo: true });
    const loopWarns = evaluateConstraintRules(
      {
        board: KCOMP_V2_BOARD,
        active: state.active,
        onboard: state.onboard,
        extClaims: {},
        codeProfileId: 'board-driver-cpp',
        driverPack: KCOMP_AVR_V2_PILOT_CORE // fixture has ds18b20 maxBlockingMs: 750 vs button_start maxPeriodMs: 20
      },
      [driverLoopCadenceRule]
    );
    expect(loopWarns.some((w) => w.advisory && /750/.test(w.text) && /updateButtonStart\(\)/.test(w.text))).toBe(true);
  });

  it('uses real DriverPack SRAM, compatibility & loopContract hints in resources.ts, code-profiles.ts & codegen.ts', async () => {
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    state.onboard.onboard_start = true;
    await addComponent('bmp280', { skipUndo: true });
    await addComponent('ds18b20', { skipUndo: true });

    // Real audited SRAM from kcomp-avr-v2 (base 210 + button_start 26 + bmp280 30 + ds18b20 12 = 278 B)
    const sram = computeSramBreakdown();
    expect(sram.used).toBe(210 + 26 + 30 + 12);

    // Compat queried from active DriverPack
    expect(getDriverCompat('onboard_start', ESP32_S3_DEVKIT_BOARD, 'kcomp-portable')).toBe('avr-only');
    expect(getDriverCompat('bmp280', KCOMP_V2_BOARD, 'board-driver-cpp')).toBe('verified');

    // Codegen emits updateButtonStart() and loop-cadence timing hint from loopContract
    const model = buildSketchModel(computeDipStates());
    expect(model.plainText).toContain('updateButtonStart();');
    expect(model.plainText).toContain('<= 20 ms loop cadence');
  });

  it('keeps generated K-Comp v2 code, SRAM, enums, I2C addr overrides, and onboard pin roles 100% consistent with the pinned k-comp-next release', async () => {
    // 1. Zero SRAM drift across all 34 external + 8 onboard K-Comp v2 modules
    for (const drv of KCOMP_AVR_V2_PACK.drivers) {
      if (drv.driverId === 'oled_paged') continue;
      for (const cid of drv.componentIds) {
        const ext = CATALOG.components.find((c) => c.id === cid);
        if (ext) {
          expect(ext.sram, `SRAM mismatch on components.json.${cid}`).toBe(drv.sramBytes.default);
        }
        const ob = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === cid);
        if (ob) {
          expect(ob.sram, `SRAM mismatch on pinmap.${cid}`).toBe(drv.sramBytes.default);
        }
      }
    }
    const oledOb = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === 'onboard_oled')!;
    expect(getActiveOnboardVariant(oledOb, { onboard_oled: 'paged' })?.sramBytes).toBe(136);

    // 2. Onboard Joystick (A2=VRX, A1=VRY) & Distance (D11=TRIG, D10=ECHO) match kcomp_joystick.h & kcomp_distance.h
    const joyOb = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === 'onboard_joystick')!;
    expect(joyOb.pins?.find((p) => p.roleSuffix === 'VRX')?.pinId).toBe('A2');
    expect(joyOb.pins?.find((p) => p.roleSuffix === 'VRY')?.pinId).toBe('A1');
    const distOb = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === 'onboard_distance')!;
    expect(distOb.pins?.find((p) => p.roleSuffix === 'TRIG')?.pinId).toBe('D11');
    expect(distOb.pins?.find((p) => p.roleSuffix === 'ECHO')?.pinId).toBe('D10');

    // 3. MQ sensors emit v2 MQ_SENSOR_* enum (never legacy SENSOR_MQ*), BMP280 passes alt I2C addr, KY039 emits single updateKY039(), PN532 checks == PN532_OK, DS18B20 triggers initial requestDS18B20()
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    await addComponent('mq135', { skipUndo: true });
    await addComponent('bmp280', { i2cAddrOverride: '0x77', skipUndo: true });
    await addComponent('ky039', { skipUndo: true });
    await addComponent('pn532', { skipUndo: true });
    await addComponent('ds18b20', { skipUndo: true });

    const sketch = buildSketchModel(computeDipStates()).plainText;
    expect(sketch).toContain('initMQSensor(MQ135_PIN, MQ_SENSOR_MQ135);');
    expect(sketch).not.toMatch(/\bSENSOR_MQ135\b/);
    expect(sketch).toContain('#define BMP280_I2C_ADDR 0x77');
    expect(sketch).toContain('initBMP280(BMP280_I2C_ADDR)');
    expect(sketch).toContain('scanPN532Tag() == PN532_OK');
    expect(sketch).toContain('requestDS18B20();');
    const kyExecCalls = sketch.split('\n').filter((l) => !l.trim().startsWith('//') && l.includes('updateKY039('));
    expect(kyExecCalls).toHaveLength(1);
    expect(kyExecCalls[0]).toContain('KY039Data hb = updateKY039();');
  });

  it('enforces automatic English (en) fallback across Board, Module, and DriverPack translations (#44)', async () => {
    // 1. DriverPack EN fallback: partial DE bundle + EN-only pack + EN->DE reload detection
    const enL10n = makePilotL10n('en');
    const partialDeL10n: DriverPackL10n = {
      schema: DRIVER_PACK_L10N_SCHEMA,
      packId: KCOMP_AVR_V2_PILOT_CORE.packId,
      locale: 'de',
      physics: {},
      drivers: {
        bmp280: {
          title: 'BMP280 Barometer (DE)',
          summary: 'Deutscher Luftdruck-Treiber.',
          apiDocs: {
            initBMP280: { desc: 'Startet BMP280 auf I2C.' }
            // getBMP280Temperature intentionally omitted -> must fall back to EN!
          },
          pitfalls: []
        }
        // ds18b20 & button_start intentionally omitted -> must fall back to EN!
      }
    };

    expect(validateDriverPackL10n(partialDeL10n, KCOMP_AVR_V2_PILOT_CORE, { allowPartialNonEn: true }).valid).toBe(true);
    const partialEnL10n: DriverPackL10n = { ...partialDeL10n, locale: 'en' };
    expect(validateDriverPackL10n(partialEnL10n, KCOMP_AVR_V2_PILOT_CORE, { allowPartialNonEn: true }).valid).toBe(false);

    const enWithPhysics: DriverPackL10n = {
      ...enL10n,
      physics: {
        bmp280: {
          electrical: 'Piezo-resistive membrane (EN fallback).',
          flowDir: 'in',
          flow: ['Pressure', 'MCU']
        }
      }
    };
    const customPack: DriverPackCore = {
      ...KCOMP_AVR_V2_PILOT_CORE,
      packId: 'test-fallback-pack',
      locales: ['en', 'de']
    };
    registerDriverPack(customPack, {
      en: async () => ({ ...enWithPhysics, packId: customPack.packId }),
      de: async () => ({ ...partialDeL10n, packId: customPack.packId })
    });

    // Loading EN first must NOT falsely mark DE as loaded!
    expect(isDriverPackL10nLoaded(customPack.packId, 'en')).toBe(false);
    await loadDriverPackL10n(customPack.packId, 'en');
    expect(isDriverPackL10nLoaded(customPack.packId, 'en')).toBe(true);
    expect(isDriverPackL10nLoaded(customPack.packId, 'de')).toBe(false);

    // Loading DE loads both DE and EN; translated fields stay DE, missing fields/drivers/physics fall back to EN
    await loadDriverPackL10n(customPack.packId, 'de');
    expect(isDriverPackL10nLoaded(customPack.packId, 'de')).toBe(true);
    expect(isDriverPackL10nLoaded(customPack.packId, 'sq')).toBe(true); // no sq loader -> EN ready

    const bmpDe = getLocalizedDriverEntry(customPack.packId, 'bmp280', 'de');
    expect(bmpDe?.title).toBe('BMP280 Barometer (DE)');
    expect(bmpDe?.apiDocs.initBMP280?.desc).toBe('Startet BMP280 auf I2C.');
    expect(bmpDe?.apiDocs.getBMP280Temperature?.desc).toContain('temperature');

    const dsDe = getLocalizedDriverEntry(customPack.packId, 'ds18b20', 'de');
    expect(dsDe?.title).toBe(enL10n.drivers.ds18b20.title);

    const physDe = getCachedPhysicsGuide('bmp280', 'de', customPack.packId);
    expect(physDe?.electrical).toContain('EN fallback');

    const enOnlyPack: DriverPackCore = { ...customPack, packId: 'test-en-only-pack', locales: ['en'] };
    const pdfFallback = resolveDriverPdfLink(
      enOnlyPack,
      { ...customPack.drivers[0], docRef: { slug: 'bmp280', pdfPath: 'dist/docs/bmp280/bmp280.{locale}.pdf' } },
      'de'
    );
    expect(pdfFallback?.filename).toBe('bmp280.en.pdf');

    // 2. Board & Module EN fallback for partial/missing locale
    registerLocale({
      code: 'fr',
      label: 'FR',
      nativeName: 'Français',
      strings: {},
      dipNames: {
        2: { name: 'LED Rouge (~D5)' }
      },
      onboard: {
        onboard_oled: { shortName: 'OLED FR' }
      },
      presets: {
        env_station: { name: 'Station Météo' }
      },
      components: {
        bmp280: {
          friendlyName: 'Capteur Pression',
          subtitle: '',
          studentInfo: { whatItDoes: 'Mesure la pression.', ideas: [] }
        }
      }
    });

    registerBoardL10n({
      boardId: 'kcomp-v2',
      locale: 'fr',
      dipSwitches: {
        '2': { name: 'LED Rouge (~D5)' }
      },
      onboard: {
        onboard_oled: { shortName: 'OLED FR' }
      },
      presets: {
        env_station: { name: 'Station Météo' }
      }
    });

    try {
      setLocale('fr', false);
      const bmpDef = CATALOG.components.find((c) => c.id === 'bmp280')!;
      const ahtDef = CATALOG.components.find((c) => c.id === 'aht10')!;
      const oledOb = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === 'onboard_oled')!;
      const ledOb = KCOMP_V2_BOARD.onboardPeripherals.find((o) => o.id === 'onboard_led')!;
      const dip2 = KCOMP_V2_BOARD.dipSwitches.find((d) => d.id === 2)!;
      const dip3 = KCOMP_V2_BOARD.dipSwitches.find((d) => d.id === 3)!;
      const allPresets = listAllPresets();
      const envPreset = allPresets.find((p) => p.id === 'env_station')!;
      const iotPreset = allPresets.find((p) => p.id === 'esp32_iot_starter')!;

      // Module translation + EN fallback for empty/missing fields
      expect(tComp(bmpDef, 'friendlyName')).toBe('Capteur Pression');
      expect(tComp(bmpDef, 'subtitle')).toBe(bmpDef.subtitle);
      expect(tComp(ahtDef, 'friendlyName')).toBe(ahtDef.friendlyName);
      const bmpInfo = tCompInfo(bmpDef);
      expect(bmpInfo.whatItDoes).toBe('Mesure la pression.');
      expect(Array.isArray(bmpInfo.ideas) && bmpInfo.ideas.length > 0).toBe(true);

      // Board DIP, onboard & preset translation + EN fallback
      expect(tDipName(dip2, false)).toBe('LED Rouge (~D5)');
      expect(tDipName(dip3, false)).toBe('Potentiometer (A0)');
      expect(tDipName(dip3, true)).toBe('Pot');
      expect(tOnboard(oledOb, 'shortName')).toBe('OLED FR');
      expect(tOnboard(oledOb, 'name')).toBe(oledOb.name);
      expect(tOnboard(ledOb, 'name')).toBe(ledOb.name);
      expect(tPreset(envPreset, 'name')).toBe('Station Météo');
      expect(tPreset(envPreset, 'description')).toBe(envPreset.description);
      expect(tPreset(iotPreset, 'name')).toBe('IoT Sensor Node (BMI160 + AHT10 + GPS)');
    } finally {
      setLocale('en', false);
    }
  });

  it('emits code directly from DriverPack.codeTemplates (onboard OLED full/paged, MQ variants, SG90 slots, dual TB6612FNG) and validates structured docs (#45)', async () => {
    setupLiveBoardEnv('kcomp-v2', 'board-driver-cpp');
    state.onboard.onboard_oled = true;
    state.onboardVariants = {};
    await addComponent('mq2', { skipUndo: true });
    await addComponent('sg90-360', { skipUndo: true });
    await addComponent('tb6612fng', { skipUndo: true });
    await addComponent('tb6612fng', { skipUndo: true });

    const fullCode = buildSketchModel(computeDipStates()).plainText;
    expect(fullCode).toContain('#include <kcomp_oled.h>');
    expect(fullCode).toContain('CRITICAL ERROR: OLED init failed!');
    expect(fullCode).toContain('initMQSensor(MQ2_PIN, MQ_SENSOR_MQ2);');
    expect(fullCode).toContain('initServo(0, SERVO360_PIN, SERVO_TYPE_360);');
    expect(fullCode).toContain('if (!initMotorI2C(0x30, 0x2F))');
    expect(fullCode).toContain('updateMotors();');

    state.onboardVariants.onboard_oled = 'paged';
    const pagedCode = buildSketchModel(computeDipStates()).plainText;
    expect(pagedCode).toContain('#include <kcomp_oled_paged.h>');
    expect(pagedCode).toContain('CRITICAL ERROR: OLED (paged) init failed!');

    // Validator rejects embedded SVG in structured electricalSections and forbidden terms in DriverSpec.example.code
    const badExampleCore = {
      ...KCOMP_AVR_V2_PILOT_CORE,
      drivers: KCOMP_AVR_V2_PILOT_CORE.drivers.map((d) =>
        d.driverId === 'bmp280' ? { ...d, example: { code: '// Tested on Arduino Uno\nvoid setup(){}\nvoid loop(){}' } } : d
      )
    };
    const exRes = validateDriverPackCore(badExampleCore);
    expect(exRes.valid).toBe(false);
    expect(exRes.errors.some((e) => e.includes('example.code') && e.includes('forbidden'))).toBe(true);

    const badSvgL10n = {
      ...makePilotL10n('en'),
      physics: {
        bmp280: {
          electrical: '3.3V/5V I2C',
          flowDir: 'in',
          flow: ['Air', 'MCU'],
          electricalSections: [
            { id: 'electrical', title: 'Electrical', bodyHtml: '<div class="kcomp-signal-flow"><svg></svg></div>' }
          ]
        }
      }
    };
    const svgRes = validateDriverPackL10n(badSvgL10n, KCOMP_AVR_V2_PILOT_CORE);
    expect(svgRes.valid).toBe(false);
    expect(svgRes.errors.some((e) => e.includes('electricalSections[0].bodyHtml') && e.includes('SVG'))).toBe(true);
  });
});
