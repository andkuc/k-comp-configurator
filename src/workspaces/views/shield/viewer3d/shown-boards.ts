// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// "Both · Shield · Board" in the 3D viewer (#141): what is visible, and how far away the camera shows one board completely.
// Without scene and renderer, so that the rules can be tested without WebGL.
import { MathUtils, Vector3 } from 'three';
import type { Shield3DBoards } from '../session-store';

export interface Shown3D {
  readonly shield: boolean;
  readonly board: boolean;
  /** Dashed lines from pin to socket: they need both ends, and a gap between them. */
  readonly guides: boolean;
}

export function getShown3D(boards: Shield3DBoards, explodeFactor: number): Shown3D {
  return {
    shield: boards !== 'board',
    board: boards !== 'shield',
    guides: boards === 'both' && explodeFactor > 0.03
  };
}

/** Room around a framed board, as a factor of its size: the bars above and below lie on the canvas and must not cover it. */
const AIR = 1.2;

/** Distance from the middle of a box at which a camera that looks at it from `dir` (unit vector, y is up) has all corners in the picture. */
export function getFitDistance(size: Vector3, dir: Vector3, fovDeg: number, aspect: number): number {
  const right = new Vector3(0, 1, 0).cross(dir).normalize();
  const up = dir.clone().cross(right);
  const tanV = Math.tan(MathUtils.degToRad(fovDeg) / 2);
  let dist = 0;
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        const corner = new Vector3(size.x * x, size.y * y, size.z * z);
        const needed = Math.max(Math.abs(corner.dot(right)) / (tanV * aspect), Math.abs(corner.dot(up)) / tanV);
        dist = Math.max(dist, corner.dot(dir) + needed * AIR);
      }
    }
  }
  return dist;
}
