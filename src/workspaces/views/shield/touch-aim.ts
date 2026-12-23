// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Aiming with a Finger (#96): placing, routing, drawing and measuring tools need a point, and the finger covers it. While it
// drags, a crosshair above it shows the point, lifting sets it. A tap sets the point under the finger, on a pad in reach.
import type { ResolvedPad } from '../../../core/shield';
import type { DragHandlers } from '../../../ui/input/drags';
import type { ClientPoint } from '../../../ui/input/gestures';
import type { ShieldInteractionController } from './interaction';
import { resolveShieldHoverTooltip } from './interaction-tools';
import { isDrawTool } from './session-graphics';
import type { ShieldSessionStore } from './session-store';
import { nearestCopper, nearestPad, type CanvasPoint } from './touch-hits';

/** How far above the finger the crosshair sits (px). */
export const AIM_OFFSET_PX = 56;
/** The crosshair catches a pad this far away (px): it is visible, so less than under a finger. */
const AIM_PAD_REACH_PX = 6;

/** Tools that set points. The others select, and there one finger pans. */
export function aimsWithFinger(store: ShieldSessionStore): boolean {
  if (store.viewMode !== '2d') return false;
  const tool = store.toolMode;
  return Boolean(store.placingFootprintId) || tool === 'route' || tool === 'via' || tool === 'ruler' || isDrawTool(tool);
}

/** Pads the active tool can use: routing needs a net and the active layer, measuring takes any. */
function padFilter(store: ShieldSessionStore): ((pad: ResolvedPad) => boolean) | null {
  if (store.placingFootprintId) return null;
  if (store.toolMode === 'ruler') return () => true;
  if (store.toolMode !== 'route') return null;
  const netId = store.routeDraft?.netId ?? null;
  return (pad) => pad.kind !== 'npth' && pad.layers.includes(store.activeLayer) && (netId ? pad.netId === netId : Boolean(pad.netId));
}

/** World point a finger at `at` means for the active tool. */
export function touchPointFor(store: ShieldSessionStore, at: CanvasPoint, reachPx?: number): { xUm: number; yUm: number } {
  const world = store.screenToWorldUm(at.x, at.y);
  if (store.toolMode === 'ripup' && store.ripupMode !== 'pour') {
    const hit = nearestCopper(store, at)?.hit;
    if (hit?.kind === 'via') return { xUm: hit.via.xUm, yUm: hit.via.yUm };
    return hit ? nearestOnTrace(hit.trace, world) : world;
  }
  const accepts = padFilter(store);
  const pad = accepts && nearestPad(store, at, accepts, reachPx);
  return pad ? { xUm: pad.xUm, yUm: pad.yUm } : world;
}

function nearestOnTrace(
  tr: { x1Um: number; y1Um: number; x2Um: number; y2Um: number },
  p: { xUm: number; yUm: number }
): { xUm: number; yUm: number } {
  const dx = tr.x2Um - tr.x1Um;
  const dy = tr.y2Um - tr.y1Um;
  const lenSq = dx * dx + dy * dy;
  const k = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.xUm - tr.x1Um) * dx + (p.yUm - tr.y1Um) * dy) / lenSq));
  return { xUm: Math.round(tr.x1Um + k * dx), yUm: Math.round(tr.y1Um + k * dy) };
}

/** What a click of the mouse does with the active tool, at one point. */
export function setToolPoint(
  store: ShieldSessionStore,
  interaction: ShieldInteractionController,
  world: { xUm: number; yUm: number },
  count: 1 | 2 = 1
): void {
  const { tools, draw } = interaction.transient;
  if (store.toolMode === 'ruler' && tools.rulerDrag && !store.placingFootprintId) {
    interaction.moveTool(world); // a finger sets two points where the mouse drags from one to the other
    interaction.dropDrag();
    return;
  }
  interaction.clickTool(world, { detail: count, shiftKey: false });
  if (draw.draft?.kind === 'place-ghost') draw.draft = null; // only hovering shows it
}

export interface AimHost {
  readonly store: ShieldSessionStore;
  readonly interaction: ShieldInteractionController;
  drawCanvas(): void;
  showAim(at: CanvasPoint | null): void;
  showTip(at: CanvasPoint, text: string): void;
  toCanvas(p: ClientPoint): CanvasPoint;
}

export function createAimDrag(host: AimHost): DragHandlers {
  const { store, interaction } = host;
  const { draw, tools } = interaction.transient;
  const draftBefore = draw.draft;
  const routeBefore = store.routeDraft;
  const rulerBefore = tools.rulerDrag && { ...tools.rulerDrag };
  let at: CanvasPoint | null = null;

  const finish = (): void => {
    host.showAim(null);
    interaction.hideTooltip();
    store.hoveredNetId = null;
    store.hoveredPad = null;
    store.hoveredPartId = null;
  };

  return {
    move(e) {
      const finger = host.toCanvas(e);
      at = { x: finger.x, y: Math.max(0, finger.y - AIM_OFFSET_PX) };
      const world = touchPointFor(store, at, AIM_PAD_REACH_PX);
      const { tooltip } = resolveShieldHoverTooltip(store, world);
      if (!interaction.moveTool(world)) host.drawCanvas();
      interaction.showCursor(world);
      host.showAim(at);
      if (tooltip && !store.placingFootprintId) host.showTip(at, tooltip);
      else interaction.hideTooltip();
    },
    drop() {
      if (!at) return;
      finish();
      setToolPoint(store, interaction, touchPointFor(store, at, AIM_PAD_REACH_PX));
    },
    cancel() {
      if (!at) return; // a press that never moved: a tap follows, or nothing
      finish();
      draw.draft = draftBefore;
      store.routeDraft = routeBefore;
      tools.rulerDrag = rulerBefore;
      interaction.hideGhost();
      host.drawCanvas();
    }
  };
}
