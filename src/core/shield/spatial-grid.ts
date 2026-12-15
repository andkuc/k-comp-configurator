// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency Uniform Spatial Grid (2.54 mm cells) for O(1) Hit-Testing & DRC Broad-Phase
import type { IntUm } from '../../types';
import type { RectBoundsUm } from './model';

export interface SpatialEntry<T> {
  readonly id: string;
  readonly bounds: RectBoundsUm;
  readonly item: T;
}

export class UniformSpatialGrid<T> {
  private readonly cellSizeUm: IntUm;
  private readonly cells = new Map<string, SpatialEntry<T>[]>();

  constructor(cellSizeUm: IntUm = 2540) {
    this.cellSizeUm = Math.max(500, Math.round(cellSizeUm));
  }

  private cellCoord(v: IntUm): number {
    return Math.floor(v / this.cellSizeUm);
  }

  clear(): void {
    this.cells.clear();
  }

  insert(entry: SpatialEntry<T>): void {
    const x0 = this.cellCoord(entry.bounds.minX);
    const x1 = this.cellCoord(entry.bounds.maxX);
    const y0 = this.cellCoord(entry.bounds.minY);
    const y1 = this.cellCoord(entry.bounds.maxY);

    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = `${cx},${cy}`;
        let bucket = this.cells.get(key);
        if (!bucket) {
          bucket = [];
          this.cells.set(key, bucket);
        }
        bucket.push(entry);
      }
    }
  }

  queryPoint(xUm: IntUm, yUm: IntUm, padUm: IntUm = 0): SpatialEntry<T>[] {
    return this.queryRect({
      minX: xUm - padUm,
      minY: yUm - padUm,
      maxX: xUm + padUm,
      maxY: yUm + padUm
    });
  }

  queryRect(rect: RectBoundsUm): SpatialEntry<T>[] {
    const x0 = this.cellCoord(rect.minX);
    const x1 = this.cellCoord(rect.maxX);
    const y0 = this.cellCoord(rect.minY);
    const y1 = this.cellCoord(rect.maxY);
    const seen = new Set<string>();
    const out: SpatialEntry<T>[] = [];

    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.cells.get(`${cx},${cy}`);
        if (!bucket) continue;
        for (const entry of bucket) {
          if (seen.has(entry.id)) continue;
          const b = entry.bounds;
          if (b.maxX >= rect.minX && b.minX <= rect.maxX && b.maxY >= rect.minY && b.minY <= rect.maxY) {
            seen.add(entry.id);
            out.push(entry);
          }
        }
      }
    }
    return out;
  }
}
