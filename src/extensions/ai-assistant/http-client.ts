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
    const data = await res.json().catch(() => ({}));
    return {
      online: true,
      latencyMs,
      models: extractModelsFromPayload(data)
    };
  } catch (err: any) {
    const aborted = err && err.name === 'AbortError';
    return {
      online: false,
      models: [],
      error: aborted ? 'Request timed out' : (err?.message || 'Network / CORS error')
    };
  } finally {
    clearTimeout(timeoutId);
    opts.signal?.removeEventListener('abort', onParentAbort);
  }
}

export async function streamAiChatCompletion(options: AiStreamOptions): Promise<AiStreamResult> {
  const fetchFn = options.fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, content: '', error: { code: 'invalid', message: 'fetch API unavailable' } };
  }
  const baseUrl = options.profile.baseUrl.replace(/\/+$/, '');
  const model = options.profile.model.trim();
  if (!baseUrl || !model) {
    return { ok: false, content: '', error: { code: 'invalid', message: 'Missing server URL or model ID' } };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream, application/json'
  };
  if (options.token.trim()) {
    headers.Authorization = `Bearer ${options.token.trim()}`;
  }

  const body = JSON.stringify({
    model,
    messages: options.messages,
    stream: true,
    ...(options.temperature !== undefined ? { temperature: options.temperature } : { temperature: 0.3 }),
    ...(options.maxTokens !== undefined ? { max_tokens: options.maxTokens } : { max_tokens: 2048 })
  });

  const stripThinking = options.profile.stripThinking !== false;
  const thinkFilter = stripThinking ? createThinkingTagFilter() : null;
  let fullText = '';

  const emitChunk = (rawText: string) => {
    if (!rawText) return;
    const clean = thinkFilter ? thinkFilter.push(rawText) : rawText;
    if (clean) {
      fullText += clean;
      options.onDelta?.(clean, fullText);
    }
  };

  try {
    const res = await fetchFn(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body,
      signal: options.signal
    });

    if (!res.ok) {
      const errTxt = await res.text().catch(() => '');
      return { ok: false, content: '', error: classifyHttpError(res.status, errTxt) };
    }

    const contentType = (res.headers?.get('content-type') || '').toLowerCase();

    // Non-streaming JSON fallback (e.g. if server/proxy returns plain JSON)
    if (contentType.includes('application/json') || !res.body || typeof res.body.getReader !== 'function') {
      const json = (await res.json().catch(() => null)) as {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
      } | null;
      const msg = json?.choices?.[0]?.message?.content ?? json?.choices?.[0]?.text ?? '';
      emitChunk(msg);
      if (thinkFilter) {
        const tail = thinkFilter.flush();
        if (tail) {
          fullText += tail;
          options.onDelta?.(tail, fullText);
        }
      }
      return { ok: true, content: fullText.trim() };
    }

    // Standard OpenAI SSE streaming
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let lineBuf = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      lineBuf += decoder.decode(value, { stream: true });

      let nlIdx: number;
      while ((nlIdx = lineBuf.indexOf('\n')) !== -1) {
        const rawLine = lineBuf.slice(0, nlIdx).trim();
        lineBuf = lineBuf.slice(nlIdx + 1);
        if (!rawLine || !rawLine.startsWith('data:')) continue;
        const payload = rawLine.slice(5).trim();
        if (payload === '[DONE]') continue;
        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? '';
          if (delta) emitChunk(delta);
        } catch {
          // Ignore malformed keep-alive or partial SSE comments
        }
      }
    }

    if (thinkFilter) {
      const tail = thinkFilter.flush();
      if (tail) {
        fullText += tail;
        options.onDelta?.(tail, fullText);
      }
    }

    return { ok: true, content: fullText.trim() };
  } catch (err: any) {
    if (err && err.name === 'AbortError') {
      return { ok: false, content: fullText.trim(), error: { code: 'aborted', message: 'Cancelled' } };
    }
    return {
      ok: false,
      content: fullText.trim(),
      error: { code: 'network', message: err?.message || 'Network or CORS error' }
    };
  }
}
