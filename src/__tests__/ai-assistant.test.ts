// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Deterministic Unit Tests for the Optional, Clean-Eject AI Assistant Extension
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AI_STORAGE_KEY,
  AI_TOKEN_STORAGE_KEY,
  aiStore,
  normalizeAiBaseUrl,
  parseAiUrlParams
} from '../extensions/ai-assistant/ai-store';
import {
  buildAiContextPacket,
  buildSystemInstruction
} from '../extensions/ai-assistant/context-builder';
import {
  createThinkingTagFilter,
  probeAiServer,
  streamAiChatCompletion
} from '../extensions/ai-assistant/http-client';
import { renderAssistantMarkdown } from '../extensions/ai-assistant/markdown-render';
import { renderAiSettingsPanel } from '../extensions/ai-assistant/settings-panel';
import { KCOMP_V2_BOARD } from '../boards';
import { getDriverForComponent } from '../catalog/driver-pack-registry';
import { deriveEmpty } from './helpers/design';
import type { DerivedWorkspace } from '../types';

function makeDerived(): DerivedWorkspace {
  return {
    ...deriveEmpty(KCOMP_V2_BOARD.id),
    dipStates: [{ id: 1, pin: 'D2', name: 'START', defaultOn: true, on: true, reason: 'onboard' }],
    warnings: [
      { critical: false, text: 'Timer1 PWM on D9/D10 disabled while servo active' }
    ],
    sram: { used: 680, total: 2048, lines: [], tip: null },
    usbCurrent: { total: 120, lines: [] }
  };
}

describe('AI Assistant — Store, Token Isolation & URL Safety', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    aiStore.reset();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    aiStore.reset();
  });

  it('defaults to disabled with zero profiles and normalizes OpenAI/Open-WebUI URLs safely', () => {
    const snap = aiStore.init('');
    expect(snap.enabled).toBe(false);
    expect(snap.profiles).toHaveLength(0);
    expect(aiStore.isReadyForToolbar()).toBe(false);

    expect(normalizeAiBaseUrl('https://llm.example.org/api/')).toBe('https://llm.example.org/api');
    expect(normalizeAiBaseUrl('http://localhost:11434/v1/')).toBe('http://localhost:11434/v1');
    expect(normalizeAiBaseUrl('/ai-api/local-llm/')).toBe('/ai-api/local-llm');
    expect(normalizeAiBaseUrl('/_dev-ai')).toBe('/_dev-ai');
    expect(normalizeAiBaseUrl('/')).toBeNull();
    expect(normalizeAiBaseUrl('//evil.example.org/api')).toBeNull();
    expect(normalizeAiBaseUrl('/ai-api/../admin')).toBeNull();
    expect(normalizeAiBaseUrl('/ai-api/local-llm?token=1')).toBeNull();
    expect(normalizeAiBaseUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeAiBaseUrl('https://user:secret@llm.example.org/api')).toBeNull();
  });

  it('stores tokens in sessionStorage by default and clears both storages on logout', () => {
    aiStore.init('');
    aiStore.addProfile({ label: 'Lab LLM', baseUrl: 'https://llm.example.org/api', model: 'qwen-kcomp' });
    aiStore.setToken('sk-student-123');

    expect(sessionStorage.getItem(AI_TOKEN_STORAGE_KEY)).toBe('sk-student-123');
    expect(localStorage.getItem(AI_TOKEN_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(AI_STORAGE_KEY)).not.toContain('sk-student-123');

    aiStore.setRememberToken(true);
    expect(localStorage.getItem(AI_TOKEN_STORAGE_KEY)).toBe('sk-student-123');

    aiStore.clearToken();
    expect(aiStore.getToken()).toBe('');
    expect(sessionStorage.getItem(AI_TOKEN_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(AI_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('parses ?ai= URL params (full URLs and relative same-origin paths) without ever reading tokens', () => {
    const parsed = parseAiUrlParams('?ai=https%3A%2F%2Fllm.example.org%2Fapi&aiModel=kcomp-9b&aiLabel=ClassAI&token=should-ignore');
    expect(parsed).toEqual({
      baseUrl: 'https://llm.example.org/api',
      model: 'kcomp-9b',
      label: 'ClassAI'
    });
    expect(parseAiUrlParams('?ai=%2Fai-api%2Flocal-llm&aiModel=kcomp-9b')).toEqual({
      baseUrl: '/ai-api/local-llm',
      model: 'kcomp-9b'
    });

    aiStore.init('?ai=https%3A%2F%2Fllm.example.org%2Fapi&aiModel=kcomp-9b&aiLabel=ClassAI');
    expect(aiStore.isReadyForToolbar()).toBe(false);
    expect(aiStore.getPendingUrlConfig()?.baseUrl).toBe('https://llm.example.org/api');

    const confirmed = aiStore.confirmPendingUrlConfig();
    expect(confirmed?.model).toBe('kcomp-9b');
    expect(aiStore.isReadyForToolbar()).toBe(true);
    expect(aiStore.getToken()).toBe('');
  });
});

describe('AI Assistant — Deterministic Workspace Context Packer', () => {
  it('packs board, wired modules, warnings, placed-module APIs, sketch, compiler diagnostics & serial tail', () => {
    const bmpDrv = getDriverForComponent('bmp280', 'board-driver-cpp', 'atmega328p');
    expect(bmpDrv).not.toBeNull();

    const packet = buildAiContextPacket({
      derived: makeDerived(),
      activeModules: [
        {
          instanceId: 'm1',
          compId: 'bmp280',
          name: 'BMP280',
          interfaceName: 'I2C',
          i2cAddr: '0x76',
          powerRail: '3V3',
          pins: { sda: 'A4', scl: 'A5' },
          driver: bmpDrv,
          driverL10n: null
        }
      ],
      onboardEnabled: ['onboard_oled'],
      codeProfile: 'board-driver-cpp',
      codeBlocks: [{ blockId: 'b1', type: 'timer', config: { intervalMs: 250 } }],
      generatedSketch: '#include <kcomp_bmp280.h>\nvoid setup() {}\nvoid loop() {}',
      skillPreset: 'beginner',
      locale: 'de',
      activeWorkspace: 'device',
      projectName: 'Weather Station',
      compileSnapshot: {
        ok: false,
        boardId: 'kcomp-v2',
        codeProfile: 'board-driver-cpp',
        sourceCode: 'void loop() { foo(); }',
        diagnostics: [{ severity: 'error', file: 'main.ino', line: 12, message: "'foo' was not declared" }],
        timestampMs: Date.now()
      },
      serialLines: ['@KTEST I2C FOUND 0x76'],
      customCode: 'void loop() { /* custom */ }',
      selection: { hardware: true, apis: true, code: true, compiler: true, serial: true, customCode: true }
    });

    expect(packet.sectionsIncluded).toEqual(['hardware', 'apis', 'code', 'compiler', 'serial', 'customCode']);
    expect(packet.systemInstruction).toContain('Deutsch');
    expect(packet.systemInstruction).toContain('BEGINNER');
    expect(packet.systemInstruction).toContain('READ-ONLY');
    expect(packet.contextMarkdown).toContain('K-Comp V2');
    expect(packet.contextMarkdown).toContain('BMP280');
    expect(packet.contextMarkdown).toContain('kcomp_bmp280.h');
    expect(packet.contextMarkdown).toContain('initBMP280');
    expect(packet.contextMarkdown).toContain('Timer1 PWM');
    expect(packet.contextMarkdown).toContain("'foo' was not declared");
    expect(packet.contextMarkdown).toContain('@KTEST I2C FOUND 0x76');
    expect(packet.contextMarkdown).toContain('/* custom */');
    expect(packet.estimatedTokens).toBeGreaterThan(50);
  });

  it('adapts system instructions across Beginner, Intermediate, and Professional presets', () => {
    expect(buildSystemInstruction('beginner', 'de')).toContain('Socratic coach');
    expect(buildSystemInstruction('intermediate', 'en')).toContain('INTERMEDIATE');
    expect(buildSystemInstruction('professional', 'sq')).toContain('Shqip');
    expect(buildSystemInstruction('professional', 'en')).toContain('PROFESSIONAL');
  });
});

describe('AI Assistant — HTTP Client, SSE Streaming & Thinking Filter', () => {
  it('strips <think>...</think> blocks cleanly even when split across SSE chunks', () => {
    const filter = createThinkingTagFilter();
    const out = [
      filter.push('<thi'),
      filter.push('nk>internal reasoning'),
      filter.push('</thi'),
      filter.push('nk>\nFinal answer'),
      filter.flush()
    ].join('');
    expect(out).toBe('Final answer');
  });

  it('probes /models directly under configured /api baseUrl with Bearer token', async () => {
    let seenUrl = '';
    let seenAuth = '';
    const mockFetch: typeof fetch = async (input, init) => {
      seenUrl = String(input);
      seenAuth = (init?.headers as Record<string, string>)?.Authorization || '';
      return new Response(JSON.stringify({ data: [{ id: 'model-a' }, { id: 'model-b' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    };

    const res = await probeAiServer('https://llm.example.org/api/', 'tok-xyz', { fetchImpl: mockFetch });
    expect(seenUrl).toBe('https://llm.example.org/api/models');
    expect(seenAuth).toBe('Bearer tok-xyz');
    expect(res.online).toBe(true);
    expect(res.models).toEqual(['model-a', 'model-b']);
  });

  it('streams OpenAI SSE deltas and classifies HTTP 401 auth errors cleanly', async () => {
    const encoder = new TextEncoder();
    const sseBody = new ReadableStream({
      start(ctrl) {
        ctrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"<think>plan</think>Hello "}}]}\n\n'));
        ctrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"K-Comp!"}}]}\n\n'));
        ctrl.enqueue(encoder.encode('data: [DONE]\n\n'));
        ctrl.close();
      }
    });

    const deltas: string[] = [];
    const okRes = await streamAiChatCompletion({
      profile: { id: 'p1', label: 'Lab', baseUrl: 'https://llm.example.org/api', model: 'qwen-9b', stripThinking: true },
      token: 'tok-1',
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl: async () => new Response(sseBody, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
      onDelta: (chunk) => deltas.push(chunk)
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.content).toBe('Hello K-Comp!');
    expect(deltas.join('')).toBe('Hello K-Comp!');

    const errRes = await streamAiChatCompletion({
      profile: { id: 'p1', label: 'Lab', baseUrl: 'https://llm.example.org/api', model: 'qwen-9b' },
      token: 'bad-tok',
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl: async () => new Response('Unauthorized', { status: 401 })
    });
    expect(errRes.ok).toBe(false);
    expect(errRes.error?.code).toBe('auth');
  });

  const ask = (fetchImpl: typeof fetch, onDelta?: (chunk: string) => void) => streamAiChatCompletion({
    profile: { id: 'p1', label: 'Lab', baseUrl: 'https://llm.example.org/api', model: 'qwen-9b', stripThinking: true },
    token: '', messages: [{ role: 'user', content: 'Hi' }], fetchImpl, onDelta
  });
  const fails = (error: unknown): typeof fetch => async () => { throw error; };

  it('says whether somebody stopped it or the server was not reached (#214)', async () => {
    const stopped = new DOMException('The user aborted a request.', 'AbortError');
    expect(await ask(fails(stopped))).toEqual({ ok: false, content: '', error: { code: 'aborted', message: 'Cancelled' } });
    expect(await ask(fails(new TypeError('Failed to fetch')))).toEqual({ ok: false, content: '', error: { code: 'network', message: 'Failed to fetch' } });
    expect(await ask(fails(new Error('')))).toMatchObject({ error: { code: 'network', message: 'Network or CORS error' } });

    const probe = (error: unknown) => probeAiServer('https://llm.example.org/api', '', { fetchImpl: fails(error) });
    expect(await probe(stopped)).toEqual({ online: false, models: [], error: 'Request timed out' });
    expect(await probe(new TypeError('Failed to fetch'))).toEqual({ online: false, models: [], error: 'Failed to fetch' });
    expect(await probe(new Error(''))).toEqual({ online: false, models: [], error: 'Network / CORS error' });
  });

  it('keeps what had arrived when the connection breaks in the middle of the answer (#214)', async () => {
    const parts = ['data: {"choices":[{"delta":{"content":"Use A4"}}]}\n: keep alive\ndata: {"choi', 'ces":[{"delta":{"content":" and A5"}}]}\ndata: not json\n'];
    const body = new ReadableStream<Uint8Array>({
      pull(ctrl) {
        const part = parts.shift();
        if (part) ctrl.enqueue(new TextEncoder().encode(part));
        else ctrl.error(new TypeError('network error'));
      }
    });
    const res = await ask(async () => new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    expect(res).toEqual({ ok: false, content: 'Use A4 and A5', error: { code: 'network', message: 'network error' } });
  });

  it('takes a whole answer, too, from a server that does not stream (#214)', async () => {
    const answers = (body: unknown): typeof fetch => async () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const deltas: string[] = [];
    expect(await ask(answers({ choices: [{ message: { content: '<think>hm</think>Use A4' } }] }), (chunk) => deltas.push(chunk))).toEqual({ ok: true, content: 'Use A4' });
    expect(deltas.join('')).toBe('Use A4');
    expect(await ask(answers({ choices: [{ text: 'Use A5' }] }))).toEqual({ ok: true, content: 'Use A5' });
    expect(await ask(answers({ error: 'busy' }))).toEqual({ ok: true, content: '' });
  });
});

describe('AI Assistant — XSS-Safe Markdown Renderer', () => {
  it('escapes raw HTML tags and renders fenced code blocks with copy buttons', () => {
    const html = String(renderAssistantMarkdown('## Title\n<script>alert(1)</script>\n```cpp\ninitBMP280();\n```', 'Copy'));
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('data-ai-copy="initBMP280()%3B"');
    expect(html).toContain('Copy');
  });

  it('knows headings, lists, quotes, bold, italic and code, also inside of each other', () => {
    expect(String(renderAssistantMarkdown('# One\n### Two\n- **use `a*b` now**\n2. *it*\n> Note\n\nEnd', 'Copy'))).toBe([
      '<h3 class="ai-md-h">One</h3>', '<h4 class="ai-md-h">Two</h4>',
      '<ul class="ai-md-list"><li><strong>use <code class="ai-inline-code">a*b</code> now</strong></li><li><em>it</em></li></ul>',
      '<blockquote class="ai-md-quote">Note</blockquote>', '<p class="ai-md-p">End</p>'
    ].join('\n'));
  });

  it('shows what an answer says about its own marks as text', () => {
    // The mark of the renderer for a finished piece: an answer cannot ask for one
    expect(String(renderAssistantMarkdown('`x` \uE0000\uE000', 'Copy'))).toBe('<p class="ai-md-p"><code class="ai-inline-code">x</code> 0</p>');
  });

  it('the settings show the server out of a link as text', () => {
    const evil = '<img src=x onerror="alert(1)">';
    aiStore.init(`?ai=${encodeURIComponent('https://llm.example.org/api')}&aiModel=${encodeURIComponent(evil)}&aiLabel=${encodeURIComponent(evil)}`);
    const slot = document.createElement('div');
    renderAiSettingsPanel(slot);
    expect(slot.textContent).toContain(evil);
    aiStore.confirmPendingUrlConfig();
    renderAiSettingsPanel(slot);
    expect(slot.querySelector('.ai-srv-name')?.textContent).toContain(evil);
    expect(slot.querySelector('img')).toBeNull();
    aiStore.reset();
  });
});
