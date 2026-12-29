// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Project files as they come from outside: complete ones, and what the reader says of a wrong one (#211)
import { PROJECT_SCHEMA_ID, readProject } from '../../core/format/project-format';
import { FormatError } from '../../core/format/shape';
import { SHIELD_FORMAT } from '../../core/format/shield-format';
import type { ProjectDocument, ProjectNode, ShieldDocument } from '../../types';

/** What a file or a link makes of a value. */
export const viaJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A complete project with one board; `node` is what matters to the test. */
export function projectFile(node: Partial<ProjectNode> & Pick<ProjectNode, 'boardId'>, project: Partial<ProjectDocument> = {}): ProjectDocument {
  return {
    schema: PROJECT_SCHEMA_ID,
    appVersion: '0.5.0',
    name: '',
    nodes: [{
      id: 'node_0',
      codeProfile: 'board-driver-cpp',
      carrierId: null,
      powerDistribution: 'smart',
      onboard: {},
      modules: [],
      codeBlocks: [],
      ...node
    }],
    links: [],
    uiPrefs: { wireMode: 'smart', snapToGrid: true, codeHints: true },
    ...project
  };
}

/** The Shield after saving and opening. */
export const reloadShield = (shield: ShieldDocument): ShieldDocument => SHIELD_FORMAT.read(viaJson(shield), 'shield');

/** `place: what is expected there`, or `null` for a document that may come in. */
export function complaintAbout(read: () => unknown): string | null {
  try {
    read();
    return null;
  } catch (err) {
    if (err instanceof FormatError) return `${err.place}: ${err.expected}`;
    throw err;
  }
}

export const complaintAboutProject = (raw: unknown): string | null => complaintAbout(() => readProject(raw));
