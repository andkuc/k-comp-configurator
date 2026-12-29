// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure Python / MicroPython syntax highlighter (reuses Dark+/Light+ .tok-* CSS classes)
import type { Html } from '../html';
import { highlightTokens } from './highlight-tokens';

export function highlightPythonCode(src: string): Html {
  const tokenRe =
    /(#[^\n]*)|([fFbBrRuU]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))|(\b0[xX][0-9a-fA-F_]+\b|\b0[bB][01_]+\b|\b0[oO][0-7_]+\b|\b\d[\d_]*(?:\.\d[\d_]*)?\b)|(\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)|(\b(?:Pin|I2C|SoftI2C|ADC|PWM|UART|Timer|NeoPixel|WLAN|machine|time|neopixel|network|sys|select|int|float|str|bool|bytes|bytearray|list|dict|tuple|Exception|RuntimeError)\b)|(\b[A-Z][A-Z0-9_]{2,}\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\())/gm;
  return highlightTokens(src, tokenRe, ['tok-com', 'tok-str', 'tok-num', 'tok-kw', 'tok-type', 'tok-const', 'tok-fn']);
}
