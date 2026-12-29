// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// What a design comes to, as plain data: its project file, all that is worked out from it, and its sketches (#210).
// Needs neither a page nor Vitest.
import { boardOf } from '../../boards';
import { CODE_PROFILES, getSupportedProfiles } from '../../core/code-profiles';
import { buildSketchString } from '../../core/codegen';
import { APP_VERSION } from '../../core/constants';
import { deriveWorkspace } from '../../core/derive-workspace';
import { projectStore } from '../../store';
import { serializeProjectDocument, startProject } from '../../store/project';
import type { DerivedWorkspace, ProjectDocument } from '../../types';
import { state } from '../helpers/project-state';

/** Without the version of the app, which stands in project files and sketches: a release changes no design. */
export interface DesignRecord {
  readonly project: Omit<ProjectDocument, 'appVersion'>;
  readonly results: Omit<DerivedWorkspace, 'board'>;
  /** One for each code profile of the board: file name → text. */
  readonly sketches: Readonly<Record<string, string>>;
}

/** The project the app starts with: kept when this file is loaded, before anybody changes something. */
const UNTOUCHED = JSON.stringify(state);

/** The app right after its start on this board. Nothing of the design before is left, and IDs count from 1 again. */
export function startFresh(boardId: string): void {
  Object.assign(state, JSON.parse(UNTOUCHED));
  startProject(boardId, Boolean(boardOf({ boardId }).carrier?.defaultEnabled));
  projectStore.reset();
}

const withoutVersion = (sketch: string): string => sketch.replace(`K-Comp Configurator ${APP_VERSION}`, 'K-Comp Configurator');

function sketchesOf(): Record<string, string> {
  return Object.fromEntries(getSupportedProfiles(boardOf(state)).map(({ id }) => {
    const design = { ...state, codeProfile: id };
    return [`sketch.${id}${CODE_PROFILES[id].fileExt}`, withoutVersion(buildSketchString(design, deriveWorkspace(design)))];
  }));
}

/** Records the design that is open. */
export function recordDesign(): DesignRecord {
  const { appVersion: _version, ...project } = serializeProjectDocument();
  const { board: _board, ...results } = projectStore.getDerived();
  return { project, results, sketches: sketchesOf() };
}
