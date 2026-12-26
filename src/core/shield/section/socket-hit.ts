// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The Headers That Join the Two Boards, and the Parts That Go Through Their Plastic (100% DOM-Free)
import type { PointUm } from '../../../types';
import { sharedPlace } from './headroom';
import type { ShieldSectionScene, ShieldSolid } from './solids';

/** Plastic of the two halves of the headers that join the boards. Together they fill the whole height between the boards. */
export function socketSolids(scene: ShieldSectionScene): ShieldSolid[] {
  return scene.solids.filter((o) => o.mating && o.kind === 'housing');
}

/** The strips that a part goes through, with a place in the middle of the first one. */
export interface SocketHit {
  readonly ownerId: string;
  readonly refDes: ReadonlyArray<string>;
  readonly at: PointUm;
}

export function findSocketHit(own: ReadonlyArray<ShieldSolid>, sockets: ReadonlyArray<ShieldSolid>): SocketHit | null {
  const hits = sockets.flatMap((socket) =>
    own.flatMap((o) => {
      const at = sharedPlace(o, socket);
      return at ? [{ socket, at }] : [];
    })
  );
  if (hits.length === 0) return null;
  const { ownerId } = hits[0].socket;
  const places = hits.filter((h) => h.socket.ownerId === ownerId).map((h) => h.at);
  places.sort((a, b) => a.yUm - b.yUm || a.xUm - b.xUm);
  return { ownerId, refDes: [...new Set(hits.map((h) => h.socket.refDes ?? h.socket.ownerId))], at: places[Math.floor(places.length / 2)] };
}
