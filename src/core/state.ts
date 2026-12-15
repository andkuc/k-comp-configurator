// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Headless Workbench State, Electrical Net Classifier & Pure Formatting/Slug Utilities
import { BASE_VB, resolveAssetUrl } from './constants';
import type { BoardOnboardPeripheral, CatalogGroupMode, WorkbenchState } from '../types';
import { t } from '../i18n/index';
import { DEFAULT_BOARD_ID, getActiveBoard } from '../boards';
import { createEmptyProposal } from './proposal';

export const THEME_STORAGE_KEY = 'kcomp_theme';
export const LAYOUT_STORAGE_KEY = 'kcomp_layout_v2';
export const AUTOSAVE_PREF_KEY = 'kcomp_autosave_enabled';

export const state: WorkbenchState = {
  boardId: DEFAULT_BOARD_ID,
  codeProfile: 'board-driver-cpp',
  carrierEnabled: false,
  catalog: null,
  boardSvgEl: null,
  projectName: '',
  proposal: createEmptyProposal(),
  printModalTab: 'labsheet',
  theme: 'dark',
  hoveredNet: null,
  svgCache: new Map(),
  onboard: {},
  onboardVariants: {},
  active: [],
  placedEntries: [],
  breadboardRails: [],
  carrierFeeders: [],
  carrierWireMap: {},
  focusedId: null,
  search: '',
  groupMode: 'topic',
  category: 'All',
  wireMode: 'smart',
  powerRailMode: 'smart',
  snapToGrid: true,
  undoStack: [],
  redoStack: [],
  nextInst: 1,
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
  bootComplete: false,
  autoSaveEnabled: false,
  latestSketch: '',
  codeBlocks: [],
  circuit: null,
  shield: null,
  nextBlockInst: 1,
  codeHints: true,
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
  mobileView: 'board',
  needsMobileFit: false,
  toastTimer: null
};

export function isCatalogGroupMode(val: unknown): val is CatalogGroupMode {
  return val === 'topic' || val === 'bus';
}

export function escapeHtml(str: unknown): string {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function isLightTheme(): boolean {
  return state.theme === 'light';
}

export function detectInitialTheme(): 'dark' | 'light' {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('theme') || '').toLowerCase();
    if (p === 'light' || p === 'white') return 'light';
    if (p === 'dark') return 'dark';
  } catch (_) {}
  try {
    const stored = (localStorage.getItem(THEME_STORAGE_KEY) || '').toLowerCase();
    if (stored === 'light' || stored === 'dark') return stored;
  } catch (_) {}
  return 'dark';
}

// Electrical Net Classifier — groups electrically connected pins (5V, 3.3V, GND, I2C SDA/SCL, RESET, or signal pin)
export function getNetMeta(bpId: string | null | undefined): { id: string; label: string } {
  if (!bpId) return { id: 'NET_NONE', label: '' };
  const pinMeta = getActiveBoard()?.pins?.[bpId];
  const caps = pinMeta?.caps || [];
  if (caps.includes('5V')) return { id: 'NET_5V', label: t('net.5v') };
  if (caps.includes('3V3')) return { id: 'NET_3V3', label: t('net.3v3') };
  if (caps.includes('GND')) return { id: 'NET_GND', label: t('net.gnd') };
  if (caps.includes('I2C_SDA')) return { id: 'NET_I2C_SDA', label: t('net.sda') };
  if (caps.includes('I2C_SCL')) return { id: 'NET_I2C_SCL', label: t('net.scl') };
  if (caps.includes('RESET')) return { id: 'NET_RESET', label: t('net.reset') };
  const pinLabel = pinMeta?.label || bpId;
  return { id: `NET_${bpId}`, label: t('net.signal', { pin: pinLabel }) };
}

export function getCleanProjectName(): string {
  return (state.projectName || '').trim();
}

export function getProjectSlug(fallback: string = getActiveBoard().id): string {
  const clean = getCleanProjectName()
    .toLowerCase()
    .replace(/[ä]/g, 'ae').replace(/[ö]/g, 'oe').replace(/[ü]/g, 'ue').replace(/[ß]/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || fallback;
}

export function detectInitialAutoSaveEnabled(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const p = (params.get('autosave') || '').toLowerCase();
    if (p === '1' || p === 'true' || p === 'on') return true;
    if (p === '0' || p === 'false' || p === 'off') return false;
  } catch (_) {}
  try {
    const stored = localStorage.getItem(AUTOSAVE_PREF_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch (_) {}
  return false;
}

export function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= 960;
}

function decodeSvgDataUrl(dataUrl: string): string | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (/;base64/i.test(meta)) {
    return typeof atob === 'function' ? atob(payload) : null;
  }
  try {
    return decodeURIComponent(payload);
  } catch {
    return payload;
  }
}

export async function fetchSvgAssetText(svgAsset: string): Promise<string> {
  if (/^data:image\/svg\+xml/i.test(svgAsset)) {
    const decoded = decodeSvgDataUrl(svgAsset);
    if (decoded !== null) return decoded;
  }
  const res = await fetch(resolveAssetUrl(svgAsset));
  if (!res.ok) throw new Error(`SVG load failed (${res.status})`);
  return res.text();
}

export async function loadComponentSvg(svgFile: string): Promise<SVGElement | undefined> {
  if (state.svgCache.has(svgFile)) return state.svgCache.get(svgFile);
  const svgText = await fetchSvgAssetText(svgFile);
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const el = doc.documentElement as unknown as SVGElement;
  state.svgCache.set(svgFile, el);
  return el;
}

export function getActiveOnboardDefs(): BoardOnboardPeripheral[] {
  return getActiveBoard().onboardPeripherals || [];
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
