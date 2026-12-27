// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Wires between a module and a part of the circuit (second supply). The workbench knows where the module pins are, the
// lazy-loaded circuit code knows its parts and draws the wires; they meet here, so neither has to import the other.
import type { BoundingBox, Point2D, RoutingEdge } from '../../../core/routing';
import { getDisplayLabel } from '../../../core/hardware';
import { canUseSupplyNet } from '../../../core/power';
import type { ActiveComponentInstance, ComponentDef } from '../../../types';

/** A module pin that may have a supply of its own, at its place on the canvas. */
export interface ModulePinPoint {
  readonly instanceId: string;
  readonly pinId: string;
  readonly label: string;
  /** The net of the circuit it is on; `null` while it is on the board or open. */
  readonly netId: string | null;
  readonly x: number;
  readonly y: number;
  readonly exitDir: RoutingEdge;
  /** Bounds of the (rotated) module; wires never route through it. */
  readonly bounds: BoundingBox;
  /** Corners of a wire that was laid by hand. */
  readonly waypoints?: ReadonlyArray<Point2D>;
}

/** A pin of a circuit part a module pin can be wired to. */
export interface ModuleLinkTarget {
  readonly partId: string;
  readonly pinId: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly pt: Point2D;
}

export interface ModuleLinkHost {
  listTargets(): ModuleLinkTarget[];
  connect(instanceId: string, modulePinId: string, target: ModuleLinkTarget): void;
  /** The module pins moved: draw their wires again. */
  redraw(): void;
}

let points: ReadonlyArray<ModulePinPoint> = [];
let host: ModuleLinkHost | null = null;

export const listModulePins = (): ReadonlyArray<ModulePinPoint> => points;
export const setModulePins = (next: ReadonlyArray<ModulePinPoint>): void => { points = next; };

export function setModuleLinkHost(next: ModuleLinkHost | null): void { host = next; }
export const getModuleLinkHost = (): ModuleLinkHost | null => host;

/** The side of the module nearest to the pin: there the wire leaves it. */
function nearestEdge({ x, y }: Point2D, b: BoundingBox): RoutingEdge {
  const room: ReadonlyArray<readonly [RoutingEdge, number]> = [['left', x - b.minX], ['right', b.maxX - x], ['top', y - b.minY], ['bottom', b.maxY - y]];
  return room.reduce((best, next) => (next[1] < best[1] ? next : best))[0];
}

/** `pointOf`: a pin at its place on the canvas, `null` when the drawing has no anchor for it. */
export function locateModulePins(def: ComponentDef, inst: ActiveComponentInstance, bounds: BoundingBox, pointOf: (pinId: string) => Point2D | null): ModulePinPoint[] {
  return def.pins.filter((p) => canUseSupplyNet(def, p.id)).flatMap((p) => {
    const pt = pointOf(p.id);
    if (!pt) return [];
    return [{
      instanceId: inst.instanceId, pinId: p.id, label: `${getDisplayLabel(def)} ${p.id}`, netId: inst.supplyNets?.[p.id] ?? null,
      x: pt.x, y: pt.y, exitDir: nearestEdge(pt, bounds), bounds, waypoints: inst.wireWaypoints?.[p.id]
    }];
  });
}
