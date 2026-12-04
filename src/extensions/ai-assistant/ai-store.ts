// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Isolated Storage & Profile Store for the Optional AI Assistant (sessionStorage-default Tokens, Zero Core Pollution)
import type {
  AiContextSelection,
  AiExtensionState,
  AiServerProfile,
  PendingAiUrlConfig
} from './types';

export const AI_STORAGE_KEY = 'kcomp_ai_assistant_v1';
export const AI_TOKEN_STORAGE_KEY = 'kcomp_ai_token_v1';

const DEFAULT_CONTEXT_SELECTION: Readonly<AiContextSelection> = {
  hardware: true,
  apis: true,
  code: true,
  compiler: false,
  serial: false,
  customCode: false
};

interface PersistedAiConfig {
  enabled?: boolean;
  profiles?: unknown;
  activeProfileId?: unknown;
  rememberToken?: boolean;
  contextSelection?: Partial<Record<keyof AiContextSelection, unknown>>;
}

type AiStoreListener = (snap: Readonly<AiExtensionState>) => void;

/**
 * Normalizes an OpenAI-compatible base URL:
 * - Full `http://` or `https://` URLs (strips trailing slash, rejects embedded credentials), supporting `/api` and `/v1`.
 * - Safe relative Same-Origin paths (e.g. `/ai-api/local-llm`, `/_dev-ai`, `/api`), rejecting protocol-relative `//`,
 *   traversal segments `..`, whitespace, query strings, and fragments.
 */
export function normalizeAiBaseUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || /[\s?#\\]/.test(trimmed)) return null;
    const cleanPath = trimmed.replace(/\/+$/, '');
    if (!cleanPath || /(^|\/)\.\.(\/|$)/.test(cleanPath)) return null;
    return cleanPath;
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    const cleanPath = u.pathname.replace(/\/+$/, '');
    return `${u.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

/**
 * Safely parses optional `?ai=<baseUrl>&aiModel=<id>&aiLabel=<name>` URL parameters.
 * NEVER reads tokens from URL parameters and NEVER activates without explicit user confirmation.
 */
export function parseAiUrlParams(search?: string): PendingAiUrlConfig | null {
  try {
    const rawSearch = search !== undefined ? search : (typeof window !== 'undefined' ? window.location.search : '');
    if (!rawSearch) return null;
    const params = new URLSearchParams(rawSearch);
    const rawUrl = params.get('ai');
    if (!rawUrl) return null;
    const baseUrl = normalizeAiBaseUrl(rawUrl);
    if (!baseUrl) return null;
    const model = (params.get('aiModel') || '').trim() || undefined;
    const label = (params.get('aiLabel') || '').trim().slice(0, 48) || undefined;
    return { baseUrl, ...(model ? { model } : {}), ...(label ? { label } : {}) };
  } catch {
    return null;
  }
}

function deriveLabelFromUrl(url: string): string {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function sanitizeProfiles(raw: unknown): AiServerProfile[] {
  if (!Array.isArray(raw)) return [];
  const out: AiServerProfile[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const baseUrl = typeof obj.baseUrl === 'string' ? normalizeAiBaseUrl(obj.baseUrl) : null;
    const model = typeof obj.model === 'string' ? obj.model.trim() : '';
    if (!id || !baseUrl || seen.has(id)) continue;
    seen.add(id);
    const label = typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : deriveLabelFromUrl(baseUrl);
    out.push({
      id,
      label,
      baseUrl,
      model,
      stripThinking: obj.stripThinking !== false
    });
  }
  return out;
}

function cloneSelection(src: Readonly<AiContextSelection>): AiContextSelection {
  return { ...src };
}

function readStoredToken(remember: boolean): string {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const s = sessionStorage.getItem(AI_TOKEN_STORAGE_KEY);
      if (s && s.trim()) return s.trim();
    }
    if (remember && typeof localStorage !== 'undefined') {
      const l = localStorage.getItem(AI_TOKEN_STORAGE_KEY);
      if (l && l.trim()) return l.trim();
    }
  } catch {
    // Storage unavailable in restricted context
  }
  return '';
}

function writeStoredToken(token: string, remember: boolean): void {
  const clean = token.trim();
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (clean) sessionStorage.setItem(AI_TOKEN_STORAGE_KEY, clean);
      else sessionStorage.removeItem(AI_TOKEN_STORAGE_KEY);
    }
    if (typeof localStorage !== 'undefined') {
      if (clean && remember) localStorage.setItem(AI_TOKEN_STORAGE_KEY, clean);
      else localStorage.removeItem(AI_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

let stateEnabled = false;
let stateProfiles: AiServerProfile[] = [];
let stateActiveProfileId: string | null = null;
let stateRememberToken = false;
let stateToken = '';
let stateContextSelection: AiContextSelection = cloneSelection(DEFAULT_CONTEXT_SELECTION);
let pendingUrlConfig: PendingAiUrlConfig | null = null;
const listeners = new Set<AiStoreListener>();

function snapshot(): AiExtensionState {
  return {
    enabled: stateEnabled,
    capabilityMode: 'readonly',
    profiles: stateProfiles.map((p) => ({ ...p })),
    activeProfileId: stateActiveProfileId,
    rememberToken: stateRememberToken,
    hasToken: stateToken.length > 0,
    contextSelection: cloneSelection(stateContextSelection)
  };
}

function persistConfig(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const payload: PersistedAiConfig = {
      enabled: stateEnabled,
      profiles: stateProfiles,
      activeProfileId: stateActiveProfileId,
      rememberToken: stateRememberToken,
      contextSelection: stateContextSelection
    };
    localStorage.setItem(AI_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function notify(): void {
  const snap = snapshot();
  for (const fn of Array.from(listeners)) {
    fn(snap);
  }
}

export const aiStore = {
  init(search?: string): AiExtensionState {
    stateEnabled = false;
    stateProfiles = [];
    stateActiveProfileId = null;
    stateRememberToken = false;
    stateContextSelection = cloneSelection(DEFAULT_CONTEXT_SELECTION);

    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(AI_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as PersistedAiConfig;
          stateProfiles = sanitizeProfiles(parsed.profiles);
          stateEnabled = parsed.enabled === true;
          stateRememberToken = parsed.rememberToken === true;
          if (typeof parsed.activeProfileId === 'string') {
            stateActiveProfileId = stateProfiles.some((p) => p.id === parsed.activeProfileId)
              ? parsed.activeProfileId
              : null;
          }
          if (parsed.contextSelection && typeof parsed.contextSelection === 'object') {
            const keys: Array<keyof AiContextSelection> = ['hardware', 'apis', 'code', 'compiler', 'serial', 'customCode'];
            for (const k of keys) {
              if (typeof parsed.contextSelection[k] === 'boolean') {
                stateContextSelection[k] = parsed.contextSelection[k] as boolean;
              }
            }
          }
        }
      }
    } catch {
      // Corrupt localStorage ignored cleanly
    }

    stateToken = readStoredToken(stateRememberToken);
    const fromUrl = parseAiUrlParams(search);
    const active = this.getActiveProfile();
    pendingUrlConfig =
      fromUrl && (!active || active.baseUrl !== fromUrl.baseUrl || (fromUrl.model && active.model !== fromUrl.model))
        ? fromUrl
        : null;

    notify();
    return snapshot();
  },

  get(): Readonly<AiExtensionState> {
    return snapshot();
  },

  getActiveProfile(): AiServerProfile | null {
    if (!stateActiveProfileId) return null;
    const found = stateProfiles.find((p) => p.id === stateActiveProfileId);
    return found ? { ...found } : null;
  },

  isReadyForToolbar(): boolean {
    return stateEnabled && this.getActiveProfile() !== null;
  },

  setEnabled(enabled: boolean): AiExtensionState {
    const next = Boolean(enabled);
    if (stateEnabled === next) return snapshot();
    stateEnabled = next;
    persistConfig();
    notify();
    return snapshot();
  },

  addProfile(
    input: { label?: string; baseUrl: string; model?: string; stripThinking?: boolean },
    activate = true
  ): AiServerProfile {
    const baseUrl = normalizeAiBaseUrl(input.baseUrl);
    if (!baseUrl) {
      throw new Error(`Invalid AI server URL: "${input.baseUrl}"`);
    }
    const label = (input.label || '').trim() || deriveLabelFromUrl(baseUrl);
    const model = (input.model || '').trim();
    const id = `ai_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const profile: AiServerProfile = {
      id,
      label,
      baseUrl,
      model,
      stripThinking: input.stripThinking !== false
    };
    stateProfiles = [...stateProfiles, profile];
    if (activate) {
      stateActiveProfileId = profile.id;
      stateEnabled = true;
    }
    persistConfig();
    notify();
    return { ...profile };
  },

  updateProfile(id: string, patch: { label?: string; baseUrl?: string; model?: string; stripThinking?: boolean }): AiServerProfile | null {
    const idx = stateProfiles.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const cur = stateProfiles[idx];
    const nextUrl = patch.baseUrl !== undefined ? normalizeAiBaseUrl(patch.baseUrl) : cur.baseUrl;
    if (!nextUrl) throw new Error(`Invalid AI server URL: "${patch.baseUrl}"`);
    const updated: AiServerProfile = {
      id: cur.id,
      label: patch.label !== undefined ? (patch.label.trim() || deriveLabelFromUrl(nextUrl)) : cur.label,
      baseUrl: nextUrl,
      model: patch.model !== undefined ? patch.model.trim() : cur.model,
      stripThinking: patch.stripThinking !== undefined ? patch.stripThinking : cur.stripThinking
    };
    stateProfiles = stateProfiles.map((p, i) => (i === idx ? updated : p));
    persistConfig();
    notify();
    return { ...updated };
  },

  setActiveProfile(id: string | null): AiExtensionState {
    stateActiveProfileId = id && stateProfiles.some((p) => p.id === id) ? id : null;
    persistConfig();
    notify();
    return snapshot();
  },

  removeProfile(id: string): AiExtensionState {
    stateProfiles = stateProfiles.filter((p) => p.id !== id);
    if (stateActiveProfileId === id) {
      stateActiveProfileId = stateProfiles[0]?.id || null;
      if (!stateActiveProfileId) stateEnabled = false;
    }
    persistConfig();
    notify();
    return snapshot();
  },

  getToken(): string {
    return stateToken;
  },

  setToken(token: string, remember?: boolean): AiExtensionState {
    if (typeof remember === 'boolean') {
      stateRememberToken = remember;
    }
    stateToken = token.trim();
    writeStoredToken(stateToken, stateRememberToken);
    persistConfig();
    notify();
    return snapshot();
  },

  setRememberToken(remember: boolean): AiExtensionState {
    stateRememberToken = Boolean(remember);
    writeStoredToken(stateToken, stateRememberToken);
    persistConfig();
    notify();
    return snapshot();
  },

  clearToken(): AiExtensionState {
    stateToken = '';
    writeStoredToken('', false);
    notify();
    return snapshot();
  },

  setContextFlag(key: keyof AiContextSelection, enabled: boolean): AiExtensionState {
    const next = Boolean(enabled);
    if (stateContextSelection[key] === next) return snapshot();
    stateContextSelection = { ...stateContextSelection, [key]: next };
    persistConfig();
    notify();
    return snapshot();
  },

  getPendingUrlConfig(): PendingAiUrlConfig | null {
    return pendingUrlConfig ? { ...pendingUrlConfig } : null;
  },

  confirmPendingUrlConfig(): AiServerProfile | null {
    if (!pendingUrlConfig) return null;
    const cfg = pendingUrlConfig;
    pendingUrlConfig = null;
    const existing = stateProfiles.find((p) => p.baseUrl === cfg.baseUrl && (!cfg.model || p.model === cfg.model));
    if (existing) {
      stateActiveProfileId = existing.id;
      stateEnabled = true;
      persistConfig();
      notify();
      return { ...existing };
    }
    return this.addProfile(
      {
        label: cfg.label || deriveLabelFromUrl(cfg.baseUrl),
        baseUrl: cfg.baseUrl,
        model: cfg.model || ''
      },
      true
    );
  },

  dismissPendingUrlConfig(): void {
    if (!pendingUrlConfig) return;
    pendingUrlConfig = null;
    notify();
  },

  subscribe(fn: AiStoreListener): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },

  reset(): void {
    stateEnabled = false;
    stateProfiles = [];
    stateActiveProfileId = null;
    stateRememberToken = false;
    stateToken = '';
    stateContextSelection = cloneSelection(DEFAULT_CONTEXT_SELECTION);
    pendingUrlConfig = null;
    listeners.clear();
  }
};
