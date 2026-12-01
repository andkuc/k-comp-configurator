// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Python / MicroPython syntax highlighter (reuses Dark+/Light+ .tok-* CSS classes)
import { escapeHtml } from '../state';

export function highlightPythonCode(src: string): string {
  const tokenRe =
    /(#[^\n]*)|([fFbBrRuU]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))|(\b0[xX][0-9a-fA-F_]+\b|\b0[bB][01_]+\b|\b0[oO][0-7_]+\b|\b\d[\d_]*(?:\.\d[\d_]*)?\b)|(\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)|(\b(?:Pin|I2C|SoftI2C|ADC|PWM|UART|Timer|NeoPixel|WLAN|machine|time|neopixel|network|sys|select|int|float|str|bool|bytes|bytearray|list|dict|tuple|Exception|RuntimeError)\b)|(\b[A-Z][A-Z0-9_]{2,}\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\())/gm;

  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(src.slice(lastIdx, m.index));
    }
    const txt = escapeHtml(m[0]);
    let cls = '';
    if (m[1]) cls = 'tok-com';
    else if (m[2]) cls = 'tok-str';
    else if (m[3]) cls = 'tok-num';
    else if (m[4]) cls = 'tok-kw';
    else if (m[5]) cls = 'tok-type';
    else if (m[6]) cls = 'tok-const';
    else if (m[7]) cls = 'tok-fn';
    out += cls ? `<span class="${cls}">${txt}</span>` : txt;
    lastIdx = tokenRe.lastIndex;
  }
  if (lastIdx < src.length) {
    out += escapeHtml(src.slice(lastIdx));
  }
  return out;
}
