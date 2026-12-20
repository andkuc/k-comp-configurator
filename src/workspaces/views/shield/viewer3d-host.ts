// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Lazy 3D Viewer Lifecycle for the Shield Workspace (dynamic import keeps the 2D path at 0 KB, WebGL fallback to 2.5D Stack-Up)
import type { WorkspaceContext } from '../../types';
import type { ShieldSessionStore } from './session-store';
import type { Shield3DViewerHandle } from './viewer3d/index';

export interface Shield3DHostCallbacks {
  readonly getSlot: () => HTMLElement | null;
  readonly getContext: () => WorkspaceContext | null;
  readonly isLightTheme: () => boolean;
  /** Renders the "loading 3D" placeholder text (already localized, unescaped). */
  readonly renderLoadingHtml: (text: string) => string;
  /** Called after falling back to the stack-up view (WebGL missing or the chunk failed to load). */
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

  const fallBackToStackup = (context: WorkspaceContext): void => {
    store.viewMode = 'stackup';
    store.statusMessage = context.t('shield.webglFallback');
    cb.onFallback();
  };

  return {
    ensure(): void {
      const slot3d = cb.getSlot();
      const context = cb.getContext();
      if (!slot3d || !context || !store.doc) return;
      if (viewer3d) {
        viewer3d.update(store, cb.isLightTheme());
        viewer3d.setExplode(store.explodeFactor);
        viewer3d.resize();
        return;
      }
      if (loading3d) return;
      loading3d = true;
      slot3d.innerHTML = cb.renderLoadingHtml(context.t('shield.loading3d'));
      void import('./viewer3d/index')
        .then((mod) => {
          loading3d = false;
          const slot = cb.getSlot();
          const ctx = cb.getContext();
          if (!slot || !ctx || store.viewMode !== '3d') return;
          const handle = mod.createShield3DViewer(slot);
          if (!handle) {
            fallBackToStackup(ctx);
            return;
          }
          viewer3d = handle;
          viewer3d.update(store, cb.isLightTheme());
          viewer3d.setExplode(store.explodeFactor);
        })
        .catch(() => {
          loading3d = false;
          const ctx = cb.getContext();
          if (ctx) fallBackToStackup(ctx);
        });
    },
    dispose(): void {
      if (viewer3d) {
        viewer3d.dispose();
        viewer3d = null;
      }
      loading3d = false;
    },
    get(): Shield3DViewerHandle | null {
      return viewer3d;
    }
  };
}
