// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Pure C/C++ syntax and function-signature highlighter (Dark+/Light+ CSS token classes)
import { escapeHtml } from '../state';

const CPP_KEYWORDS_RE =
  /^(?:void|int|bool|float|double|char|byte|long|short|unsigned|signed|const|static|struct|class|if|else|for|while|do|switch|case|default|break|continue|return|true|false|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|uint|ulong|float_t)$/;

export function highlightCppCode(src: string): string {
  const tokenRe =
    /(\/\*[\s\S]*?\*\/|\/\/[^\n]*)|(^[ \t]*#[a-zA-Z_]+)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(<[A-Za-z0-9_./-]+\.h>)|(\b0x[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?[fFuUlL]*\b)|(\b(?:void|int|bool|float|double|char|byte|long|short|unsigned|signed|const|static|struct|class|if|else|for|while|do|switch|case|default|break|continue|return|true|false|uint8_t|uint16_t|uint32_t|int8_t|int16_t|int32_t|size_t|uint|ulong|float_t)\b)|(\b(?:Serial|Wire|SoftwareSerial|RH_ASK|F|BMI160Data|GPSData|GPSCardinal|AS7343Data|GY302Mode|DS18B20Data|SPS30Data|TOF400CData|TOF400CMode|KY039Data|JoystickState|JoystickDirection|ButtonCallback|GridRenderCallback|GridCursorCallback|[A-Za-z][A-Za-z0-9_]*_t)\b)|(\b[A-Z][A-Z0-9_]{2,}\b)|(\b[a-zA-Z_][a-zA-Z0-9_]*(?=\s*\())/gm;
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
    else if (m[2]) cls = 'tok-prep';
    else if (m[3]) cls = 'tok-str';
    else if (m[4]) cls = 'tok-hdr';
    else if (m[5]) cls = 'tok-num';
    else if (m[6]) cls = 'tok-kw';
    else if (m[7]) cls = 'tok-type';
    else if (m[8]) cls = 'tok-const';
    else if (m[9]) cls = 'tok-fn';
    out += cls ? `<span class="${cls}">${txt}</span>` : txt;
    lastIdx = tokenRe.lastIndex;
  }
  if (lastIdx < src.length) {
    out += escapeHtml(src.slice(lastIdx));
  }
  return out;
}

// Highlights C/C++ function & macro prototypes including parameter variable names (.tok-var)
export function highlightCppSignature(sig: string): string {
  const openIdx = sig.indexOf('(');
  const closeIdx = sig.lastIndexOf(')');
  if (openIdx === -1 || closeIdx <= openIdx) {
    return highlightCppCode(sig);
  }
  const head = highlightCppCode(sig.slice(0, openIdx));
  const paramStr = sig.slice(openIdx + 1, closeIdx);
  const tail = highlightCppCode(sig.slice(closeIdx + 1));

  if (!paramStr.trim()) {
    return `${head}()${tail}`;
  }

  const paramsHtml = paramStr
    .split(',')
    .map((raw) => {
      const lead = raw.match(/^\s*/)?.[0] ?? '';
      const trail = raw.match(/\s*$/)?.[0] ?? '';
      const p = raw.trim();
      if (!p || p === 'void') return `${escapeHtml(lead)}${highlightCppCode(p)}${escapeHtml(trail)}`;

      // Highlight last identifier (the parameter variable name) as .tok-var unless it's a macro/keyword/number
      const vm = p.match(/^([\s\S]*?)([a-zA-Z_][a-zA-Z0-9_]*)(\[\])?(\s*=\s*[\s\S]+)?$/);
      if (!vm) return `${escapeHtml(lead)}${highlightCppCode(p)}${escapeHtml(trail)}`;

      const [, prefix, name, brackets = '', defVal = ''] = vm;
      const isMacroOrKw = /^[A-Z][A-Z0-9_]{2,}$/.test(name) || CPP_KEYWORDS_RE.test(name);
      const nameHtml = isMacroOrKw ? highlightCppCode(name) : `<span class="tok-var">${escapeHtml(name)}</span>`;
      return `${escapeHtml(lead)}${highlightCppCode(prefix)}${nameHtml}${escapeHtml(brackets)}${defVal ? highlightCppCode(defVal) : ''}${escapeHtml(trail)}`;
    })
    .join(',');

  return `${head}(${paramsHtml})${tail}`;
}
