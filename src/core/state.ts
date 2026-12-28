// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project for everybody who reads it. It changes through the actions in `src/store/project/` only, and what the UI remembers
// beside it is not here (#54): shared things are in `src/store/ui-session.ts`, all others belong to the file that needs them.
// Every import of this module counts against [STATE-RATCHET].
import type { ProjectView } from '../types';
import { project } from './project-state';

export const state: ProjectView = project;
