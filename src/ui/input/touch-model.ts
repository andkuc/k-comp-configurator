// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Touch Model (#95, concept §8.3): what a tap or a long-press means on a canvas. The first tap selects and shows the
// details a mouse gets on hover, the second one on the same element acts; dragging needs the selection first. Elements
// register what they can do, the host canvas shows it. No state import and no knowledge of a particular canvas (#96).
import type { Html } from '../../core/html';
import type { ActionSheetSpec } from './action-sheet';
import type { DragHandlers } from './drags';
import type { ClientPoint } from './gestures';

export interface TouchInfo {
  html: Html;
  /** Net to highlight along with it. */
  netId?: string | null;
}

export interface TouchTarget {
  /** Same key = same thing, across re-renders and across the elements that draw it. */
  key: string;
  /** Acts on the first tap already (switches, buttons). `false`: not now, the tap belongs to the element around it. */
  direct?(): boolean;
  isSelected?(): boolean;
  select?(): void;
  info?(): TouchInfo | null;
  /** The second tap; without it the second tap opens the actions. */
  activate?(): void;
  /** Second tap without `activate`, and long-press. */
  actions?(): ActionSheetSpec | null;
  /** Only while selected; otherwise the finger pans. */
  drag?(press: PointerEvent): DragHandlers | null;
  /** End point for a connection that waits for one: takes the first tap. */
  link?(): void;
  /** Small round target: of several under the finger the nearest one counts. */
  pin?: boolean;
  /** Covers the targets below it. */
  solid?: boolean;
}

const targets = new WeakMap<Element, TouchTarget>();

export function setTouchTarget(el: Element, target: TouchTarget): void {
  targets.set(el, target);
}

/** Targets of `el` and the elements around it, innermost first, up to `root`. */
export function touchTargetsOf(el: Element | null, root: Element): TouchTarget[] {
  const found: TouchTarget[] = [];
  for (let node = el; node && node !== root; node = node.parentElement) {
    const target = targets.get(node);
    if (target) found.push(target);
  }
  return found;
}

export interface TouchModelHost {
  showInfo(info: TouchInfo, at: ClientPoint): void;
  hideInfo(): void;
  isInfoShown(): boolean;
  openActions(spec: ActionSheetSpec): void;
  /** Tap on the empty canvas. */
  clearSelection(): void;
  /** Quick double tap where the first tap changed nothing. */
  fit(): void;
}

export interface TouchModel {
  /** `chain`: targets under the finger, innermost first; empty on the bare canvas. */
  tap(chain: readonly TouchTarget[], at: ClientPoint, count: 1 | 2): void;
  /** Returns whether there was something to open. */
  longPress(chain: readonly TouchTarget[]): boolean;
  /** Hides the info; the next tap counts as a first one unless its element is still selected. */
  dismiss(): void;
}

export function createTouchModel(host: TouchModelHost): TouchModel {
  let lastKey: string | null = null;

  const reset = (): void => {
    lastKey = null;
    host.hideInfo();
  };
  const openActions = (target: TouchTarget): boolean => {
    const spec = target.actions?.();
    if (!spec) return false;
    host.hideInfo();
    host.openActions(spec);
    return true;
  };

  return {
    tap(chain, at, count) {
      const target = chain.find((t) => !t.direct);
      for (const t of chain) {
        if (t === target) break;
        if (!t.direct?.()) continue;
        reset();
        return;
      }
      if (!target) {
        reset();
        if (count === 2) host.fit();
        else host.clearSelection();
        return;
      }
      if (count === 2 && !target.activate && !target.actions) {
        reset();
        host.fit();
        return;
      }
      if (lastKey === target.key && (host.isInfoShown() || target.isSelected?.())) {
        if (target.activate) {
          reset();
          target.activate();
        } else if (!openActions(target)) {
          reset();
        }
        return;
      }
      host.hideInfo();
      lastKey = target.key;
      if (!target.isSelected?.()) target.select?.();
      const info = target.info?.();
      if (info) host.showInfo(info, at);
    },

    longPress(chain) {
      const target = chain.find((t) => t.actions);
      if (!target) return false;
      if (!target.isSelected?.()) target.select?.();
      lastKey = target.key;
      return openActions(target);
    },

    dismiss: () => host.hideInfo()
  };
}
