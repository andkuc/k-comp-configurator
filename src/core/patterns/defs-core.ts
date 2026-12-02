// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative Pattern Specifications — Structure & Timing (eva, toggle, fsm, step_seq, timer, oneshot)
import type { PatternSpec } from '../../types';
import { parseUpperList } from './validators';

export const CORE_PATTERN_SPECS: ReadonlyArray<PatternSpec> = [
  // --- 1. STRUCTURE & CONTROL FLOW ---
  {
    id: 'eva',
    category: 'structure',
    tier: 'L1',
    layer: 'universal',
    icon: '📐',
    color: '#a855f7',
    maxInstances: 1,
    configSchema: [],
    isAvailable: () => true,
    isRecommended: (ctx) => ctx.activeCompIds.size >= 1,
    validate: () => null,
    estimateSram: () => 0,
    summary: () => ''
  },
  {
    id: 'toggle',
    category: 'structure',
    tier: 'L1',
    layer: 'universal',
    icon: '🎛',
    color: '#22c55e',
    maxInstances: 1,
    configSchema: [
      {
        key: 'varName',
        type: 'text',
        labelKey: 'cb.cfgVarName',
        placeholder: 'isActive',
        defaultValue: 'isActive',
        format: 'ident',
        fallbackIdent: 'isActive'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: () => 1,
    summary: (cfg) => String(cfg.varName || 'isActive')
  },
  {
    id: 'fsm',
    category: 'structure',
    tier: 'L2',
    layer: 'universal',
    icon: '🔀',
    color: '#38bdf8',
    maxInstances: 1,
    configSchema: [
      {
        key: 'states',
        type: 'list',
        labelKey: 'cb.cfgStates',
        placeholder: 'IDLE, ACTIVE, ERROR',
        defaultValue: 'IDLE, ACTIVE, ERROR',
        format: 'upper_list',
        maxItems: 6
      },
      {
        key: 'varName',
        type: 'text',
        labelKey: 'cb.cfgFsmVarName',
        placeholder: 'systemState',
        defaultValue: 'systemState',
        format: 'ident',
        fallbackIdent: 'systemState'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => true,
    validate: () => null,
    estimateSram: () => 1,
    summary: (cfg) => `(${parseUpperList(cfg.states, ['IDLE', 'ACTIVE', 'ERROR']).length})`
  },
  {
    id: 'step_seq',
    category: 'structure',
    tier: 'L2',
    layer: 'universal',
    icon: '🪜',
    color: '#f43f5e',
    maxInstances: 1,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgSeqName',
        placeholder: 'seqStep',
        defaultValue: 'seqStep',
        format: 'ident',
        fallbackIdent: 'seqStep',
        rowGroup: 'seq'
      },
      {
        key: 'steps',
        type: 'number',
        labelKey: 'cb.cfgSteps',
        defaultValue: 4,
        min: 2,
        max: 8,
        step: 1,
        rowGroup: 'seq'
      }
    ],
    isAvailable: () => true,
    isRecommended: (ctx) => ctx.activeCompIds.has('tb6612fng'),
    validate: () => null,
    estimateSram: () => 2,
    summary: (cfg) => `${Number(cfg.steps || 4)}×`
  },

  // --- 2. TIMING (NON-BLOCKING) ---
  {
    id: 'timer',
    category: 'timing',
    tier: 'L1',
    layer: 'universal',
    icon: '⏱',
    color: '#f59e0b',
    maxInstances: 3,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgTimerName',
        placeholder: 'tick',
        defaultValue: (_ctx, idx) => (['tick', 'sensor', 'display'][idx] || `timer${idx + 1}`),
        format: 'ident',
        fallbackIdent: 'tick',
        rowGroup: 'timer'
      },
      {
        key: 'intervalMs',
        type: 'number',
        labelKey: 'cb.cfgIntervalMs',
        defaultValue: (_ctx, idx) => ([250, 500, 100][idx] || 250),
        min: 10,
        max: 60000,
        step: 50,
        rowGroup: 'timer'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => true,
    validate: () => null,
    estimateSram: () => 4,
    summary: (cfg) => `${Number(cfg.intervalMs || 250)}ms`
  },
  {
    id: 'oneshot',
    category: 'timing',
    tier: 'L2',
    layer: 'universal',
    icon: '⏳',
    color: '#fb923c',
    maxInstances: 2,
    configSchema: [
      {
        key: 'name',
        type: 'text',
        labelKey: 'cb.cfgTimerName',
        placeholder: 'timeout',
        defaultValue: (_ctx, idx) => (idx === 0 ? 'timeout' : 'cooldown'),
        format: 'ident',
        fallbackIdent: 'timeout',
        rowGroup: 'oneshot'
      },
      {
        key: 'durationMs',
        type: 'number',
        labelKey: 'cb.cfgDurationMs',
        defaultValue: (_ctx, idx) => (idx === 0 ? 2500 : 1000),
        min: 50,
        max: 60000,
        step: 100,
        rowGroup: 'oneshot'
      }
    ],
    isAvailable: () => true,
    isRecommended: () => false,
    validate: () => null,
    estimateSram: () => 5,
    summary: (cfg) => `${Number(cfg.durationMs || 2500)}ms`
  }
];
