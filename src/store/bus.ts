// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Strictly Typed Application Event & Command Bus
import type { Html } from '../core/html';
import type { DerivedWorkspace, FlashTargetOptions, ProjectPart } from '../types';
import type { SettingsSectionId } from './settings-types';

export interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  duration?: number;
}

/** `duration` of a message that says what went wrong and what to do. */
export const READING_MS = 10000;

export interface AppEventMap {
  'workspace:recompute': void;
  'workspace:updated': DerivedWorkspace;
  'workspace:changed': { workspaceId: string; previousId: string };
  /** Go to another workspace, exactly like a click on its tab. For views that must not know the shell. */
  'workspace:open': { workspaceId: string };
  'node:changed': { nodeId: string; previousNodeId: string };
  'settings:changed': { preset: string };
  'compiler:changed': { serverId: string | null };
  'ui:toast': { msg: string; opts?: ToastOptions | null };
  'ui:setMobileView': { view: string };
  /** The canvas has to be in view; ui/layout/mobile-view.ts knows whether that takes a switch. */
  'ui:showBoard': void;
  /** Switch the colour theme with the same side effects as the top-bar ☀/☾ button (Settings › Display, #67). */
  'ui:setTheme': { theme: 'dark' | 'light' };
  /** Toggle Auto-Save with the same side effects as the Project-menu item (Settings › Project, #68). */
  'ui:setAutoSave': { enabled: boolean };
  'codeblock:spotlight': { blockId: string | null };
  /** Give a servo or a motor driver a battery of its own, or take it off again. The circuit code loads with the first one. */
  'supply:own': { instanceId: string };
  'supply:off': { instanceId: string };
  /** The project has other content now, its derived data and undo step are up to date. `parts`: which of the three are different (#54). */
  'project:changed': { parts: ReadonlyArray<ProjectPart> };
  /**
   * The design is about to be replaced as a whole. `history`: undo or redo, which keeps a repeat-mode placement open (#71).
   * `new`: *New design*. `loaded`: preset, file, share link, draft or another board.
   */
  'design:replaced': { reason: 'history' | 'new' | 'loaded' };
  /** The project is on another board now, before it is drawn. */
  'board:changed': { boardId: string };
  /** Click-to-place entry point (#70/#71): catalog item, search `Enter`, component info **Add**, circuit palette part. */
  'placement:request': {
    kind?: 'module' | 'discrete';
    id: string;
    quick?: boolean;
    repeatConfirms?: boolean;
    input?: 'pointer' | 'touch' | 'keyboard';
    mobile?: boolean;
  };
  /**
   * The user added a module (at once or click-to-place), before the recompute. `notice` names the toast that is there
   * already, if any; layout reactions are the UI's (#88).
   */
  'hardware:instanceAdded': { instanceId: string; compId: string; notice: 'pins-unassigned' | 'i2c-expanded' | null };
  /** A lab preset replaced the design, before the view fit and recompute (#88). */
  'preset:loaded': { presetId: string };
  'history:updateButtons': void;
  'viewport:applyViewBox': void;
  /** The view of a fresh start: the whole design, or on a phone the board alone while there is nothing else. */
  'viewport:resetFit': void;
  /** The canvas got another shape (#97): fits again, unless the view was moved by hand. */
  'viewport:refit': void;
  'viewport:panToComponent': { instanceId: string };
  'hover:net': { netId: string | null };
  'hover:hw': { hwId: string | null };
  'target:flash': FlashTargetOptions;
  'tooltip:showCustom': { html: Html; ev?: unknown };
  /** Stays next to the finger until something hides it (#95). */
  'tooltip:pin': { html: Html; at: { clientX: number; clientY: number } };
  'tooltip:move': { ev: unknown };
  'tooltip:hide': void;
  'modal:openComponentInfo': { compId: string };
  'modal:openBlockInfo': { type: string };
  'modal:openBlocksOverview': void;
  'modal:openSettings': { section?: SettingsSectionId };
  'preset:load': { presetId: string };
  'settings:renderExtensions': { container: unknown };
  'device:compileResult': {
    ok: boolean;
    boardId: string;
    codeProfile: string;
    sourceCode: string;
    diagnostics: ReadonlyArray<{ severity: string; file: string; line: number; message: string }>;
    error?: string;
  };
}

export interface AppCommandMap {
  /** Get the pictures of a board and of modules ready. `false`: there is none of the board. Without a promise all is there already. */
  'design:loadArt': {
    req: { boardId: string; svgFiles: ReadonlyArray<string> };
    res: boolean | Promise<boolean>;
  };
  'codegen:getSketch': {
    req: void;
    res: string;
  };
}

type EventListener<T> = (payload: T) => void;
type CommandHandler<Req, Res> = (req: Req) => Res;

class TypedAppBus {
  // Which payload a function takes follows from its name here. A Map cannot say that, so for it they take `never`: it holds all of
  // them, and only emit() and invoke(), which know the name, can call one.
  private listeners = new Map<keyof AppEventMap, Set<EventListener<never>>>();
  private handlers = new Map<keyof AppCommandMap, CommandHandler<never, unknown>>();

  on<K extends keyof AppEventMap>(event: K, fn: EventListener<AppEventMap[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  /** Everybody hears of it, also when one of them fails: a picture that cannot be drawn must not cost the draft (#213). The error goes on then. */
  emit<K extends keyof AppEventMap>(
    ...args: AppEventMap[K] extends void
      ? [event: K]
      : undefined extends AppEventMap[K]
        ? [event: K, payload?: AppEventMap[K]]
        : [event: K, payload: AppEventMap[K]]
  ): void {
    const [event, payload] = args as [K, AppEventMap[K]];
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    const errors: unknown[] = [];
    for (const fn of Array.from(set)) {
      try {
        fn(payload as never);
      } catch (err) {
        errors.push(err);
      }
    }
    if (!errors.length) return;
    for (const err of errors.slice(1)) console.error(`Another listener of ${event} failed:`, err);
    throw errors[0];
  }

  handle<K extends keyof AppCommandMap>(
    cmd: K,
    handler: CommandHandler<AppCommandMap[K]['req'], AppCommandMap[K]['res']>
  ): () => void {
    this.handlers.set(cmd, handler);
    return () => {
      if (this.handlers.get(cmd) === handler) {
        this.handlers.delete(cmd);
      }
    };
  }

  invoke<K extends keyof AppCommandMap>(
    ...args: AppCommandMap[K]['req'] extends void
      ? [cmd: K]
      : [cmd: K, req: AppCommandMap[K]['req']]
  ): AppCommandMap[K]['res'] | undefined {
    const [cmd, req] = args as [K, AppCommandMap[K]['req']];
    const handler = this.handlers.get(cmd);
    if (!handler) return undefined;
    return handler(req as never) as AppCommandMap[K]['res'];
  }

  reset(): void {
    this.listeners.clear();
    this.handlers.clear();
  }
}

export const appBus = new TypedAppBus();
