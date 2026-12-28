// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The name of a project: as the user wrote it, and as part of a file name
import type { ProjectView } from '../types';

type NamedProject = Pick<ProjectView, 'projectName'>;

export function getCleanProjectName({ projectName }: NamedProject): string {
  return (projectName || '').trim();
}

/** `fallback`: the file name of a project without a name. */
export function getProjectSlug(project: NamedProject, fallback: string): string {
  const clean = getCleanProjectName(project)
    .toLowerCase()
    .replace(/[ä]/g, 'ae').replace(/[ö]/g, 'oe').replace(/[ü]/g, 'ue').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}
