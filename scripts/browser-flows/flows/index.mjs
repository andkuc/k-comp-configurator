// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// All flows, in the order in which they run
import autoSave from './auto-save.mjs';
import boardSwitch from './board-switch.mjs';
import foreignProject from './foreign-project.mjs';
import oneSelection from './one-selection.mjs';
import placeAndDrag from './place-and-drag.mjs';
import policy from './policy.mjs';
import shield from './shield.mjs';
import undoRedo from './undo-redo.mjs';
import unexpectedError from './unexpected-error.mjs';

export const FLOWS = Object.freeze([placeAndDrag, undoRedo, autoSave, boardSwitch, oneSelection, shield, foreignProject, policy, unexpectedError]);
