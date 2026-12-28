// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Live Workspace Context Collector (Reads Existing Read-Only Store/Bus Contracts, Zero DOM)
import { CATALOG } from '../../catalog';
import { state } from '../../store/state';
import {
  getDriverForComponent,
  getDriverPackForProfile,
  getLocalizedDriverEntry,
  isDriverPackL10nLoaded,
  loadDriverPackL10n
} from '../../catalog/driver-pack-registry';
import { appBus, projectStore, settingsStore } from '../../store';
import { deviceSession } from '../../services';
import { getLocale } from '../../i18n/index';
import { aiStore } from './ai-store';
import { buildAiContextPacket } from './context-builder';
import type {
  AiCompileSnapshot,
  AiContextPacket,
  AiPlacedModuleInfo
} from './types';

let latestCompileSnapshot: AiCompileSnapshot | null = null;
let activeWorkspaceId = 'hardware';
let customCodeDraft = '';

export function recordCompileSnapshot(snap: AiCompileSnapshot): void {
  latestCompileSnapshot = snap;
}

export function getLatestCompileSnapshot(): AiCompileSnapshot | null {
  return latestCompileSnapshot;
}

export function setActiveWorkspaceForAi(workspaceId: string): void {
  activeWorkspaceId = workspaceId || 'hardware';
}

export function getCustomCodeDraft(): string {
  return customCodeDraft;
}

export function setCustomCodeDraft(code: string): void {
  customCodeDraft = code;
}

export function collectLiveAiContextPacket(): AiContextPacket {
  const derived = projectStore.getDerived();
  const locale = getLocale();
  const pack = getDriverPackForProfile(state.codeProfile, derived.board.mcu, derived.board.defaultDriverPackId);

  // Trigger background l10n warm-up if needed without blocking synchronous preview
  if (pack && !isDriverPackL10nLoaded(pack.packId, locale)) {
    void loadDriverPackL10n(pack.packId, locale);
  }

  const catalogById = new Map(CATALOG.components.map((c) => [c.id, c]));
  const activeModules: AiPlacedModuleInfo[] = (state.active || []).map((inst) => {
    const def = catalogById.get(inst.compId);
    const driver = getDriverForComponent(inst.compId, state.codeProfile, derived.board.mcu, derived.board.defaultDriverPackId);
    const driverL10n = driver && pack ? getLocalizedDriverEntry(pack.packId, driver.driverId, locale) : null;
    const pins: Record<string, string> = {};
    let inferredRail: string | null = null;
    for (const [k, v] of Object.entries(inst.pinMap || {})) {
      if (typeof v === 'string' && v.trim()) {
        pins[k] = v;
        if (/3V3/i.test(v)) inferredRail = '3V3';
        else if (/5V/i.test(v)) inferredRail = '5V';
      }
    }
    for (const [k, netId] of Object.entries(inst.supplyNets ?? {})) {
      pins[k] = `${state.circuit?.nets.find((n) => n.id === netId)?.label ?? netId} (circuit net, separate supply)`;
    }
    return {
      instanceId: inst.instanceId,
      compId: inst.compId,
      name: def?.friendlyName || def?.name || inst.compId,
      interfaceName: def?.interface || '',
      i2cAddr: inst.i2cAddrOverride || def?.i2cAddr || null,
      powerRail: inferredRail,
      pins,
      driver,
      driverL10n
    };
  });

  const onboardEnabled = Object.entries(state.onboard || {})
    .filter(([, enabled]) => Boolean(enabled))
    .map(([id]) => id);

  let generatedSketch = '';
  try {
    generatedSketch = appBus.invoke('codegen:getSketch') || '';
  } catch {
    generatedSketch = '';
  }

  const serialLines = deviceSession
    .getEntries()
    .slice(-30)
    .map((e) => (e.dir === 'tx' ? `> ${e.text}` : e.text));

  return buildAiContextPacket({
    derived,
    activeModules,
    onboardEnabled,
    codeProfile: state.codeProfile,
    codeBlocks: state.codeBlocks || [],
    generatedSketch,
    skillPreset: settingsStore.getPreset(),
    locale,
    activeWorkspace: activeWorkspaceId,
    projectName: state.projectName,
    compileSnapshot: latestCompileSnapshot,
    serialLines,
    customCode: customCodeDraft,
    selection: aiStore.get().contextSelection
  });
}
