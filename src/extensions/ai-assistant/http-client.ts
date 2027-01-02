// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency OpenAI-Compatible HTTP & SSE Streaming Client (supports /api and /v1 baseUrls, 100% DOM-Free)
import type {
  AiClientError,
  AiProbeResult,
  AiStreamOptions,
  AiStreamResult
} from './types';

const DEFAULT_PROBE_TIMEOUT_MS = 8000;

/**
 * Stateful streaming filter that strips optional `<think>...</think>` blocks even when split across SSE chunks.
 */
export function createThinkingTagFilter(): {
  push(chunk: string): string;
  flush(): string;
} {
  let inThink = false;
  let pending = '';

  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  function longestPartialSuffix(text: string, tag: string): number {
    const lower = text.toLowerCase();
    const maxLen = Math.min(text.length, tag.length - 1);
    for (let len = maxLen; len > 0; len--) {
      if (lower.endsWith(tag.slice(0, len))) return len;
    }
    return 0;
  }

  function process(chunk: string, isEnd: boolean): string {
    let buf = pending + chunk;
    pending = '';
    let out = '';

    while (buf.length > 0) {
      const lower = buf.toLowerCase();
      if (!inThink) {
        const openIdx = lower.indexOf(OPEN_TAG);
        if (openIdx !== -1) {
          out += buf.slice(0, openIdx);
          buf = buf.slice(openIdx + OPEN_TAG.length);
          inThink = true;
          continue;
        }
        if (!isEnd) {
          const keep = longestPartialSuffix(buf, OPEN_TAG);
          if (keep > 0) {
            out += buf.slice(0, buf.length - keep);
            pending = buf.slice(buf.length - keep);
            break;
          }
        }
        out += buf;
        break;
      } else {
        const closeIdx = lower.indexOf(CLOSE_TAG);
        if (closeIdx !== -1) {
          buf = buf.slice(closeIdx + CLOSE_TAG.length).replace(/^\s*\n?/, '');
          inThink = false;
          continue;
        }
        if (!isEnd) {
          const keep = longestPartialSuffix(buf, CLOSE_TAG);
          pending = keep > 0 ? buf.slice(buf.length - keep) : '';
        }
        break;
      }
    }
    return out;
  }

  return {
    push: (chunk: string) => process(chunk, false),
    flush: () => process('', true)
  };
}

function classifyHttpError(status: number, bodyText: string): AiClientError {
  const detail = bodyText.trim().slice(0, 220);
  if (status === 401 || status === 403) {
    return { code: 'auth', status, message: detail || `HTTP ${status}` };
  }
  if (status === 429 || status === 503) {
    return { code: 'rate_limit', status, message: detail || `HTTP ${status}` };
  }
  return { code: 'http', status, message: detail || `HTTP ${status}` };
}

function extractModelsFromPayload(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as { data?: unknown; models?: unknown };
  const list = Array.isArray(obj.data) ? obj.data : Array.isArray(obj.models) ? obj.models : [];
  const out: string[] = [];
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim());
    else if (item && typeof item === 'object') {
      const id = (item as { id?: unknown; name?: unknown }).id ?? (item as { name?: unknown }).name;
      if (typeof id === 'string' && id.trim()) out.push(id.trim());
    }
  }
  return Array.from(new Set(out));
}

/** A request that somebody stopped ends with a `DOMException`, which is not an `Error` everywhere. */
const isError = (err: unknown): err is Error => err instanceof Error || err instanceof DOMException;
const isAbort = (err: unknown): boolean => isError(err) && err.name === 'AbortError';
const messageOf = (err: unknown): string => (isError(err) ? err.message : String(err));

export async function probeAiServer(
  baseUrl: string,
  token: string,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch; timeoutMs?: number } = {}
): Promise<AiProbeResult> {
  const fetchFn = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { online: false, models: [], error: 'fetch API unavailable' };
  }

  const ac = new AbortController();
  const timeoutId = setTimeout(() => ac.abort(), opts.timeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS);
  const onParentAbort = () => ac.abort();
  opts.signal?.addEventListener('abort', onParentAbort, { once: true });

  const start = Date.now();
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
    const res = await fetchFn(`${baseUrl.replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers,
      signal: ac.signal
    });
    const latencyMs = Math.max(1, Date.now() - start);
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const authError = res.status === 401 || res.status === 403;
      return {
        online: false,
        latencyMs,
        models: [],
        authError,
        error: txt.trim().slice(0, 180) || `HTTP ${res.status}`
      };
    }
    const data: unknown = await res.json().catch(() => ({}));
    return {
      online: true,
      latencyMs,
      models: extractModelsFromPayload(data)
    };
  } catch (err) {
    return { online: false, models: [], error: isAbort(err) ? 'Request timed out' : (messageOf(err) || 'Network / CORS error') };
  } finally {
    clearTimeout(timeoutId);
    opts.signal?.removeEventListener('abort', onParentAbort);
  }
}

/** The text in an answer, or in a piece of a streamed one. It comes from a server, so each part of it can be missing or something else. */
function textIn(payload: unknown): string {
  interface Choice { delta?: { content?: unknown } | null; message?: { content?: unknown } | null; text?: unknown }
  const choices = (payload as { choices?: unknown } | null)?.choices;
  const choice = Array.isArray(choices) ? (choices[0] as Choice | null | undefined) : null;
  const text = choice?.delta?.content ?? choice?.message?.content ?? choice?.text;
  return typeof text === 'string' ? text : '';
}

async function* readLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  let rest = '';
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    const lines = (rest + decoder.decode(chunk.value, { stream: true })).split('\n');
    rest = lines.pop() ?? '';
    yield* lines;
  }
}

/** The pieces of a streamed answer (OpenAI SSE): one JSON in each line with `data:`. */
async function* streamedTexts(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  for await (const line of readLines(body)) {
    const data = /^data:(.*)$/.exec(line.trim())?.[1].trim();
    if (!data || data === '[DONE]') continue;
    let payload: unknown = null;
    try {
      payload = JSON.parse(data);
    } catch {
      // Keep-alives and comments of a proxy are no JSON, the answer goes on behind them
    }
    yield textIn(payload);
  }
}

/** Streamed or, from a server or proxy that does not do that, all at once. */
async function* textsOf(res: Response): AsyncGenerator<string> {
  const isJson = (res.headers?.get('content-type') || '').toLowerCase().includes('application/json');
  if (!isJson && typeof res.body?.getReader === 'function') yield* streamedTexts(res.body);
  else yield textIn(await res.json().catch(() => null));
}

/** Collects the answer and tells `onDelta` about each piece, without what the model thinks to itself. */
function collectAnswer({ profile, onDelta }: AiStreamOptions) {
  const filter = profile.stripThinking !== false ? createThinkingTagFilter() : null;
  let content = '';
  const append = (piece: string): void => {
    if (!piece) return;
    content += piece;
    onDelta?.(piece, content);
  };
  return {
    add: (text: string): void => append(filter && text ? filter.push(text) : text),
    end: (): void => append(filter?.flush() ?? ''),
    content: (): string => content.trim()
  };
}

function buildChatRequest({ profile, token, messages, temperature = 0.3, maxTokens = 2048, signal }: AiStreamOptions): RequestInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' };
  if (token.trim()) headers.Authorization = `Bearer ${token.trim()}`;
  const body = JSON.stringify({ model: profile.model.trim(), messages, stream: true, temperature, max_tokens: maxTokens });
  return { method: 'POST', headers, body, signal };
}

export async function streamAiChatCompletion(options: AiStreamOptions): Promise<AiStreamResult> {
  const failed = (error: AiClientError, content = ''): AiStreamResult => ({ ok: false, content, error });
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') return failed({ code: 'invalid', message: 'fetch API unavailable' });
  const baseUrl = options.profile.baseUrl.replace(/\/+$/, '');
  if (!baseUrl || !options.profile.model.trim()) return failed({ code: 'invalid', message: 'Missing server URL or model ID' });

  const answer = collectAnswer(options);
  try {
    const res = await fetchFn(`${baseUrl}/chat/completions`, buildChatRequest(options));
    if (!res.ok) return failed(classifyHttpError(res.status, await res.text().catch(() => '')));
    for await (const text of textsOf(res)) answer.add(text);
    answer.end();
    return { ok: true, content: answer.content() };
  } catch (err) {
    const error: AiClientError = isAbort(err)
      ? { code: 'aborted', message: 'Cancelled' }
      : { code: 'network', message: messageOf(err) || 'Network or CORS error' };
    return failed(error, answer.content());
  }
}
