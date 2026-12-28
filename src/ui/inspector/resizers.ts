// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// The two splitters beside the canvas: drag for the width of the panel, a click folds it away or out again
import { appBus } from '../../store/bus';
import { uiSessionStore } from '../../store/ui-session';
import { saveLayoutPrefs, setPanelCollapsed } from '../chrome-prefs';
import { $ } from '../dom-utils';
import { getViewportWidth } from '../layout/viewport';

interface SidePanel {
  readonly resizer: string;
  readonly collapseBtn: string;
  readonly collapsedKey: 'sidebarCollapsed' | 'inspectorCollapsed';
  readonly widthVar: string;
  readonly defaultWidth: number;
  readonly minWidth: number;
  readonly maxWidth: number;
  /** On the body while its width changes. */
  readonly bodyClass: string;
  widthAt(clientX: number): number;
}

const SIDEBAR: SidePanel = {
  resizer: '#sidebarResizer',
  collapseBtn: '#btnCollapseSidebar',
  collapsedKey: 'sidebarCollapsed',
  widthVar: '--sidebar-w',
  defaultWidth: 236,
  minWidth: 192,
  maxWidth: 520,
  bodyClass: 'resizing-sidebar',
  widthAt: (clientX) => clientX
};

const INSPECTOR: SidePanel = {
  resizer: '#inspectorResizer',
  collapseBtn: '#btnCollapseInspector',
  collapsedKey: 'inspectorCollapsed',
  widthVar: '--inspector-w',
  defaultWidth: 330,
  minWidth: 240,
  maxWidth: 720,
  bodyClass: 'resizing-inspector',
  widthAt: (clientX) => getViewportWidth() - clientX
};

const FOLDED_WIDTH = 16;
const MIN_CANVAS_WIDTH = 340;

let resizing: SidePanel | null = null;

/** The pointer changes the width of a panel; the canvas ignores it as long. */
export const isPanelResizing = (): boolean => resizing !== null;

function currentWidth(panel: SidePanel): number {
  if (uiSessionStore.get()[panel.collapsedKey]) return FOLDED_WIDTH;
  const width = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(panel.widthVar));
  return Number.isFinite(width) ? width : panel.defaultWidth;
}

function setCollapsed(panel: SidePanel, collapsed: boolean): void {
  setPanelCollapsed(panel.collapsedKey, collapsed);
  appBus.emit('viewport:applyViewBox');
}

function bindResizer(panel: SidePanel, other: SidePanel): void {
  const resizer = $(panel.resizer) as HTMLElement | null;
  if (!resizer) return;
  const isCollapsed = (): boolean => uiSessionStore.get()[panel.collapsedKey];
  const isOnButton = (e: Event): boolean => e.target instanceof Element && Boolean(e.target.closest('.resizer-collapse-btn'));

  const collapseBtn = $(panel.collapseBtn) as HTMLElement | null;
  collapseBtn?.addEventListener('pointerdown', (e: PointerEvent) => e.stopPropagation());
  collapseBtn?.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    setCollapsed(panel, !isCollapsed());
  });
  resizer.addEventListener('click', (e: MouseEvent) => {
    if (isCollapsed() && !isOnButton(e)) setCollapsed(panel, false);
  });

  resizer.addEventListener('pointerdown', (e: PointerEvent) => {
    if (isOnButton(e) || isCollapsed()) return;
    e.preventDefault();
    resizing = panel;
    resizer.classList.add('dragging');
    document.body.classList.add(panel.bodyClass);
  });
  window.addEventListener('pointermove', (e: PointerEvent) => {
    if (resizing !== panel) return;
    const { minWidth, maxWidth } = panel;
    const room = getViewportWidth() - currentWidth(other) - MIN_CANVAS_WIDTH;
    const width = Math.max(minWidth, Math.min(maxWidth, room, panel.widthAt(e.clientX)));
    document.documentElement.style.setProperty(panel.widthVar, `${Math.round(width)}px`);
  });
  const endResize = (): void => {
    if (resizing !== panel) return;
    resizing = null;
    resizer.classList.remove('dragging');
    document.body.classList.remove(panel.bodyClass);
    saveLayoutPrefs();
  };
  window.addEventListener('pointerup', endResize);
  window.addEventListener('pointercancel', endResize);
}

export function bindPanelResizers(): void {
  bindResizer(SIDEBAR, INSPECTOR);
  bindResizer(INSPECTOR, SIDEBAR);
}
