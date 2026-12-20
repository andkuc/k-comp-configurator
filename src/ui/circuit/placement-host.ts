// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Click-to-Place Host for Discrete Parts (#71): ghost preview (next reference designator, parameters of the last
// placed part), commit with `workbenchPos` and selection. The circuit controller passes in its document access.
// New parts start turned per graphic kind (#72 follow-up): pin 1 on top, current flowing top to bottom.
import { addDiscretePart, createEmptyCircuit, getDiscretePartDef } from '../../core/circuit';
import { SVG_NS } from '../../core/constants';
import type { AddDiscretePartOptions } from '../../core/circuit';
import type { CircuitDocument, DiscreteGraphicKind, DiscretePartDef } from '../../types';
import { rotatedRectBounds, type PlacementBounds } from '../workbench/placement/geometry';
import type { DiscreteGhostPreview, DiscretePlacementHost } from '../workbench/placement/target-discrete';
import { getCircuitPartWorkbenchPos } from './canvas-layer';
import { CIRCUIT_PART_H, CIRCUIT_PART_W, renderFramelessCircuitPartSvg } from './part-svg';

export interface DiscretePlacementDeps {
  /** The circuit of the active board, or `null` when there is none yet (never created by a preview). */
  getDoc(): CircuitDocument | null;
  /** The circuit of the active board, created empty when missing (only right before a commit). */
  ensureDoc(): CircuitDocument | null;
  /** Commits `next` with one undo step and selects `partId` in the circuit inspector. */
  commit(next: CircuitDocument, partId: string): void;
  select(partId: string): void;
  isLightTheme(): boolean;
}

const GHOST_PART_ID = 'placement-ghost';

/**
 * Rotation a new part starts with, per graphic kind (exhaustive: a new kind has to decide). 90° turns the drawing
 * so its first pin is on top and the pins read top to bottom: two-pin parts stand upright (anode / + on top),
 * parts with legs at the bottom lie with the legs to the left (transistors C–B–E, MOSFET G–D–S, regulator
 * IN–GND–OUT, potentiometer A–wiper–B, headers and terminals pin 1 first). The relay (coil left, contacts right),
 * DIP ICs (pin rows top and bottom, as in the datasheet) and the single-probe test point keep 0°.
 */
export const START_ROTATION: Readonly<Record<DiscreteGraphicKind, 0 | 90>> = {
  'resistor-axial': 90,
  'capacitor-ceramic': 90,
  'capacitor-elec': 90,
  inductor: 90,
  led: 90,
  diode: 90,
  buzzer: 90,
  button: 90,
  'bjt-npn': 90,
  'bjt-pnp': 90,
  nmos: 90,
  regulator: 90,
  potentiometer: 90,
  switch: 90,
  'rgb-led': 90,
  'pin-header': 90,
  terminal: 90,
  relay: 0,
  'opamp-quad': 0,
  'generic-ic': 0,
  testpoint: 0
};

/** Rotation a new part of `def` starts with (ghost and immediate add). */
export function getStartRotation(def: DiscretePartDef): number {
  return START_ROTATION[def.graphicKind] ?? 0;
}

/** Parameters (and package) copied from the last placed part of the same type. */
function copiedOptions(doc: CircuitDocument, defId: string, copyFrom: string | null): AddDiscretePartOptions {
  const src = copyFrom ? doc.parts.find((p) => p.id === copyFrom && p.partDefId === defId) : null;
  if (!src) return {};
  return {
    params: { ...src.params },
    ...(src.preferredPackageId ? { preferredPackageId: src.preferredPackageId } : {})
  };
}

function partBounds(doc: CircuitDocument): PlacementBounds[] {
  return doc.parts.map((p, idx) => {
    const pos = getCircuitPartWorkbenchPos(p, idx);
    return rotatedRectBounds({ x: pos.x, y: pos.y, w: CIRCUIT_PART_W, h: CIRCUIT_PART_H }, p.rotation || 0);
  });
}

export function createDiscretePlacementHost(deps: DiscretePlacementDeps): DiscretePlacementHost {
  const knownDef = (defId: string) => getDiscretePartDef(defId, deps.getDoc()?.customParts);

  return {
    has: (defId) => Boolean(knownDef(defId)),
    existing(partIds) {
      const ids = new Set((deps.getDoc()?.parts || []).map((p) => p.id));
      return partIds.filter((id) => ids.has(id));
    },
    preview(defId, copyFrom): DiscreteGhostPreview | null {
      const doc = deps.getDoc() || createEmptyCircuit('placement-preview');
      const def = getDiscretePartDef(defId, doc.customParts);
      if (!def) return null;
      // The same call as the commit, so reference designator and value label match what will be created.
      const { part } = addDiscretePart(doc, defId, copiedOptions(doc, defId, copyFrom));
      const lightTheme = deps.isLightTheme();
      return {
        refDes: part.refDes,
        size: { w: CIRCUIT_PART_W, h: CIRCUIT_PART_H },
        startRotation: getStartRotation(def),
        obstacles: partBounds(doc),
        renderGhost(rotation: number): SVGGElement {
          const g = document.createElementNS(SVG_NS, 'g');
          g.setAttribute('class', 'circuit-ghost');
          g.innerHTML = renderFramelessCircuitPartSvg({ ...part, id: GHOST_PART_ID, rotation }, def, {
            selected: false,
            lightTheme,
            pendingPinKey: null
          });
          return g;
        }
      };
    },
    place(defId, pos, rotation, copyFrom) {
      const doc = deps.ensureDoc();
      if (!doc || !getDiscretePartDef(defId, doc.customParts)) return null;
      const res = addDiscretePart(doc, defId, {
        ...copiedOptions(doc, defId, copyFrom),
        workbenchPos: { x: Math.round(pos.x), y: Math.round(pos.y) },
        rotation
      });
      deps.commit(res.doc, res.part.id);
      return res.part.id;
    },
    addImmediately(defId) {
      const doc = deps.ensureDoc();
      if (!doc || !getDiscretePartDef(defId, doc.customParts)) return;
      const def = getDiscretePartDef(defId, doc.customParts);
      const res = addDiscretePart(doc, defId, def ? { rotation: getStartRotation(def) } : {});
      deps.commit(res.doc, res.part.id);
    },
    select: (partId) => deps.select(partId)
  };
}
