// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy 3D Viewer Lifecycle for the Shield Workspace (dynamic import keeps the 2D path at 0 KB). Without WebGL: the section view
// (#163); after a lost graphics context: back to 2D (#96)
import type { Html } from '../../../core/html';
import { appBus } from '../../../store/bus';
import { setHtml } from '../../../ui/markup';
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';
import type { Shield3DViewerHandle } from './viewer3d/index';

export interface Shield3DHostCallbacks {
  readonly getSlot: () => HTMLElement | null;
  readonly getContext: () => WorkspaceContext | null;
  readonly isLightTheme: () => boolean;
  /** Renders the "loading 3D" placeholder text (already localized). */
  readonly renderLoadingHtml: (text: string) => Html;
  /** Called after leaving 3D: to the section view (WebGL missing or the chunk failed to load) or to 2D (context lost). */
  readonly onFallback: () => void;
}

export interface Shield3DHost {
  /** Creates the viewer on first use (lazy chunk), otherwise refreshes it from the store. */
  ensure(): void;
  dispose(): void;
  get(): Shield3DViewerHandle | null;
}

export function createShield3DHost(store: ShieldSessionStore, cb: Shield3DHostCallbacks): Shield3DHost {
  let viewer3d: Shield3DViewerHandle | null = null;
  let loading3d = false;

  const fallBackToSection = (context: WorkspaceContext): void => {
    store.viewMode = 'section';
    store.statusMessage = context.t('shield.webglFallback');
    cb.onFallback();
  };

  const dispose = (): void => {
    viewer3d?.dispose();
    viewer3d = null;
    loading3d = false;
  };

  /** The canvas is dead for good; opening 3D again makes a new one. */
  const onContextLost = (): void => {
    const context = cb.getContext();
    dispose();
    if (store.viewMode !== '3d') return;
    store.viewMode = '2d';
    cb.onFallback();
    if (context) appBus.emit('ui:toast', { msg: context.t('shield.webglLost'), opts: null });
  };

  return {
    ensure(): void {
      const slot3d = cb.getSlot();
      const context = cb.getContext();
      if (!slot3d || !context || !store.doc) return;
      if (viewer3d) {
        viewer3d.update(store, cb.isLightTheme());
        viewer3d.setExplode(store.explodeFactor);
        viewer3d.setBoards(store.boards3d);
        viewer3d.resize();
        return;
      }
      if (loading3d) return;
      loading3d = true;
      setHtml(slot3d, cb.renderLoadingHtml(context.t('shield.loading3d')));
      void import('./viewer3d/index')
        .then((mod) => {
          loading3d = false;
          const slot = cb.getSlot();
          const ctx = cb.getContext();
          if (!slot || !ctx || store.viewMode !== '3d') return;
          const handle = mod.createShield3DViewer(slot, onContextLost);
          if (!handle) {
            fallBackToSection(ctx);
            return;
          }
          viewer3d = handle;
          viewer3d.update(store, cb.isLightTheme());
          viewer3d.setExplode(store.explodeFactor);
          viewer3d.setBoards(store.boards3d);
          if (store.boards3d !== 'both') viewer3d.setCameraPreset('iso'); // a new viewer has framed both
        })
        .catch(() => {
          loading3d = false;
          const ctx = cb.getContext();
          if (ctx) fallBackToSection(ctx);
        });
    },
    dispose,
    get(): Shield3DViewerHandle | null {
      return viewer3d;
    }
  };
}
