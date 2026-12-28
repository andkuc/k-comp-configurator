// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The name of the project: as the user wrote it, and as part of a file name
import { getActiveBoard } from '../boards';
import { state } from './state';

export function getCleanProjectName(): string {
  return (state.projectName || '').trim();
}

export function getProjectSlug(fallback: string = getActiveBoard().id): string {
  const clean = getCleanProjectName()
    .toLowerCase()
    .replace(/[ä]/g, 'ae').replace(/[ö]/g, 'oe').replace(/[ü]/g, 'ue').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}
