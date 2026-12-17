// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Declarative 2-Layer PCB Manufacturing Design-Rule Presets (Fab Standard & Lab CNC Isolation Mill)
import type { FabProfileId, ShieldDesignRules } from '../../types';

export const FAB_STANDARD_RULES: Readonly<ShieldDesignRules> = {
  profileId: 'fab-standard-2layer',
  minTraceWidthUm: 200,
  defaultTraceWidthUm: 406,
  powerTraceWidthUm: 600,
  minClearanceUm: 200,
  minEdgeClearanceUm: 300,
  minViaDrillUm: 300,
  minViaDiameterUm: 600,
  defaultViaDrillUm: 508,
  defaultViaDiameterUm: 1016,
  minAnnularRingUm: 150,
  minDrillToDrillUm: 250,
  copperWeightOz: 1
};

export const LAB_CNC_RULES: Readonly<ShieldDesignRules> = {
  profileId: 'lab-cnc-mill',
  minTraceWidthUm: 600,
  defaultTraceWidthUm: 800,
  powerTraceWidthUm: 1200,
  minClearanceUm: 450,
  minEdgeClearanceUm: 500,
  minViaDrillUm: 800,
  minViaDiameterUm: 1800,
  defaultViaDrillUm: 800,
  defaultViaDiameterUm: 1800,
  minAnnularRingUm: 450,
  minDrillToDrillUm: 500,
  copperWeightOz: 1
};

export const DESIGN_RULE_PRESETS: Readonly<Record<Exclude<FabProfileId, 'custom'>, Readonly<ShieldDesignRules>>> = {
  'fab-standard-2layer': FAB_STANDARD_RULES,
  'lab-cnc-mill': LAB_CNC_RULES
};

export function getDesignRulesPreset(profileId: FabProfileId): ShieldDesignRules {
  if (profileId === 'lab-cnc-mill') return { ...LAB_CNC_RULES };
  return { ...FAB_STANDARD_RULES };
}
