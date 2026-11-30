// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Driver-Pack v3 (kcomp-driver-pack/3) Cross-Repo Contract & Multi-Pack Proof Test Suite
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARDS, KCOMP_V2_BOARD } from '../boards';
import { CATALOG, validateDriverPackCore, validateDriverPackL10n } from '../catalog';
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
    const coreRes = validateDriverPackCore(badCore);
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
