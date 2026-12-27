// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Pattern Specifications — Layer 2 Dynamic Hardware-Context Patterns (DriverPack-capability scoped)
import type { BatteryMonitor, PatternEvalContext, PatternSpec } from '../../types';

function packHasAnyDriver(ctx: PatternEvalContext, driverIds: ReadonlyArray<string>): boolean {
  const pack = ctx.driverPack;
  if (!pack) return false;
  return pack.drivers.some((d) => driverIds.includes(d.driverId));
}

/** The limit of the battery monitor in volts: set by hand, or the calculated one. */
export function batteryWarnV(cfg: Record<string, unknown>, monitor: BatteryMonitor): number {
  const byHand = Number(cfg.warnMv) / 1000;
  return byHand > 0 ? byHand : monitor.warnV;
}

export const HW_CONTEXT_PATTERN_SPECS: ReadonlyArray<PatternSpec> = [
  {
    id: 'kcomp_btn_callbacks',
    category: 'hw_context',
    tier: 'L1',
    layer: 'hw_context',
    icon: '🔘',
    color: '#10b981',
    maxInstances: 1,
    requiredDrivers: ['button_start', 'button_select'],
    configSchema: [
      {
        key: 'buttons',
        type: 'select',
        labelKey: 'cb.cfgButtons',
        defaultValue: 'both',
        options: [
          { value: 'both', label: 'START + SELECT' },
          { value: 'start', label: 'START' },
          { value: 'select', label: 'SELECT' }
        ]
      }
    ],
    isAvailable: (ctx) =>
      packHasAnyDriver(ctx, ['button_start', 'button_select']) &&
      (ctx.activeOnboardIds.has('onboard_start') || ctx.activeOnboardIds.has('onboard_select')),
    isRecommended: (ctx) =>
      packHasAnyDriver(ctx, ['button_start', 'button_select']) &&
      (ctx.activeOnboardIds.has('onboard_start') || ctx.activeOnboardIds.has('onboard_select')),
    validate: (_cfg, ctx) => {
      if (!packHasAnyDriver(ctx, ['button_start', 'button_select'])) return { key: 'cb.warnWrongProfile' };
      if (!ctx.activeOnboardIds.has('onboard_start') && !ctx.activeOnboardIds.has('onboard_select')) {
        return { key: 'cb.warnNoButtons' };
      }
      return null;
    },
    estimateSram: () => 0,
    summary: (cfg) => (cfg.buttons === 'start' ? 'START' : cfg.buttons === 'select' ? 'SELECT' : 'START+SEL')
  },
  {
    id: 'kcomp_oled_grid',
    category: 'hw_context',
    tier: 'L2',
    layer: 'hw_context',
    icon: '🧩',
    color: '#0ea5e9',
    maxInstances: 1,
    requiredDrivers: ['oled_grid'],
    configSchema: [
      {
        key: 'cols',
        type: 'number',
        labelKey: 'cb.cfgCols',
        defaultValue: 3,
        min: 2,
        max: 16,
        step: 1,
        rowGroup: 'gridDim'
      },
      {
        key: 'rows',
        type: 'number',
        labelKey: 'cb.cfgRows',
        defaultValue: 3,
        min: 2,
        max: 8,
        step: 1,
        rowGroup: 'gridDim'
      },
      {
        key: 'cellSize',
        type: 'number',
        labelKey: 'cb.cfgCellPx',
        defaultValue: 20,
        min: 6,
        max: 30,
        step: 1,
        rowGroup: 'gridDim'
      },
      {
        key: 'cursor',
        type: 'checkbox',
        labelKey: 'cb.cfgShowCursor',
        defaultValue: true
      }
    ],
    isAvailable: (ctx) => packHasAnyDriver(ctx, ['oled_grid']) && ctx.activeOnboardIds.has('onboard_oled'),
    isRecommended: (ctx) => packHasAnyDriver(ctx, ['oled_grid']) && ctx.activeOnboardIds.has('onboard_oled'),
    validate: (_cfg, ctx) => {
      if (!packHasAnyDriver(ctx, ['oled_grid'])) return { key: 'cb.warnWrongProfile' };
      if (!ctx.activeOnboardIds.has('onboard_oled')) return { key: 'cb.warnNoOled' };
      return null;
    },
    estimateSram: (cfg) => {
      const cols = Number(cfg.cols || 3);
      const rows = Number(cfg.rows || 3);
      return Math.ceil((cols * rows) / 2) + 20;
    },
    summary: (cfg) => `${Number(cfg.cols || 3)}×${Number(cfg.rows || 3)}`
  },
  {
    id: 'joy_4way',
    category: 'hw_context',
    tier: 'L1',
    layer: 'hw_context',
    icon: '🕹',
    color: '#34d399',
    maxInstances: 1,
    requiredDrivers: ['joystick'],
    configSchema: [
      {
        key: 'threshold',
        type: 'number',
        labelKey: 'cb.cfgThreshold',
        defaultValue: 250,
        min: 50,
        max: 480,
        step: 10
      }
    ],
    isAvailable: (ctx) => packHasAnyDriver(ctx, ['joystick']) && ctx.activeOnboardIds.has('onboard_joystick'),
    isRecommended: (ctx) => packHasAnyDriver(ctx, ['joystick']) && ctx.activeOnboardIds.has('onboard_joystick'),
    validate: (_cfg, ctx) => {
      if (!packHasAnyDriver(ctx, ['joystick'])) return { key: 'cb.warnWrongProfile' };
      if (!ctx.activeOnboardIds.has('onboard_joystick')) return { key: 'cb.warnNoJoystick' };
      return null;
    },
    estimateSram: () => 1,
    summary: (cfg) => `±${Number(cfg.threshold || 250)}`
  },
  {
    id: 'ir_switch',
    category: 'hw_context',
    tier: 'L2',
    layer: 'hw_context',
    icon: '📡',
    color: '#818cf8',
    maxInstances: 1,
    requiredDrivers: ['ir_receiver_21_button'],
    configSchema: [],
    isAvailable: (ctx) => packHasAnyDriver(ctx, ['ir_receiver_21_button']) && ctx.activeCompIds.has('ir-rx'),
    isRecommended: (ctx) => packHasAnyDriver(ctx, ['ir_receiver_21_button']) && ctx.activeCompIds.has('ir-rx'),
    validate: (_cfg, ctx) => {
      if (!packHasAnyDriver(ctx, ['ir_receiver_21_button'])) return { key: 'cb.warnWrongProfile' };
      if (!ctx.activeCompIds.has('ir-rx')) return { key: 'cb.warnMissingHw', params: { hw: 'IR Receiver' } };
      return null;
    },
    estimateSram: () => 0,
    summary: () => 'NEC'
  },
  {
    id: 'battery_monitor',
    category: 'hw_context',
    tier: 'L2',
    layer: 'hw_context',
    icon: '🔋',
    color: '#f59e0b',
    maxInstances: 1,
    configSchema: [
      {
        key: 'warnMv',
        type: 'number',
        labelKey: 'cb.cfgWarnMv',
        defaultValue: 0,
        min: 0,
        max: 30000,
        step: 100
      }
    ],
    isAvailable: (ctx) => Boolean(ctx.batteryMonitor),
    isRecommended: (ctx) => Boolean(ctx.batteryMonitor),
    validate: (_cfg, ctx) => {
      if (!ctx.batteryMonitor) return { key: 'cb.warnNoBattery' };
      const canDraw = ctx.codeProfile === 'board-driver-cpp' && packHasAnyDriver(ctx, ['oled']);
      return canDraw && !ctx.activeOnboardIds.has('onboard_oled') ? { key: 'cb.warnBatteryNoOled' } : null;
    },
    estimateSram: () => 12,
    summary: (cfg, ctx) => (ctx.batteryMonitor ? `< ${batteryWarnV(cfg, ctx.batteryMonitor).toFixed(1)} V` : '')
  }
];
