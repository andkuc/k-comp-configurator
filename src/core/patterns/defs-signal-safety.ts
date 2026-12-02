// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Pattern Specifications — Signals, Control, Output, Diagnostics & Safety
import type { PatternSpec } from '../../types';
import { parseUpperList } from './validators';

export const SIGNAL_SAFETY_PATTERN_SPECS: ReadonlyArray<PatternSpec> = [
  // --- 5. SIGNALS & CONTROL ---
  {
    id: 'map_clamp',
    category: 'signal',
    tier: 'L1',
    layer: 'universal',
    icon: '📏',
    color: '#8b5cf6',
    maxInstances: 1,
    configSchema: [
      {
        key: 'inMin',
        type: 'number',
        labelKey: 'cb.cfgInMin',
        defaultValue: 0,
        min: -32768,
        max: 32767,
        step: 1,
        rowGroup: 'inRange'
      },
      {
        key: 'inMax',
        type: 'number',
        labelKey: 'cb.cfgInMax',
        defaultValue: (ctx) => (ctx.board.mcu === 'atmega328p' ? 1023 : 4095),
        min: -32768,
        max: 32767,
        step: 1,
        rowGroup: 'inRange'
      },
      {
        key: 'outMin',
        type: 'number',
        labelKey: 'cb.cfgOutMin',
        defaultValue: 0,
        min: -32768,
        max: 32767,
        step: 1,
        rowGroup: 'outRange'
      },
      {
        key: 'outMax',
        type: 'number',
        labelKey: 'cb.cfgOutMax',
        defaultValue: 100,
        min: -32768,
        max: 32767,
        step: 1,
        rowGroup: 'outRange'
      }
    ],
    isAvailable: () => true,
    isRecommended: (ctx) => ctx.activeOnboardIds.has('onboard_pot') || ctx.activeCompIds.has('soil-moisture'),
    validate: (cfg) => (Number(cfg.inMin) === Number(cfg.inMax) ? { key: 'cb.warnEqualRange' } : null),
    estimateSram: () => 0,
    summary: (cfg) => `${Number(cfg.inMin ?? 0)}..${Number(cfg.inMax ?? 1023)}→${Number(cfg.outMin ?? 0)}..${Number(cfg.outMax ?? 100)}`
  },
  {
    id: 'moving_average',
    category: 'signal',
    tier: 'L2',
    layer: 'universal',
    icon: '〰',
    color: '#6366f1',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgFilterName',
        placeholder: 'sensorAvg',
        defaultValue: 'sensorAvg',
        format: 'ident',
        fallbackIdent: 'sensorAvg',
        rowGroup: 'avg'
      },
      {
        key: 'windowSize',
        type: 'select',
        labelKey: 'cb.cfgWindowSize',
        defaultValue: '8',
        options: [
          { value: '4', label: '4 samples' },
          { value: '8', label: '8 samples' },
          { value: '16', label: '16 samples' }
        ],
        rowGroup: 'avg'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: (cfg) => Number(cfg.windowSize || 8) * 2 + 6,
    summary: (cfg) => `N=${Number(cfg.windowSize || 8)}`
  },
  {
    id: 'hysteresis',
    category: 'signal',
    tier: 'L2',
    layer: 'universal',
    icon: '🎚',
    color: '#f97316',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgVarName',
        placeholder: 'alarm',
        defaultValue: 'alarm',
        format: 'ident',
        fallbackIdent: 'alarm'
      },
      {
        key: 'highTh',
        type: 'number',
        labelKey: 'cb.cfgHighTh',
        defaultValue: (ctx) => (ctx.board.mcu === 'atmega328p' ? 600 : 2400),
        min: -32768,
        max: 32767,
        step: 10,
        rowGroup: 'hyst'
      },
      {
        key: 'lowTh',
        type: 'number',
        labelKey: 'cb.cfgLowTh',
        defaultValue: (ctx) => (ctx.board.mcu === 'atmega328p' ? 550 : 2200),
        min: -32768,
        max: 32767,
        step: 10,
        rowGroup: 'hyst'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: (cfg) => (Number(cfg.lowTh) >= Number(cfg.highTh) ? { key: 'cb.warnHystOrder' } : null),
    estimateSram: () => 1,
    summary: (cfg) => `${Number(cfg.lowTh ?? 550)} / ${Number(cfg.highTh ?? 600)}`
  },
  {
    id: 'slew_ramp',
    category: 'signal',
    tier: 'L2',
    layer: 'universal',
    icon: '📐',
    color: '#84cc16',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgRampName',
        placeholder: 'outputRamp',
        defaultValue: 'outputRamp',
        format: 'ident',
        fallbackIdent: 'outputRamp'
      },
      {
        key: 'stepSize',
        type: 'number',
        labelKey: 'cb.cfgStepSize',
        defaultValue: 5,
        min: 1,
        max: 500,
        step: 1,
        rowGroup: 'ramp'
      },
      {
        key: 'intervalMs',
        type: 'number',
        labelKey: 'cb.cfgIntervalMs',
        defaultValue: 20,
        min: 5,
        max: 5000,
        step: 5,
        rowGroup: 'ramp'
      }
    ],
    isAvailable: () => true,
    isRecommended: (ctx) => ctx.activeCompIds.has('sg90-180') || ctx.activeCompIds.has('tb6612fng'),
    validate: () => null,
    estimateSram: () => 8,
    summary: (cfg) => `±${Number(cfg.stepSize || 5)} / ${Number(cfg.intervalMs || 20)}ms`
  },

  // --- 6. OUTPUT, DIAGNOSTICS & SAFETY ---
  {
    id: 'telemetry',
    category: 'output_safety',
    tier: 'L1',
    layer: 'universal',
    icon: '📈',
    color: '#64748b',
    maxInstances: 1,
    configSchema: [
      {
        key: 'intervalMs',
        type: 'number',
        labelKey: 'cb.cfgIntervalMs',
        defaultValue: 250,
        min: 50,
        max: 60000,
        step: 50,
        rowGroup: 'telemetry'
      },
      {
        key: 'format',
        type: 'select',
        labelKey: 'cb.cfgFormat',
        defaultValue: 'plotter',
        options: [
          { value: 'plotter', labelKey: 'cb.cfgFormatPlotter' },
          { value: 'log', labelKey: 'cb.cfgFormatLog' }
        ],
        rowGroup: 'telemetry'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: () => 4,
    summary: (cfg) => `${Number(cfg.intervalMs || 250)}ms · ${cfg.format === 'log' ? 'Log' : 'Plot'}`
  },
  {
    id: 'status_codes',
    category: 'output_safety',
    tier: 'L2',
    layer: 'universal',
    icon: '🏷',
    color: '#f59e0b',
    maxInstances: 1,
    configSchema: [
      {
        key: 'codes',
        type: 'list',
        labelKey: 'cb.cfgStatusCodes',
        placeholder: 'OK, TIMEOUT, RANGE, BUS',
        defaultValue: 'OK, TIMEOUT, RANGE, BUS',
        format: 'upper_list',
        maxItems: 8
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: () => 1,
    summary: (cfg) => `(${parseUpperList(cfg.codes, ['OK', 'TIMEOUT', 'RANGE', 'BUS'], 8).length})`
  },
  {
    id: 'safety_guard',
    category: 'output_safety',
    tier: 'L2',
    layer: 'universal',
    icon: '🛡',
    color: '#ef4444',
    maxInstances: 1,
    configSchema: [
      {
        key: 'varName',
        type: 'text',
        labelKey: 'cb.cfgVarName',
        placeholder: 'outputArmed',
        defaultValue: 'outputArmed',
        format: 'ident',
        fallbackIdent: 'outputArmed',
        rowGroup: 'guard'
      },
      {
        key: 'timeoutMs',
        type: 'number',
        labelKey: 'cb.cfgTimeoutMs',
        defaultValue: 0,
        min: 0,
        max: 60000,
        step: 500,
        rowGroup: 'guard'
      }
    ],
    isAvailable: () => true,
    isRecommended: (ctx) => ctx.activeCompIds.has('ch9329') || ctx.activeCompIds.has('tb6612fng'),
    validate: () => null,
    estimateSram: (cfg) => (Number(cfg.timeoutMs || 0) > 0 ? 5 : 1),
    summary: (cfg) => {
      const ms = Number(cfg.timeoutMs || 0);
      return ms > 0 ? `${String(cfg.varName || 'outputArmed')} (${ms}ms)` : String(cfg.varName || 'outputArmed');
    }
  }
];
