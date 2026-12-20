// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Skill-Level Presets (Beginner | Intermediate | Professional), Feature Flags & Compiler Server Profile Store
import {
  normalizeCompilerServerUrl,
  type CompilerServerProfile
} from '../services/compiler-provider';
import { appBus } from './bus';
import {
  DEFAULT_FONT_SCALE,
  DEFAULT_LOCAL_COMPILER_SERVER,
  DEFAULT_SKILL_PRESET,
  FEATURE_KEYS,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  SETTINGS_SECTION_IDS,
  SETTINGS_STORAGE_KEY,
  SKILL_PRESETS,
  UI_SCALE_FACTORS,
  detectMatchingPreset,
  detectMatchingUiScalePreset,
  diffFromPreset,
  isNamedPreset,
  nearestNamedPreset,
  resolvePresetLabel,
  normalizeFontScale,
  type FeatureKey,
  type FeatureSettings,
  type NamedSkillPreset,
  type SettingsSectionId,
  type SkillLevelPreset,
  type UiScalePreset,
  type UserSettingsState
} from './settings-types';

export type {
  SettingsSectionId,
  CompilerServerProfile,
  FeatureKey,
  FeatureSettings,
  NamedSkillPreset,
  SkillLevelPreset,
  UiScalePreset,
  UserSettingsState
};
export {
  DEFAULT_FONT_SCALE,
  DEFAULT_LOCAL_COMPILER_SERVER,
  DEFAULT_SKILL_PRESET,
  FEATURE_KEYS,
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  SETTINGS_SECTION_IDS,
  SETTINGS_STORAGE_KEY,
  SKILL_PRESETS,
  UI_SCALE_FACTORS,
  detectMatchingPreset,
  detectMatchingUiScalePreset,
  diffFromPreset,
  normalizeFontScale
};

type SettingsListener = (state: Readonly<UserSettingsState>) => void;

function cloneFeatures(src: Readonly<FeatureSettings>): FeatureSettings {
  return { ...src };
}

function cloneServers(src: ReadonlyArray<CompilerServerProfile>): CompilerServerProfile[] {
  return src.map((s) => ({
    id: s.id,
    label: s.label,
    url: s.url,
    ...(s.authToken ? { authToken: s.authToken } : {}),
    ...(s.builtin ? { builtin: true } : {})
  }));
}

function defaultServers(): CompilerServerProfile[] {
  return [{ ...DEFAULT_LOCAL_COMPILER_SERVER }];
}

function sanitizePersistedServers(raw: unknown): CompilerServerProfile[] {
  const out: CompilerServerProfile[] = [];
  const seenIds = new Set<string>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
      const rawUrl = typeof obj.url === 'string' ? obj.url : '';
      const normUrl = normalizeCompilerServerUrl(rawUrl);
      if (!id || !normUrl || seenIds.has(id)) continue;
      seenIds.add(id);
      const label = typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : normUrl;
      const authToken = typeof obj.authToken === 'string' && obj.authToken.trim() ? obj.authToken.trim() : undefined;
      const builtin = id === DEFAULT_LOCAL_COMPILER_SERVER.id || obj.builtin === true;
      out.push({
        id,
        label,
        url: normUrl,
        ...(authToken ? { authToken } : {}),
        ...(builtin ? { builtin: true } : {})
      });
    }
  }

  if (!seenIds.has(DEFAULT_LOCAL_COMPILER_SERVER.id)) {
    out.unshift({ ...DEFAULT_LOCAL_COMPILER_SERVER });
  }
  return out;
}

function detectUrlPreset(): NamedSkillPreset | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('level') || params.get('preset') || '').toLowerCase().trim();
    if (raw === 'pro') return 'professional';
    if (raw === 'inter' || raw === 'advanced') return 'intermediate';
    if (isNamedPreset(raw)) return raw;
  } catch (_) {}
  return null;
}

/**
 * Safely parses a `?compiler=<url>` query parameter into a normalized HTTP(S) URL.
 * Never activates or persists the server automatically — requires explicit user confirmation.
 */
export function parseCompilerUrlParam(search?: string): string | null {
  try {
    const rawSearch = search !== undefined ? search : (typeof window !== 'undefined' ? window.location.search : '');
    if (!rawSearch) return null;
    const params = new URLSearchParams(rawSearch);
    const raw = params.get('compiler');
    if (!raw) return null;
    return normalizeCompilerServerUrl(raw);
  } catch {
    return null;
  }
}

function deriveLabelFromUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.host || url;
  } catch {
    return url;
  }
}

function loadPersistedSettings(): UserSettingsState {
  const fromUrl = detectUrlPreset();
  let servers = defaultServers();
  let activeServerId: string | null = null;
  let basePreset: NamedSkillPreset = DEFAULT_SKILL_PRESET;
  let features = cloneFeatures(SKILL_PRESETS[DEFAULT_SKILL_PRESET]);
  let uiFontScale = DEFAULT_FONT_SCALE;
  let codeFontScale = DEFAULT_FONT_SCALE;

  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          preset?: string;
          basePreset?: string;
          features?: Partial<Record<FeatureKey, unknown>>;
          uiFontScale?: unknown;
          codeFontScale?: unknown;
          uiScale?: unknown;
          compilerServers?: unknown;
          activeCompilerServerId?: unknown;
        };
        if (parsed.uiFontScale !== undefined) {
          uiFontScale = normalizeFontScale(parsed.uiFontScale);
        } else if (parsed.uiScale !== undefined) {
          uiFontScale = normalizeFontScale(parsed.uiScale);
        }
        if (parsed.codeFontScale !== undefined) {
          codeFontScale = normalizeFontScale(parsed.codeFontScale);
        }
        servers = sanitizePersistedServers(parsed.compilerServers);
        if (typeof parsed.activeCompilerServerId === 'string') {
          const exists = servers.some((s) => s.id === parsed.activeCompilerServerId);
          activeServerId = exists ? parsed.activeCompilerServerId : null;
        }
        const storedBase: NamedSkillPreset | null = isNamedPreset(parsed.basePreset)
          ? parsed.basePreset
          : (isNamedPreset(parsed.preset) ? parsed.preset : null);
        const merged = cloneFeatures(SKILL_PRESETS[storedBase ?? DEFAULT_SKILL_PRESET]);
        if (parsed.features && typeof parsed.features === 'object') {
          for (const k of FEATURE_KEYS) {
            if (typeof parsed.features[k] === 'boolean') {
              merged[k] = parsed.features[k] as boolean;
            }
          }
        }
        basePreset = storedBase ?? nearestNamedPreset(merged);
        features = merged;
      }
    }
  } catch (_) {}

  if (fromUrl) {
    basePreset = fromUrl;
    features = cloneFeatures(SKILL_PRESETS[fromUrl]);
  }

  return {
    preset: resolvePresetLabel(basePreset, features),
    basePreset,
    features,
    uiFontScale,
    codeFontScale,
    compilerServers: servers,
    activeCompilerServerId: activeServerId
  };
}

function persistSettings(next: Readonly<UserSettingsState>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch (_) {}
}

let currentState: UserSettingsState = {
  preset: DEFAULT_SKILL_PRESET,
  basePreset: DEFAULT_SKILL_PRESET,
  features: cloneFeatures(SKILL_PRESETS[DEFAULT_SKILL_PRESET]),
  uiFontScale: DEFAULT_FONT_SCALE,
  codeFontScale: DEFAULT_FONT_SCALE,
  compilerServers: defaultServers(),
  activeCompilerServerId: null
};
let pendingCompilerUrl: string | null = null;
const listeners = new Set<SettingsListener>();

function snapshot(): UserSettingsState {
  return {
    preset: currentState.preset,
    basePreset: currentState.basePreset,
    features: cloneFeatures(currentState.features),
    uiFontScale: currentState.uiFontScale,
    codeFontScale: currentState.codeFontScale,
    compilerServers: cloneServers(currentState.compilerServers),
    activeCompilerServerId: currentState.activeCompilerServerId
  };
}

function broadcast(compilerChanged = false): void {
  const snap = snapshot();
  for (const fn of Array.from(listeners)) {
    fn(snap);
  }
  appBus.emit('settings:changed', { preset: snap.preset });
  if (compilerChanged) {
    appBus.emit('compiler:changed', { serverId: snap.activeCompilerServerId });
  }
}

export const settingsStore = {
  /** Hydrates settings from `?level=` / `?compiler=` URL params or `localStorage` (called once at app startup). */
  init(): UserSettingsState {
    currentState = loadPersistedSettings();
    const urlCompiler = parseCompilerUrlParam();
    const activeUrl = this.getActiveCompilerServer()?.url || null;
    pendingCompilerUrl = urlCompiler && urlCompiler !== activeUrl ? urlCompiler : null;
    broadcast(true);
    return snapshot();
  },

  get(): Readonly<UserSettingsState> {
    return snapshot();
  },

  getPreset(): SkillLevelPreset {
    return currentState.preset;
  },

  /** The chosen experience level; use this (not `getPreset()`) for any behaviour beyond the feature flags (#64). */
  getBasePreset(): NamedSkillPreset {
    return currentState.basePreset;
  },

  /** Feature keys the user changed relative to the base preset. */
  getOverrides(): FeatureKey[] {
    return diffFromPreset(currentState.basePreset, currentState.features);
  },

  restoreBasePreset(persist = true): UserSettingsState {
    return this.applyPreset(currentState.basePreset, persist);
  },

  getFeature(key: FeatureKey): boolean {
    return currentState.features[key];
  },

  getUiFontScale(): number {
    return currentState.uiFontScale;
  },

  setUiFontScale(scale: number, persist = true): UserSettingsState {
    const nextVal = normalizeFontScale(scale);
    if (currentState.uiFontScale === nextVal) {
      if (persist) persistSettings(currentState);
      return snapshot();
    }
    currentState = { ...currentState, uiFontScale: nextVal };
    if (persist) persistSettings(currentState);
    broadcast(false);
    return snapshot();
  },

  getCodeFontScale(): number {
    return currentState.codeFontScale;
  },

  setCodeFontScale(scale: number, persist = true): UserSettingsState {
    const nextVal = normalizeFontScale(scale);
    if (currentState.codeFontScale === nextVal) {
      if (persist) persistSettings(currentState);
      return snapshot();
    }
    currentState = { ...currentState, codeFontScale: nextVal };
    if (persist) persistSettings(currentState);
    broadcast(false);
    return snapshot();
  },

  applyPreset(preset: NamedSkillPreset, persist = true): UserSettingsState {
    currentState = {
      ...currentState,
      preset,
      basePreset: preset,
      features: cloneFeatures(SKILL_PRESETS[preset])
    };
    if (persist) persistSettings(currentState);
    broadcast(false);
    return snapshot();
  },

  setFeature(key: FeatureKey, enabled: boolean, persist = true): UserSettingsState {
    const nextVal = Boolean(enabled);
    if (currentState.features[key] === nextVal) return snapshot();
    const nextFeatures = cloneFeatures(currentState.features);
    nextFeatures[key] = nextVal;
    currentState = {
      ...currentState,
      preset: resolvePresetLabel(currentState.basePreset, nextFeatures),
      features: nextFeatures
    };
    if (persist) persistSettings(currentState);
    broadcast(false);
    return snapshot();
  },

  getCompilerServers(): CompilerServerProfile[] {
    return cloneServers(currentState.compilerServers);
  },

  getActiveCompilerServerId(): string | null {
    return currentState.activeCompilerServerId;
  },

  getActiveCompilerServer(): CompilerServerProfile | null {
    if (!currentState.activeCompilerServerId) return null;
    const found = currentState.compilerServers.find((s) => s.id === currentState.activeCompilerServerId);
    return found ? { ...found } : null;
  },

  setActiveCompilerServer(serverId: string | null, persist = true): UserSettingsState {
    const nextId =
      serverId && currentState.compilerServers.some((s) => s.id === serverId)
        ? serverId
        : null;
    if (currentState.activeCompilerServerId === nextId) return snapshot();
    currentState = {
      ...currentState,
      activeCompilerServerId: nextId
    };
    if (persist) persistSettings(currentState);
    broadcast(true);
    return snapshot();
  },

  addCompilerServer(
    input: { label: string; url: string; authToken?: string; id?: string },
    activate = true,
    persist = true
  ): CompilerServerProfile {
    const normUrl = normalizeCompilerServerUrl(input.url);
    if (!normUrl) {
      throw new Error(`Invalid compile server URL: "${input.url}"`);
    }
    const cleanLabel = input.label.trim() || deriveLabelFromUrl(normUrl);
    const cleanToken = input.authToken?.trim() || undefined;
    const baseId = input.id?.trim() || `srv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (currentState.compilerServers.some((s) => s.id === uniqueId)) {
      uniqueId = `${baseId}_${suffix++}`;
    }

    const profile: CompilerServerProfile = {
      id: uniqueId,
      label: cleanLabel,
      url: normUrl,
      ...(cleanToken ? { authToken: cleanToken } : {})
    };
    currentState = {
      ...currentState,
      compilerServers: [...cloneServers(currentState.compilerServers), profile],
      activeCompilerServerId: activate ? profile.id : currentState.activeCompilerServerId
    };
    if (persist) persistSettings(currentState);
    broadcast(true);
    return { ...profile };
  },

  updateCompilerServer(
    serverId: string,
    patch: { label?: string; url?: string; authToken?: string },
    persist = true
  ): CompilerServerProfile | null {
    const idx = currentState.compilerServers.findIndex((s) => s.id === serverId);
    if (idx === -1) return null;
    const existing = currentState.compilerServers[idx];
    const nextUrl = patch.url !== undefined ? normalizeCompilerServerUrl(patch.url) : existing.url;
    if (!nextUrl) {
      throw new Error(`Invalid compile server URL: "${patch.url}"`);
    }
    const nextLabel = patch.label !== undefined ? (patch.label.trim() || deriveLabelFromUrl(nextUrl)) : existing.label;
    const nextToken = patch.authToken !== undefined
      ? (patch.authToken.trim() || undefined)
      : existing.authToken;

    const updated: CompilerServerProfile = {
      id: existing.id,
      label: nextLabel,
      url: nextUrl,
      ...(nextToken ? { authToken: nextToken } : {}),
      ...(existing.builtin ? { builtin: true } : {})
    };
    const nextList = cloneServers(currentState.compilerServers);
    nextList[idx] = updated;
    currentState = {
      ...currentState,
      compilerServers: nextList
    };
    if (persist) persistSettings(currentState);
    broadcast(true);
    return { ...updated };
  },

  removeCompilerServer(serverId: string, persist = true): UserSettingsState {
    const target = currentState.compilerServers.find((s) => s.id === serverId);
    if (!target || target.builtin) return snapshot();
    const nextList = cloneServers(currentState.compilerServers).filter((s) => s.id !== serverId);
    const nextActive = currentState.activeCompilerServerId === serverId ? null : currentState.activeCompilerServerId;
    currentState = {
      ...currentState,
      compilerServers: nextList,
      activeCompilerServerId: nextActive
    };
    if (persist) persistSettings(currentState);
    broadcast(true);
    return snapshot();
  },

  getPendingCompilerUrl(): string | null {
    return pendingCompilerUrl;
  },

  setPendingCompilerUrl(rawUrl: string | null): void {
    pendingCompilerUrl = rawUrl ? normalizeCompilerServerUrl(rawUrl) : null;
    broadcast(false);
  },

  confirmPendingCompilerUrl(customLabel?: string, persist = true): CompilerServerProfile | null {
    if (!pendingCompilerUrl) return null;
    const url = pendingCompilerUrl;
    pendingCompilerUrl = null;
    const existing = currentState.compilerServers.find((s) => s.url === url);
    if (existing) {
      currentState = {
        ...currentState,
        activeCompilerServerId: existing.id
      };
      if (persist) persistSettings(currentState);
      broadcast(true);
      return { ...existing };
    }
    return this.addCompilerServer(
      { label: customLabel?.trim() || deriveLabelFromUrl(url), url },
      true,
      persist
    );
  },

  dismissPendingCompilerUrl(): void {
    if (!pendingCompilerUrl) return;
    pendingCompilerUrl = null;
    broadcast(false);
  },

  subscribe(listener: SettingsListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Resets to default preset, default local server profile, serverless mode & clears listeners (primarily for unit tests). */
  reset(preset: NamedSkillPreset = DEFAULT_SKILL_PRESET): void {
    currentState = {
      preset,
      basePreset: preset,
      features: cloneFeatures(SKILL_PRESETS[preset]),
      uiFontScale: DEFAULT_FONT_SCALE,
      codeFontScale: DEFAULT_FONT_SCALE,
      compilerServers: defaultServers(),
      activeCompilerServerId: null
    };
    pendingCompilerUrl = null;
    listeners.clear();
  }
};
