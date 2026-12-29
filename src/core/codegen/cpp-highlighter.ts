// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure C/C++ syntax and function-signature highlighter (Dark+/Light+ CSS token classes)
import { html, joinHtml, type Html } from '../html';
import { highlightTokens } from './highlight-tokens';

const CPP_KEYWORDS_RE =
  /^(?:void|int|bool|float|double|char|byte|long|short|unsigned|signed|const|static|struct|class|if|else|for|while|do|switch|case|default|break|continue|return|true|false|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|uint|ulong|float_t)$/;

export function highlightCppCode(src: string): Html {
  const tokenRe =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(^[ \t]*#[a-zA-Z_]+)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(<[A-Za-z0-9_./-]+\.h>)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?[fFuUlL]*\b)|(\b(?:void|int|bool|float|double|char|byte|long|short|unsigned|signed|const|static|struct|class|if|else|for|while|do|switch|case|default|break|continue|return|true|false|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|uint|ulong|float_t)\b)|(\b(?:Serial|Wire|SoftwareSerial|RH_ASK|F|BMI160Data|GPSData|GPSCardinal|AS7343Data|GY302Mode|DS18B20Data|SPS30Data|TOF400CData|TOF400CMode|KY039Data|JoystickState|JoystickDirection|ButtonCallback|GridRenderCallback|GridCursorCallback|[A-Za-z][A-Za-z0-9_]*_t)\b)|(\b[A-Z][A-Z0-9_]{2,}\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\())/gm;
  return highlightTokens(src, tokenRe, ['tok-com', 'tok-prep', 'tok-str', 'tok-hdr', 'tok-num', 'tok-kw', 'tok-type', 'tok-const', 'tok-fn']);
}

// Highlights C/C++ function & macro prototypes including parameter variable names (.tok-var)
export function highlightCppSignature(sig: string): Html {
  const openIdx = sig.indexOf('(');
  const closeIdx = sig.lastIndexOf(')');
  if (openIdx === -1 || closeIdx <= openIdx) {
    return highlightCppCode(sig);
  }
  const head = highlightCppCode(sig.slice(0, openIdx));
  const paramStr = sig.slice(openIdx + 1, closeIdx);
  const tail = highlightCppCode(sig.slice(closeIdx + 1));

  if (!paramStr.trim()) {
    return html`${head}()${tail}`;
  }

  const params = paramStr
    .split(',')
    .map((raw) => {
      const lead = raw.match(/^\s*/)?.[0] ?? '';
      const trail = raw.match(/\s*$/)?.[0] ?? '';
      const p = raw.trim();
      if (!p || p === 'void') return html`${lead}${highlightCppCode(p)}${trail}`;

      // Highlight last identifier (the parameter variable name) as .tok-var unless it's a macro/keyword/number
      const vm = p.match(/^([\s\S]*?)([a-zA-Z_][a-zA-Z0-9_]*)(\[\])?(\s*=\s*[\s\S]+)?$/);
      if (!vm) return html`${lead}${highlightCppCode(p)}${trail}`;

      const [, prefix, name, brackets = '', defVal = ''] = vm;
      const isMacroOrKw = /^[A-Z][A-Z0-9_]{2,}$/.test(name) || CPP_KEYWORDS_RE.test(name);
      const nameHtml = isMacroOrKw ? highlightCppCode(name) : html`<span class="tok-var">${name}</span>`;
      return html`${lead}${highlightCppCode(prefix)}${nameHtml}${brackets}${defVal ? highlightCppCode(defVal) : ''}${trail}`;
    });

  return html`${head}(${joinHtml(params, ',')})${tail}`;
}
