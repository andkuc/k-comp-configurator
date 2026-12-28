// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// jsdom walks through the whole page for every `querySelector('#id')`, and one drawing of the app asks for hundreds of them. A
// browser looks an id up. Imported for this alone, it makes jsdom do the same: tests on the real page take half the time.
const { querySelector } = Document.prototype;

Document.prototype.querySelector = function (this: Document, selector: string): Element | null {
  const id = /^#([\w-]+)$/.exec(selector)?.[1];
  return id ? this.getElementById(id) : querySelector.call(this, selector);
};
