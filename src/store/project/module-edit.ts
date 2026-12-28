// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One module of the project: find it, change it
import { getCompDef } from '../../core/hardware';
import { project } from '../../core/project-state';
import type { ActiveComponentInstance, ComponentDef, EditableInstance, ProjectState } from '../../types';
import { changeProject, type ChangeOptions, type ProjectChange } from './change';

/** Changes one module; does nothing when it is gone. */
export function editModule(instanceId: string, edit: (inst: EditableInstance, p: ProjectState) => void, opts?: ChangeOptions<void>): ProjectChange<void> {
  return changeProject((p) => {
    const inst = p.active.find((i) => i.instanceId === instanceId);
    if (inst) edit(inst, p);
  }, opts);
}

/** The module and its definition, to read. */
export const findModule = (instanceId: string): { inst: ActiveComponentInstance; def: ComponentDef } | null => {
  const inst = project.active.find((i) => i.instanceId === instanceId);
  const def = inst && getCompDef(inst.compId);
  return def ? { inst, def } : null;
};
