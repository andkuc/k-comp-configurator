// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy Section View Lifecycle for the Shield Workspace (#163): the chunk loads on first use, 2D and 3D pay nothing for it
import type { Html } from '../../../core/html';
import { appBus } from '../../../store/bus';
import { setHtml } from '../../../ui/markup';
import type { WorkspaceContext } from '../../types';
import type { ShieldSectionHandle, ShieldSectionHooks } from './section/index';
import type { ShieldSessionStore } from './session-store';

export interface ShieldSectionHostCallbacks extends ShieldSectionHooks {
  readonly getSlot: () => HTMLElement | null;
  /** Placeholder while the chunk loads (text already localized). */
  readonly renderLoadingHtml: (text: string) => Html;
}

export interface ShieldSectionHost {
  /** Creates the view on first use, otherwise brings it up to date with the store. */
  ensure(): void;
  resize(): void;
  dispose(): void;
}

export function createShieldSectionHost(store: ShieldSessionStore, cb: ShieldSectionHostCallbacks): ShieldSectionHost {
  let view: ShieldSectionHandle | null = null;
  let loading = false;

  /** Offline before the chunk was ever loaded: back to 2D, which is always there. */
  const giveUp = (context: WorkspaceContext | null): void => {
    if (store.viewMode !== 'section') return;
    cb.onLeave();
    if (context) appBus.emit('ui:toast', { msg: context.t('shield.cutLoadFailed'), opts: null });
  };

  return {
    ensure(): void {
      const slot = cb.getSlot();
      const context = cb.getContext();
      if (!slot || !context || !store.doc) return;
      if (view) {
        view.update(store);
        return;
      }
      if (loading) return;
      loading = true;
      setHtml(slot, cb.renderLoadingHtml(context.t('shield.cutLoading')));
      void import('./section/index')
        .then((mod) => {
          loading = false;
          const target = cb.getSlot();
          if (!target || view || store.viewMode !== 'section') return;
          target.innerHTML = '';
          view = mod.createShieldSectionView(target, cb);
          view.update(store);
        })
        .catch(() => {
          loading = false;
          giveUp(cb.getContext());
        });
    },
    resize: () => view?.resize(),
    dispose(): void {
      view?.dispose();
      view = null;
      loading = false;
    }
  };
}
