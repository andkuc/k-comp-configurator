// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Workbench State & the helpers around it. Every import of this module counts against [STATE-RATCHET], so a new
// helper that needs no state gets a module of its own, like ./html, ./net-meta and ./svg-asset.
import { BASE_VB } from './constants';
import type { CatalogGroupMode, WorkbenchState, WorkbenchUiState } from '../types';
import { project } from './project-state';
import { fetchSvgAssetText } from './svg-asset';

const ui: WorkbenchUiState = {
  catalog: null,
  boardSvgEl: null,
  printModalTab: 'labsheet',
  theme: 'dark',
  hoveredNet: null,
  svgCache: new Map(),
  placedEntries: [],
  breadboardRails: [],
  carrierFeeders: [],
  carrierWireMap: {},
  focusedId: null,
  search: '',
  groupMode: 'topic',
  category: 'All',
  vb: { ...BASE_VB },
  panning: null,
  touchPointers: new Map(),
  pinch: null,
  resizingSidebar: false,
  resizingInspector: false,
  resizingApi: false,
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  pinFilter: 'all',
  wiringSubTab: 'modules',
  pinLegendCollapsed: false,
  hoveredHwId: null,
  collapsedPinGroups: new Set(),
  autoSaveEnabled: false,
  latestSketch: '',
  editingBlockId: null,
  openBlockInfo: null,
  apiDrawerOpen: false,
  apiShowAll: false,
  apiSearch: '',
  apiExpandedKey: null,
  openInfoCompId: null,
  suppressClick: false,
  dragComp: null,
  rotateComp: null,
  dragWire: null,
  dragWireSeg: null,
  toastTimer: null
};

/** The project, read-only, and beside it what the UI remembers. The project changes through `src/store/project/` only. */
export const state: WorkbenchState = Object.assign(project, ui);

export function isCatalogGroupMode(val: unknown): val is CatalogGroupMode {
  return val === 'topic' || val === 'bus';
}

export function isLightTheme(): boolean {
  return state.theme === 'light';
}

export async function loadComponentSvg(svgFile: string): Promise<SVGElement | undefined> {
  if (state.svgCache.has(svgFile)) return state.svgCache.get(svgFile);
  const svgText = await fetchSvgAssetText(svgFile);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const el = doc.documentElement as unknown as SVGElement;
  state.svgCache.set(svgFile, el);
  return el;
}

export function formatRamAmount(bytes: number, totalBytes: number): { usedStr: string; totalStr: string } {
  if (totalBytes >= 16384) {
    return {
      usedStr: `${(bytes / 1024).toFixed(1)} KB`,
      totalStr: `${Math.round(totalBytes / 1024)} KB`
    };
  }
  return {
    usedStr: `${bytes} B`,
    totalStr: `${totalBytes} B`
  };
}
