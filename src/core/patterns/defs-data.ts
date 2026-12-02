// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Pattern Specifications — Input, Interrupts, Protocols & Data Structures
import type { PatternSpec } from '../../types';
import { getBoardInterruptPinOptions, parseIntList, resolveParserSourceLabel } from './validators';

export const INPUT_DATA_PATTERN_SPECS: ReadonlyArray<PatternSpec> = [
  // --- 3. INPUT, INTERRUPTS & PROTOCOLS ---
  {
    id: 'pin_interrupt',
    category: 'input',
    tier: 'L2',
    layer: 'universal',
    icon: '⚡',
    color: '#eab308',
    maxInstances: 2,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgIrqName',
        placeholder: 'irqEvent',
        defaultValue: (_ctx, idx) => (idx === 0 ? 'irqEvent' : 'irqEvent2'),
        format: 'ident',
        fallbackIdent: 'irqEvent',
        rowGroup: 'irq1'
      },
      {
        key: 'pin',
        type: 'select',
        labelKey: 'cb.cfgIrqPin',
        defaultValue: (ctx, idx) => {
          const opts = getBoardInterruptPinOptions(ctx);
          return (opts[idx] || opts[0])?.value || 'D2';
        },
        options: (ctx) => getBoardInterruptPinOptions(ctx),
        rowGroup: 'irq1'
      },
      {
        key: 'edge',
        type: 'select',
        labelKey: 'cb.cfgIrqEdge',
        defaultValue: 'FALLING',
        options: [
          { value: 'FALLING', label: 'FALLING' },
          { value: 'RISING', label: 'RISING' },
          { value: 'CHANGE', label: 'CHANGE' }
        ],
        rowGroup: 'irq2'
      },
      {
        key: 'mode',
        type: 'select',
        labelKey: 'cb.cfgIrqMode',
        defaultValue: 'flag',
        options: [
          { value: 'flag', labelKey: 'cb.cfgIrqModeFlag' },
          { value: 'counter', labelKey: 'cb.cfgIrqModeCounter' }
        ],
        rowGroup: 'irq2'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: (cfg) => (cfg.mode === 'counter' ? 2 : 1),
    summary: (cfg) => `${String(cfg.pin || 'D2')} · ${String(cfg.edge || 'FALLING')}`
  },
  {
    id: 'char_parser',
    category: 'input',
    tier: 'L2',
    layer: 'universal',
    icon: '💬',
    color: '#ec4899',
    maxInstances: 1,
    configSchema: [
      {
        key: 'source',
        type: 'select',
        labelKey: 'cb.cfgSource',
        defaultValue: 'auto',
        options: (ctx) => [
          { value: 'auto', label: `Auto (${resolveParserSourceLabel('auto', ctx)})` },
          { value: 'serial', label: 'Serial (USB)' },
          { value: 'hc12', label: 'HC-12 (hc12)' },
          { value: 'bt', label: 'HC-05 (btSerial)' },
          { value: 'cardkb', label: 'CardKB (I²C)' }
        ],
        rowGroup: 'parser'
      },
      {
        key: 'chars',
        type: 'list',
        labelKey: 'cb.cfgChars',
        placeholder: 'S, X, 1, 2',
        defaultValue: 'S, X, 1, 2',
        format: 'char_list',
        maxItems: 8,
        rowGroup: 'parser'
      }
    ],
    isAvailable: () => true,
    isRecommended: (ctx) =>
      ctx.activeCompIds.has('hc12') || ctx.activeCompIds.has('hc05') || ctx.activeCompIds.has('cardkb'),
    validate: (cfg, ctx) => {
      if (cfg.source === 'hc12' && !ctx.activeCompIds.has('hc12')) {
        return { key: 'cb.warnMissingHw', params: { hw: 'HC-12' } };
      }
      if (cfg.source === 'bt' && !ctx.activeCompIds.has('hc05')) {
        return { key: 'cb.warnMissingHw', params: { hw: 'HC-05' } };
      }
      if (cfg.source === 'cardkb' && !ctx.activeCompIds.has('cardkb')) {
        return { key: 'cb.warnMissingHw', params: { hw: 'CardKB' } };
      }
      return null;
    },
    estimateSram: () => 0,
    summary: (cfg, ctx) => resolveParserSourceLabel(cfg.source, ctx)
  },
  {
    id: 'line_parser',
    category: 'input',
    tier: 'L3',
    layer: 'universal',
    icon: '📝',
    color: '#d946ef',
    maxInstances: 1,
    configSchema: [
      {
        key: 'source',
        type: 'select',
        labelKey: 'cb.cfgSource',
        defaultValue: 'serial',
        options: [
          { value: 'serial', label: 'Serial (USB)' },
          { value: 'hc12', label: 'HC-12 (hc12)' },
          { value: 'bt', label: 'HC-05 (btSerial)' }
        ],
        rowGroup: 'lineParser'
      },
      {
        key: 'bufSize',
        type: 'number',
        labelKey: 'cb.cfgBufSize',
        defaultValue: 32,
        min: 16,
        max: 64,
        step: 4,
        rowGroup: 'lineParser'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: (cfg, ctx) => {
      if (cfg.source === 'hc12' && !ctx.activeCompIds.has('hc12')) {
        return { key: 'cb.warnMissingHw', params: { hw: 'HC-12' } };
      }
      if (cfg.source === 'bt' && !ctx.activeCompIds.has('hc05')) {
        return { key: 'cb.warnMissingHw', params: { hw: 'HC-05' } };
      }
      return null;
    },
    estimateSram: (cfg) => Number(cfg.bufSize || 32) + 2,
    summary: (cfg) => `${Number(cfg.bufSize || 32)} B`
  },

  // --- 4. DATA STRUCTURES ---
  {
    id: 'data_struct',
    category: 'data',
    tier: 'L2',
    layer: 'universal',
    icon: '📦',
    color: '#06b6d4',
    maxInstances: 1,
    configSchema: [
      {
        key: 'structName',
        type: 'text',
        labelKey: 'cb.cfgStructName',
        placeholder: 'SensorData',
        defaultValue: 'SensorData',
        format: 'ident',
        fallbackIdent: 'SensorData',
        rowGroup: 'struct'
      },
      {
        key: 'varName',
        type: 'text',
        labelKey: 'cb.cfgInstanceName',
        placeholder: 'measurement',
        defaultValue: 'measurement',
        format: 'ident',
        fallbackIdent: 'measurement',
        rowGroup: 'struct'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: () => 7,
    summary: (cfg) => String(cfg.structName || 'SensorData')
  },
  {
    id: 'ring_buffer',
    category: 'data',
    tier: 'L3',
    layer: 'universal',
    icon: '🔄',
    color: '#14b8a6',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgBufferName',
        placeholder: 'rxRing',
        defaultValue: 'rxRing',
        format: 'ident',
        fallbackIdent: 'rxRing',
        rowGroup: 'ring'
      },
      {
        key: 'capacity',
        type: 'number',
        labelKey: 'cb.cfgCapacity',
        defaultValue: 8,
        min: 4,
        max: 32,
        step: 2,
        rowGroup: 'ring'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: (cfg) => Number(cfg.capacity || 8) * 2 + 3,
    summary: (cfg) => `${Number(cfg.capacity || 8)}× int16`
  },
  {
    id: 'lookup_table',
    category: 'data',
    tier: 'L2',
    layer: 'universal',
    icon: '📋',
    color: '#0284c7',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgLutName',
        placeholder: 'curveLut',
        defaultValue: 'curveLut',
        format: 'ident',
        fallbackIdent: 'curveLut',
        rowGroup: 'lut'
      },
      {
        key: 'values',
        type: 'list',
        labelKey: 'cb.cfgLutValues',
        placeholder: '0, 16, 64, 144, 255',
        defaultValue: '0, 16, 64, 144, 255',
        format: 'int_list',
        min: 0,
        max: 255,
        maxItems: 32,
        rowGroup: 'lut'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: (cfg) => parseIntList(cfg.values, [0, 16, 64, 144, 255], 0, 255, 32).length,
    summary: (cfg) => `${parseIntList(cfg.values, [0, 16, 64, 144, 255], 0, 255, 32).length} vals`
  }
];
