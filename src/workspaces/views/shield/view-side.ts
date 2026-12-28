// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Solder-Side View (#73): Layer Draw Order & Front-Layer Dimming for the Mirrored 2D Shield Canvas
import type { CopperLayerId, MountingSide, ShieldLayerId } from '../../../types';
import type { ShieldPhase, ShieldToolId } from './tool-registry';

/** Opacity of F.* layers while the board is seen from the solder side. */
export const FRONT_LAYER_DIM_ALPHA = 0.35;

/** Of the session, which asks here for the layer on top itself. */
interface ViewSideStore {
  readonly viewFromBelow: boolean;
  readonly activeLayer: CopperLayerId;
  readonly canvasStyle: 'cad' | 'preview';
  readonly phase: ShieldPhase;
  readonly toolMode: ShieldToolId;
}

/** Copper layers back-to-front: the active layer on top, or B.Cu on top when viewed from below. */
export function copperLayerDrawOrder(store: ViewSideStore): ReadonlyArray<CopperLayerId> {
  if (store.viewFromBelow) return ['F.Cu', 'B.Cu'];
  return store.activeLayer === 'B.Cu' ? ['F.Cu', 'B.Cu'] : ['B.Cu', 'F.Cu'];
}

/** Graphic layers back-to-front (Edge.Cuts always last). */
export function graphicLayerDrawOrder(store: ViewSideStore): ReadonlyArray<ShieldLayerId> {
  return store.viewFromBelow
    ? ['F.Cu', 'F.SilkS', 'B.Cu', 'B.SilkS', 'Edge.Cuts']
    : ['B.Cu', 'B.SilkS', 'F.Cu', 'F.SilkS', 'Edge.Cuts'];
}

/**
 * Extra opacity for a layer in the solder-side view: F.* layers are dimmed in CAD mode, except the
 * copper layer the user is actively routing on (so routing on F.Cu from below stays readable).
 */
export function viewSideLayerAlpha(store: ViewSideStore, layer: ShieldLayerId): number {
  if (!store.viewFromBelow || store.canvasStyle !== 'cad' || !layer.startsWith('F.')) return 1;
  const routing = store.phase === 'route' || store.toolMode === 'route';
  if (routing && layer === store.activeLayer) return 1;
  return FRONT_LAYER_DIM_ALPHA;
}

/** Parts on the far side are drawn first, so the side facing the viewer ends up on top. */
export function partSideDrawRank(store: ViewSideStore, side: MountingSide): number {
  const facing: MountingSide = store.viewFromBelow ? 'bottom' : 'top';
  return side === facing ? 1 : 0;
}
