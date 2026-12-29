// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// One page of the browser over the DevTools protocol (Node 22 fetch + WebSocket, no dependencies).
import { setTimeout as sleep } from 'node:timers/promises';

const POLL_MS = 120;

/** One page target over the DevTools protocol: `send`, events via `on`, `evaluate` and `navigate`. */
export class CdpPage {
  static async open(port) {
    if (typeof WebSocket !== 'function') throw new Error('This Node.js has no global WebSocket; use Node 22 or newer.');
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools WebSocket failed')); });
    return new CdpPage(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.closed = false;
    // A crashed browser must end the run: an answer that never comes would hang it, or let Node exit with code 0.
    ws.onclose = () => {
      this.closed = true;
      for (const { reject, method } of this.pending.values()) reject(new Error(`${method}: browser connection closed`));
      this.pending.clear();
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject, method } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else ok(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params);
      }
    };
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error(`${method}: browser connection closed`));
    return new Promise((res, rej) => {
      const id = ++this.seq;
      this.pending.set(id, { resolve: res, reject: rej, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  once(method, timeoutMs) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error(`Timed out waiting for ${method}`)), timeoutMs);
      const list = this.listeners.get(method) || [];
      const fn = (params) => { clearTimeout(timer); list.splice(list.indexOf(fn), 1); res(params); };
      list.push(fn);
      this.listeners.set(method, list);
    });
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluation failed');
    }
    return r.result.value;
  }

  async navigate(url, timeoutMs = 60000) {
    const loaded = this.once('Page.loadEventFired', timeoutMs);
    await this.send('Page.navigate', { url });
    await loaded;
  }

  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

/** Waits until `expression` is truthy in the page. `what` names it in the message when that takes too long. */
export async function waitFor(page, expression, timeoutMs, what = expression) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await page.evaluate(`Boolean(${expression})`).catch(() => false)) return;
    if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
    await sleep(POLL_MS);
  }
}
