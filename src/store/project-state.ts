// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The project, open for writing. `src/store/project/` alone imports it (`[PROJECT-WRITE]` in check:arch), because every change
// has to go through `changeProject()`. Whoever reads takes `state` from ./state, the same object behind a read-only type.
import { DEFAULT_BOARD_ID } from '../boards';
import { createEmptyProposal } from '../core/proposal';
import type { ProjectState } from '../types';

export const project: ProjectState = {
  boardId: DEFAULT_BOARD_ID,
  codeProfile: 'board-driver-cpp',
  carrierEnabled: false,
  powerRailMode: 'smart',
  onboard: {},
  onboardVariants: {},
  active: [],
  codeBlocks: [],
  circuit: null,
  shield: null,
  projectName: '',
  proposal: createEmptyProposal(),
  wireMode: 'smart',
  snapToGrid: true,
  codeHints: true,
  nextInst: 1,
  nextBlockInst: 1
};
