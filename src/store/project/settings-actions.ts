// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Settings of the project: code profile, carrier, modes of board parts, name and charter, view of the canvas
import { getActiveBoard } from '../../boards';
import { normalizeCodeProfile } from '../../core/code-profiles';
import { createEmptyProposal } from '../../core/proposal';
import type { ProjectProposal, ProjectState } from '../../types';
import { appBus } from '../bus';
import { setCarrier } from './apply';
import { changeProject } from './change';

export function setCodeProfile(profileId: string): void {
  changeProject((p) => { p.codeProfile = normalizeCodeProfile(profileId, getActiveBoard()); });
}

/** The breadboard under a board without one of its own. */
export function setCarrierEnabled(on: boolean): void {
  changeProject((p) => setCarrier(p, on), { beforeDraw: () => appBus.emit('viewport:resetFit') });
}

export function setOnboardVariant(onboardId: string, variantId: string): void {
  changeProject((p) => { p.onboardVariants[onboardId] = variantId; });
}

/** Texts are no steps: undo of the design leaves them alone. */
export function setProjectName(name: string): void {
  changeProject((p) => { p.projectName = name; }, { step: false });
}

export function editProposal(edit: (proposal: ProjectProposal) => void): void {
  changeProject((p) => edit(p.proposal), { step: false });
}

/** Emptying the charter is one, or a click on the wrong button would cost all of it. */
export function clearProposal(): void {
  changeProject((p) => { p.proposal = createEmptyProposal(); });
}

/** How the canvas looks and works is no step either. */
export function setViewSetting<K extends 'wireMode' | 'snapToGrid' | 'codeHints'>(key: K, value: ProjectState[K]): void {
  changeProject((p) => { p[key] = value; }, { step: false });
}
