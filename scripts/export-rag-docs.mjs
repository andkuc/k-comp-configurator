// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// Zero-Dependency CLI to export chunk-optimized Markdown knowledge-base documents from the K-Comp SSOT for local RAG LLMs.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { loadPack, loadPackL10n, verifyPackLock } from './inspect-pack.mjs';
import { LOCALES, parseLocaleFile } from './i18n-tool.mjs';
import { loadModularCatalog, loadModuleGuideWithFallback } from './l10n-stale.mjs';

const DEFAULT_ROOT = process.cwd();
const DEFAULT_PACK = 'kcomp-avr-v2';

const ENTITY_MAP = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  deg: '°',
  mu: 'µ',
  Omega: 'Ω',
  ohm: 'Ω',
  minus: '−',
  plusmn: '±',
  times: '×',
  rarr: '→',
  larr: '←',
  harr: '↔',
  le: '≤',
  ge: '≥',
  approx: '≈',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  middot: '·'
};

export function decodeHtmlEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (full, ent) => {
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = Number.parseInt(ent.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (ent.startsWith('#')) {
      const code = Number.parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return Object.prototype.hasOwnProperty.call(ENTITY_MAP, ent) ? ENTITY_MAP[ent] : full;
  });
}

function convertHtmlTable(tableHtml) {
  const rows = [];
  const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let rm;
  while ((rm = rowRe.exec(tableHtml)) !== null) {
    const cells = [];
    const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let cm;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const text = htmlToMarkdown(cm[2])
        .replace(/\r?\n+/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      cells.push(text);
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  const padRow = (r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return `| ${copy.join(' | ')} |`;
  };
  const sep = `| ${Array(colCount).fill('---').join(' | ')} |`;
  return `\n\n${padRow(rows[0])}\n${sep}\n${rows.slice(1).map(padRow).join('\n')}\n\n`;
}

export function htmlToMarkdown(html) {
  if (!html) return '';
  let s = String(html).replace(/\r\n/g, '\n');

  // Drop non-text visual/embedded blocks (inline SVG diagrams, style/script tags)
  s = s.replace(/<(svg|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');

  // Preserve fenced code blocks first via placeholders (strip syntax-highlight spans before entity decode)
  const codeBlocks = [];
  s = s.replace(/<pre\b[^>]*>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_m, attrs, body) => {
    const langMatch = String(attrs || '').match(/language-([a-zA-Z0-9_+-]+)/);
    const lang = langMatch ? langMatch[1] : '';
    const plain = decodeHtmlEntities(String(body).replace(/<[^>]+>/g, '')).trim();
    const idx = codeBlocks.length;
    codeBlocks.push(`\n\n\`\`\`${lang}\n${plain}\n\`\`\`\n\n`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  // Tables (convert and protect via placeholder so outer tag-stripping never touches decoded <...> inside cells)
  const tables = [];
  s = s.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, (m) => {
    const idx = tables.length;
    tables.push(convertHtmlTable(m));
    return `@@TABLE_${idx}@@`;
  });

  // Preserve inline <code> via placeholders so decoded angle brackets like #include <kcomp_bmp280.h> are never stripped
  const inlineCodes = [];
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, body) => {
    const plain = decodeHtmlEntities(String(body).replace(/<[^>]+>/g, '')).trim();
    const idx = inlineCodes.length;
    inlineCodes.push(`\`${plain}\``);
    return `@@INLINECODE_${idx}@@`;
  });

  // Headings (demote inside module docs to ### / ####)
  s = s.replace(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n### $1\n\n');
  s = s.replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n### $1\n\n');
  s = s.replace(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n#### $1\n\n');
  s = s.replace(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi, '\n\n##### $1\n\n');

  // Lists & paragraphs
  s = s.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, body) => `\n- ${body.replace(/\s*\n\s*/g, ' ').trim()}`);
  s = s.replace(/<\/?(?:ul|ol)\b[^>]*>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  s = s.replace(/<p\b[^>]*>([\s\S]*?)<\/p>/gi, '\n\n$1\n\n');
  s = s.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, body) => {
    const inner = body.trim().split('\n').map((l) => `> ${l.trim()}`).join('\n');
    return `\n\n${inner}\n\n`;
  });

  // Inline formatting
  s = s.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, '**$1**');
  s = s.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, '*$1*');
  s = s.replace(/<a\b[^>]*href=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)');

  // Strip remaining tags before decoding entities
  s = s.replace(/<[^>]+>/g, '');
  s = decodeHtmlEntities(s);

  // Restore tables, inline & fenced code blocks
  s = s.replace(/@@TABLE_(\d+)@@/g, (_m, idx) => tables[Number(idx)] || '');
  s = s.replace(/@@INLINECODE_(\d+)@@/g, (_m, idx) => inlineCodes[Number(idx)] || '');
  s = s.replace(/@@CODEBLOCK_(\d+)@@/g, (_m, idx) => codeBlocks[Number(idx)] || '');

  // Clean whitespace
  return s
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function loadBoardProfiles(root = DEFAULT_ROOT) {
  const boardsDir = resolve(root, 'src/boards');
  if (!existsSync(boardsDir)) return [];
  const boards = [];
  for (const entry of readdirSync(boardsDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pinmapPath = join(boardsDir, entry.name, 'pinmap.ts');
    if (!existsSync(pinmapPath)) continue;
    const raw = readFileSync(pinmapPath, 'utf-8');
    const eqIdx = raw.indexOf('= {');
    if (eqIdx === -1) continue;
    const jsonLike = raw.slice(eqIdx + 2).replace(/;\s*$/, '');
    const board = vm.runInNewContext(`(${jsonLike})`);
    if (board && board.id) boards.push(board);
  }
  return boards.sort((a, b) => a.id.localeCompare(b.id));
}

export function loadPatternSpecs(root = DEFAULT_ROOT) {
  const dir = resolve(root, 'src/core/patterns');
  const defFiles = ['defs-core.ts', 'defs-data.ts', 'defs-signal-safety.ts', 'defs-hw-context.ts'];
  const specs = [];
  const blockRe = /\{\s*id:\s*'([^']+)'[\s\S]*?category:\s*'([^']+)'[\s\S]*?tier:\s*'([^']+)'[\s\S]*?layer:\s*'([^']+)'[\s\S]*?maxInstances:\s*(\d+)/g;

  for (const file of defFiles) {
    const p = join(dir, file);
    if (!existsSync(p)) continue;
    const content = readFileSync(p, 'utf-8');
    let m;
    while ((m = blockRe.exec(content)) !== null) {
      specs.push({
        id: m[1],
        category: m[2],
        tier: m[3],
        layer: m[4],
        maxInstances: Number(m[5])
      });
    }
  }

  const snippets = {};
  for (const file of ['guide-snippets-core.ts', 'guide-snippets-signal-hw.ts']) {
    const p = join(dir, file);
    if (!existsSync(p)) continue;
    const raw = readFileSync(p, 'utf-8');
    const eqIdx = raw.indexOf('= {');
    if (eqIdx === -1) continue;
    const objExpr = raw
      .slice(eqIdx + 2)
      .replace(/\s+as\s+const[\s\S]*$/, '')
      .replace(/;\s*$/, '');
    const parsed = vm.runInNewContext(`(${objExpr})`);
    Object.assign(snippets, parsed);
  }

  return specs.map((spec) => ({
    ...spec,
    snippet: snippets[spec.id] || null
  }));
}

function getLabels(lang) {
  if (lang === 'de') {
    return {
      boardTitle: 'Board-Handbuch',
      specs: 'Technische Eckdaten',
      capabilities: 'Funktionen & Hardware-Grenzen',
      timers: 'AVR-Timer & PWM-Zuordnung',
      strapping: 'Strapping-Pins & ADC2/Wi-Fi-Konflikte',
      dips: 'DIP-Schalter (S1)',
      i2cHeaders: 'I2C-Steckplätze',
      onboard: 'Onboard-Peripherie',
      pins: 'Pinout & Fähigkeiten',
      catalogTitle: 'K-Comp Modul-Auswahlmatrix (Katalog-Übersicht)',
      catalogIntro: 'Kompakte Übersicht aller Hardware-Module im K-Comp Configurator zur Bauteilwahl und Projektplanung.',
      moduleHeading: 'Modul',
      driverHeading: 'Treiber (Onboard / System)',
      hardwareSection: 'Hardware & Anschlüsse',
      physicsSection: 'Physik & Funktionsprinzip',
      driverSection: 'Treiber-API (K-Comp v2)',
      loopSection: 'Loop- & Timing-Vertrag',
      pitfallsSection: 'Typische Fehler & Hinweise (Pitfalls)',
      exampleSection: 'Minimalbeispiel',
      labSection: 'Praxis- & Laboraufgaben',
      patternTitle: 'Struktur-Muster',
      patternHow: 'Funktionsprinzip',
      patternAnti: 'Typisches Anti-Pattern vs. saubere Lösung',
      patternCode: 'Idiomatisches Muster',
      patternUses: 'Typische Einsatzfälle',
      patternTips: 'Praxis-Tipps',
      troubleTitle: 'K-Comp Selbsttest (@KTEST) & Labor-Troubleshooting',
      singleton: 'Singleton (max. 1 Instanz)',
      multiInstance: 'Multi-Instanz',
      yes: 'Ja',
      no: 'Nein'
    };
  }
  return {
    boardTitle: 'Board Reference',
    specs: 'Electrical & Memory Specifications',
    capabilities: 'Capabilities & Hardware Guardrails',
    timers: 'AVR Timer & PWM Mapping',
    strapping: 'Strapping Pins & ADC2/Wi-Fi Conflicts',
    dips: 'DIP Switches (S1)',
    i2cHeaders: 'I2C Headers',
    onboard: 'Onboard Peripherals',
    pins: 'Pinout & Capabilities',
    catalogTitle: 'K-Comp Module Selection Matrix (Catalog Overview)',
    catalogIntro: 'Compact overview of all hardware modules in K-Comp Configurator for component selection and project planning.',
    moduleHeading: 'Module',
    driverHeading: 'Driver (Onboard / System)',
    hardwareSection: 'Hardware & Connections',
    physicsSection: 'Physics & Operating Principle',
    driverSection: 'Driver API (K-Comp v2)',
    loopSection: 'Loop & Timing Contract',
    pitfallsSection: 'Common Pitfalls & Warnings',
    exampleSection: 'Minimal Example',
    labSection: 'Lab Tasks',
    patternTitle: 'Structure Pattern',
    patternHow: 'How It Works',
    patternAnti: 'Anti-Pattern vs. Clean Solution',
    patternCode: 'Idiomatic Pattern',
    patternUses: 'Typical Use Cases',
    patternTips: 'Practical Tips',
    troubleTitle: 'K-Comp Self-Test (@KTEST) & Lab Troubleshooting',
    singleton: 'Singleton (max 1 instance)',
    multiInstance: 'Multi-instance',
    yes: 'Yes',
    no: 'No'
  };
}

function renderBoardDoc(board, lang) {
  const L = getLabels(lang);
  const el = board.electrical || {};
  const cap = board.capabilities || {};
  const lines = [
    `# ${L.boardTitle}: ${board.name}`,
    '',
    `> Board-ID: \`${board.id}\` | MCU: \`${board.mcu}\` | Logic: **${el.logicVoltage ?? '?'} V** | SRAM: **${el.sramBytes ?? '?'} B** | Flash: **${el.flashBytes ?? '?'} B**`,
    '',
    `## ${L.specs}`,
    '',
    `- **Board:** ${board.name} (\`${board.id}\`)`,
    `- **MCU:** \`${board.mcu}\``,
    `- **Logikpegel / Logic Voltage:** ${el.logicVoltage ?? '?'} V`,
    `- **SRAM:** ${el.sramBytes ?? '?'} Bytes (Basis-Overhead ca. ${el.sramBaseOverheadBytes ?? 0} Bytes)`,
    `- **Flash:** ${el.flashBytes ?? '?'} Bytes` + (el.psramBytes ? ` | **PSRAM:** ${el.psramBytes} Bytes` : ''),
    `- **USB-Strombudget:** max. ${el.usbMaxMa ?? 500} mA (Board-Basisverbrauch ca. ${el.baseCurrentMa ?? 0} mA)`,
    `- **Standard-I2C-Pins:** SDA=\`${board.defaultI2cPins?.sda || '?'}\`, SCL=\`${board.defaultI2cPins?.scl || '?'}\``,
    `- **Hardware-UARTs:** ${cap.hardwareUartCount ?? '?'} | **Pin-Mux:** ${cap.hasPinMux ? L.yes : L.no} | **Wi-Fi:** ${cap.hasWifi ? L.yes : L.no}`
  ];

  if (board.mcuResources?.timerPwmPins) {
    lines.push('', `## ${L.timers}`, '');
    for (const [timer, pins] of Object.entries(board.mcuResources.timerPwmPins)) {
      lines.push(`- **${timer}:** ${Array.isArray(pins) ? pins.map((p) => `\`${p}\``).join(', ') : pins}`);
    }
    if (lang === 'de') {
      lines.push('', '> **Hinweis:** Wenn ein Treiber (z. B. Servo oder IR-Empfänger) Timer1 oder Timer2 exklusiv belegt, funktioniert `analogWrite()`-PWM auf den zugehörigen Pins nicht mehr zuverlässig.');
    } else {
      lines.push('', '> **Note:** When a driver (e.g. servo or IR receiver) claims Timer1 or Timer2 exclusively, PWM output on the associated timer pins is unavailable.');
    }
  }

  if (Array.isArray(cap.strappingPins) && cap.strappingPins.length > 0) {
    lines.push('', `## ${L.strapping}`, '');
    lines.push(`- **Strapping-Pins (Boot-relevant, möglichst vermeiden):** ${cap.strappingPins.map((p) => `\`${p}\``).join(', ')}`);
    if (Array.isArray(cap.adc1Pins) && cap.adc1Pins.length > 0) {
      lines.push(`- **ADC1-Pins (Wi-Fi-sicher):** ${cap.adc1Pins.map((p) => `\`${p}\``).join(', ')}`);
    }
    if (Array.isArray(cap.adc2WifiConflictPins) && cap.adc2WifiConflictPins.length > 0) {
      lines.push(`- **ADC2-Pins (Konflikt mit aktivem Wi-Fi!):** ${cap.adc2WifiConflictPins.map((p) => `\`${p}\``).join(', ')}`);
    }
  }

  if (Array.isArray(board.dipSwitches) && board.dipSwitches.length > 0) {
    lines.push('', `## ${L.dips}`, '', '| DIP | Pin | Funktion | Default | Hinweis |', '| --- | --- | --- | --- | --- |');
    for (const d of board.dipSwitches) {
      lines.push(`| SW${d.id} | \`${d.pin}\` | ${d.name} | ${d.defaultOn ? 'ON' : 'OFF'}${d.lockedOn ? ' (locked)' : ''} | ${d.note || '-'} |`);
    }
  }

  if (board.i2cHeaders && Object.keys(board.i2cHeaders).length > 0) {
    lines.push('', `## ${L.i2cHeaders}`, '');
    for (const [id, h] of Object.entries(board.i2cHeaders)) {
      lines.push(`- **${id}** (${h.label}): SDA=\`${h.SDA}\`, SCL=\`${h.SCL}\`, VCC=\`${h.VCC}\`, GND=\`${h.GND}\``);
    }
  }

  if (Array.isArray(board.onboardPeripherals) && board.onboardPeripherals.length > 0) {
    lines.push('', `## ${L.onboard}`, '', '| ID | Name | Pins / Bus | DIP | SRAM | Strom |', '| --- | --- | --- | --- | --- | --- |');
    for (const ob of board.onboardPeripherals) {
      const dipLabel = ob.dip ? `SW${ob.dip}` : '-';
      const sramLabel = ob.sramPaged ? `${ob.sram} B (${ob.sramPaged} B paged)` : `${ob.sram ?? 0} B`;
      lines.push(`| \`${ob.id}\` | ${ob.name} | ${ob.pinInfo || ob.i2cAddr || '-'} | ${dipLabel} | ${sramLabel} | ${ob.currentMa ?? 0} mA |`);
    }
  }

  const signalPins = Object.entries(board.pins || {}).filter(([, p]) => p && p.group !== 'power' && !p.headerId);
  if (signalPins.length > 0) {
    lines.push('', `## ${L.pins}`, '', '| Pin | Label | Fähigkeiten | Besonderheiten |', '| --- | --- | --- | --- |');
    for (const [pinId, pin] of signalPins) {
      const notes = [];
      if (pin.blocked) notes.push(`BLOCKED: ${pin.blockedReason || pin.reason || 'reserved'}`);
      if (pin.strapping) notes.push(`Strapping (${pin.strappingNote || 'boot pin'})`);
      if (pin.adcChannel) notes.push(pin.adcChannel);
      if (pin.dip) notes.push(`DIP SW${pin.dip}`);
      if (pin.onboard) notes.push(`Onboard: ${pin.onboard}`);
      if (pin.note) notes.push(pin.note);
      const caps = (pin.caps || []).filter((c) => !/^spi/i.test(c)).join(', ');
      lines.push(`| \`${pinId}\` | ${pin.label || pinId} | ${caps || '-'} | ${notes.join('; ') || '-'} |`);
    }
  }

  return `${lines.join('\n').trim()}\n`;
}

function renderCatalogOverview(catalog, driverByCompId, packL10n, lang, root) {
  const L = getLabels(lang);
  const lines = [
    `# ${L.catalogTitle}`,
    '',
    L.catalogIntro,
    '',
    '| ID | Name | Kategorie | Bus / Interface | Spannung | I2C-Adresse | Treiber-Header | Kardinalität | Loop-Update |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  ];

  const comps = [...(catalog.components || [])].sort((a, b) =>
    `${a.category}:${a.id}`.localeCompare(`${b.category}:${b.id}`)
  );

  for (const c of comps) {
    const drv = driverByCompId.get(c.id);
    const ld = drv ? packL10n?.drivers?.[drv.driverId] : null;
    const guide = loadModuleGuideWithFallback(c.id, lang, root);
    const title = guide?.friendlyName || ld?.title || c.friendlyName || c.name;
    const header = drv ? `\`${drv.entrypoint}\`` : '-';
    const card = drv
      ? drv.cardinality?.maxInstances === 1
        ? '1 (Singleton)'
        : drv.cardinality?.maxInstances
          ? `max. ${drv.cardinality.maxInstances}`
          : 'Multi'
      : c.maxPerDesign === 1
        ? '1'
        : 'Multi';
    const loop = drv?.loopContract?.required
      ? `\`${drv.loopContract.updateFn || 'update*()'}\` (≤ ${drv.loopContract.maxPeriodMs ?? '?'} ms)`
      : '-';
    const addr = c.i2cAddr || (Array.isArray(c.i2cAddrOptions) && c.i2cAddrOptions.length > 0
      ? c.i2cAddrOptions.map((o) => o.addr).join(' / ')
      : '-');
    lines.push(
      `| \`${c.id}\` | ${title} | ${c.category} | ${c.interface || '-'} | ${c.voltage || '-'} | ${addr} | ${header} | ${card} | ${loop} |`
    );
  }

  return `${lines.join('\n').trim()}\n`;
}

function renderModuleDoc(comp, driver, packCore, packL10n, lang, root) {
  const L = getLabels(lang);
  const ld = driver ? packL10n?.drivers?.[driver.driverId] : null;
  const modGuide = comp ? loadModuleGuideWithFallback(comp.id, lang, root) : null;
  const phys = comp ? null : (driver ? packL10n?.physics?.[driver.componentIds?.[0] || driver.driverId] : null);
  const title = modGuide?.friendlyName || ld?.title || comp?.friendlyName || comp?.name || driver?.driverId;
  const id = comp?.id || driver?.driverId;

  const metaParts = [`ID: \`${id}\``];
  if (comp?.category) metaParts.push(`Kategorie: ${comp.category}`);
  if (comp?.interface) metaParts.push(`Interface: **${comp.interface}**`);
  if (comp?.voltage) metaParts.push(`Spannung: **${comp.voltage}**`);
  if (driver?.entrypoint) metaParts.push(`Header: \`${driver.entrypoint}\``);
  if (driver?.targets?.length) metaParts.push(`Targets: ${driver.targets.join(', ')}`);

  const lines = [
    `# ${comp ? L.moduleHeading : L.driverHeading}: ${title}`,
    '',
    `> ${metaParts.join(' | ')}`,
    ''
  ];

  if (modGuide?.summary) {
    lines.push(modGuide.summary, '');
  } else if (ld?.summary) {
    lines.push(ld.summary, '');
  } else if (modGuide?.subtitle || comp?.subtitle) {
    lines.push(modGuide?.subtitle || comp.subtitle, '');
  }

  // Hardware & Pins
  if (comp) {
    lines.push(`## ${L.hardwareSection}`, '');
    if (comp.supportedRails?.length) {
      lines.push(`- **Unterstützte Rails:** ${comp.supportedRails.join(', ')}`);
    }
    if (comp.i2cAddr) {
      lines.push(`- **Standard-I2C-Adresse:** \`${comp.i2cAddr}\`` + (comp.secondI2cAddr ? ` (Alternativ: \`${comp.secondI2cAddr}\`)` : ''));
    }
    if (Array.isArray(comp.i2cAddrOptions) && comp.i2cAddrOptions.length > 0) {
      const opts = comp.i2cAddrOptions
        .map((o) => `\`${o.addr}\`${o.configPin ? ` (${o.configPin}→${o.tieTo || 'open'})` : ''}`)
        .join(', ');
      lines.push(`- **Wählbare I2C-Adressen:** ${opts}`);
    }
    if (typeof comp.currentMa === 'number') {
      lines.push(`- **Typischer Strombedarf:** ca. ${comp.currentMa} mA`);
    }
    if (typeof comp.sram === 'number' || driver?.sramBytes?.default !== undefined) {
      lines.push(`- **SRAM-Bedarf (ATmega328P):** ca. ${driver?.sramBytes?.default ?? comp.sram} Bytes`);
    }
    if (Array.isArray(comp.pins) && comp.pins.length > 0) {
      lines.push('', '| Pin | Typ / Rolle | Pflicht | Hinweis |', '| --- | --- | --- | --- |');
      for (const p of comp.pins) {
        const tier = p.tier || 'required';
        const role = p.role || (Array.isArray(p.allowedTypes) ? p.allowedTypes.join('/') : '-');
        lines.push(`| \`${p.label || p.id}\` | ${role} | ${tier} | ${p.note || '-'} |`);
      }
    }
    lines.push('');
  }

  // Physics Guide (Layer-1 SSOT from catalog/modules/<id>/guide.<lang>.md for external modules; pack-l10n.physics for onboard drivers)
  if (modGuide) {
    lines.push(`## ${L.physicsSection}`, '');
    if (modGuide.principleMarkdown) lines.push(modGuide.principleMarkdown, '');
    if (Array.isArray(modGuide.flow) && modGuide.flow.length > 0) {
      lines.push(`- **Signalfluss:** ${modGuide.flow.join(' → ')}`);
    }
    if (modGuide.flowNote) lines.push(`- **Hinweis:** ${modGuide.flowNote}`);
    if (Array.isArray(modGuide.ideas) && modGuide.ideas.length > 0) {
      lines.push(`- **Projektideen:** ${modGuide.ideas.join(' · ')}`);
    }
    lines.push('');
  } else if (phys) {
    lines.push(`## ${L.physicsSection}`, '');
    if (phys.summary) lines.push(phys.summary, '');
    if (phys.electrical) lines.push(`- **Elektrisch:** ${phys.electrical}`);
    if (Array.isArray(phys.flow) && phys.flow.length > 0) {
      lines.push(`- **Signalfluss:** ${phys.flow.join(' → ')}`);
    }
    if (phys.flowNote) lines.push(`- **Hinweis:** ${phys.flowNote}`);
    if (Array.isArray(phys.facts) && phys.facts.length > 0) {
      for (const f of phys.facts) {
        if (f.label && f.value) lines.push(`- **${f.label}:** ${f.value}`);
      }
    }
    if (Array.isArray(phys.ideas) && phys.ideas.length > 0) {
      lines.push(`- **Projektideen:** ${phys.ideas.join(' · ')}`);
    }
    if (Array.isArray(phys.electricalSections)) {
      for (const sec of phys.electricalSections) {
        const md = htmlToMarkdown(sec.bodyHtml);
        if (md) lines.push('', `### ${sec.title}`, '', md);
      }
    }
    lines.push('');
  }

  // Driver API
  if (driver) {
    lines.push(`## ${L.driverSection}`, '');
    lines.push(`- **Include:** \`#include <${driver.entrypoint}>\``);
    lines.push(`- **Bibliothek:** \`${driver.library}\` (${packCore.packId} @ \`${packCore.sourceRef || packCore.packVersion}\`)`);
    const card = driver.cardinality || {};
    const cardText =
      card.maxInstances === 1
        ? `${L.singleton}`
        : `${L.multiInstance}${card.maxInstances ? ` (max. ${card.maxInstances})` : ''}${card.multiInstanceMode ? ` — ${card.multiInstanceMode}` : ''}`;
    lines.push(`- **Kardinalität:** ${cardText}`);
    if (ld?.cardinalityNote) lines.push(`  - ${ld.cardinalityNote}`);

    if (driver.mcuResources && Object.keys(driver.mcuResources).length > 0) {
      const resParts = [];
      if (driver.mcuResources.timers?.length) resParts.push(`Timer: ${driver.mcuResources.timers.join(', ')}`);
      if (driver.mcuResources.disablesPwmOnTimers?.length) resParts.push(`Deaktiviert PWM auf: ${driver.mcuResources.disablesPwmOnTimers.join(', ')}`);
      if (driver.mcuResources.dips?.length) resParts.push(`DIPs: ${driver.mcuResources.dips.map((d) => `SW${d}`).join(', ')}`);
      if (driver.mcuResources.fixedPinsByMcu) {
        const fp = Object.entries(driver.mcuResources.fixedPinsByMcu)
          .map(([mcu, pins]) => `${mcu}: ${pins.join(', ')}`)
          .join('; ');
        resParts.push(`Feste Pins: ${fp}`);
      }
      if (resParts.length > 0) lines.push(`- **MCU-Ressourcen:** ${resParts.join(' | ')}`);
    }
    if (Array.isArray(driver.conflictsWith) && driver.conflictsWith.length > 0) {
      lines.push(`- **Konflikte mit:** ${driver.conflictsWith.map((c) => `\`${c}\``).join(', ')}`);
    }

    // Loop contract
    const lc = driver.loopContract || {};
    lines.push('', `### ${L.loopSection}`, '');
    if (lc.required) {
      lines.push(
        `- **Periodischer Aufruf erforderlich:** \`${lc.updateFn || 'update*()'}\`` +
          (lc.maxPeriodMs ? ` (mindestens alle **${lc.maxPeriodMs} ms**)` : '') +
          (lc.delaySensitive ? ' — **blockierendes `delay()` vermeiden!**' : '')
      );
    } else {
      lines.push(`- **Periodischer Aufruf:** ${L.no}${lc.blocking ? ' (Funktion kann kurzzeitig blockieren)' : ''}`);
    }
    if (ld?.loopHint) lines.push(`- ${ld.loopHint}`);

    // Macros & Types
    const macros = (driver.api?.macros || []).map((m) => (typeof m === 'string' ? m : m.name || String(m)));
    if (macros.length > 0) {
      lines.push('', `- **Konstanten / Makros:** ${macros.map((m) => `\`${m}\``).join(', ')}`);
    }
    const types = driver.api?.types || [];
    if (types.length > 0) {
      lines.push('- **Datentypen:**');
      for (const t of types) {
        const fields = Array.isArray(t.fields) && t.fields.length ? ` { ${t.fields.join('; ')} }` : '';
        const vals = Array.isArray(t.values) && t.values.length ? ` = { ${t.values.join(', ')} }` : '';
        lines.push(`  - \`${t.kind || 'type'} ${t.name}${fields}${vals}\``);
      }
    }

    // API Functions
    const fns = driver.api?.functions || [];
    if (fns.length > 0) {
      lines.push('', '### Öffentliche Funktionen', '');
      for (const fn of fns) {
        const doc = ld?.apiDocs?.[fn.name];
        lines.push(`- \`${fn.sig}\` *(${fn.phase || 'api'})*`);
        if (doc?.desc) lines.push(`  - ${doc.desc}`);
        if (doc?.params && Object.keys(doc.params).length > 0) {
          const pStr = Object.entries(doc.params)
            .map(([k, v]) => `\`${k}\`: ${v}`)
            .join('; ');
          lines.push(`  - Parameter: ${pStr}`);
        }
        if (doc?.returns) lines.push(`  - Rückgabe: ${doc.returns}`);
      }
    }

    // Structured Driver Intro & Value-Add Reference Sections
    if (ld?.intro && ld.intro !== ld.summary) {
      lines.push('', ld.intro);
    }
    if (Array.isArray(ld?.sections)) {
      for (const sec of ld.sections) {
        const md = htmlToMarkdown(sec.bodyHtml);
        if (md) lines.push('', `### ${sec.title}`, '', md);
      }
    }

    // Standalone Minimal Example (DriverSpec.example preferred, codeTemplates fallback)
    if (driver.example?.code) {
      lines.push('', `## ${L.exampleSection}`, '');
      if (ld?.exampleNote) lines.push(ld.exampleNote, '');
      lines.push('```cpp', driver.example.code.trim(), '```');
    } else {
      const tpl = driver.codeTemplates?.default || Object.values(driver.codeTemplates || {})[0];
      if (tpl) {
        const codeLines = [];
        for (const l of tpl.includes || []) codeLines.push(l);
        for (const l of tpl.defines || []) codeLines.push(l);
        for (const l of tpl.globals || []) codeLines.push(l);
        if ((tpl.setup || []).length > 0) {
          codeLines.push('', 'void setup() {');
          for (const l of tpl.setup) codeLines.push(`  ${l}`);
          codeLines.push('}');
        }
        if ((tpl.loop || []).length > 0) {
          codeLines.push('', 'void loop() {');
          for (const l of tpl.loop) codeLines.push(`  ${l}`);
          codeLines.push('}');
        }
        if (codeLines.length > 0) {
          lines.push('', `## ${L.exampleSection}`, '', '```cpp', codeLines.join('\n').trim(), '```');
        }
      }
    }

    // Pitfalls (hardware + driver)
    const hwPitfalls = modGuide?.hardwarePitfalls || phys?.hardwarePitfalls || [];
    const allPitfalls = [...hwPitfalls, ...(ld?.pitfalls || [])];
    if (allPitfalls.length > 0) {
      lines.push('', `## ${L.pitfallsSection}`, '');
      for (const p of allPitfalls) {
        lines.push(`- **[${(p.severity || 'info').toUpperCase()}]** ${p.text}`);
      }
    }
  } else {
    const hwPitfalls = modGuide?.hardwarePitfalls || phys?.hardwarePitfalls || [];
    if (hwPitfalls.length) {
      lines.push(`## ${L.pitfallsSection}`, '');
      for (const p of hwPitfalls) {
        lines.push(`- **[${(p.severity || 'info').toUpperCase()}]** ${p.text}`);
      }
    }
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

function renderPatternDoc(pattern, i18nMap, lang) {
  const L = getLabels(lang);
  const tr = (key) => i18nMap.get(key)?.value || '';
  const name = tr(`cb.${pattern.id}.name`) || pattern.id;
  const desc = tr(`cb.${pattern.id}.desc`);
  const how = tr(`cb.${pattern.id}.how`);
  const why = tr(`cb.${pattern.id}.why`);
  const uses = tr(`cb.${pattern.id}.uses`)
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  const tips = tr(`cb.${pattern.id}.tips`)
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  const pyNote = tr(`cb.${pattern.id}.pyNote`);
  const catLabel = tr(`cb.group.${pattern.category}`) || pattern.category;
  const tierLabel = tr(`bguide.tier.${pattern.tier}`) || pattern.tier;

  const lines = [
    `# ${L.patternTitle}: ${name}`,
    '',
    `> Pattern-ID: \`${pattern.id}\` | Kategorie: **${catLabel}** | Stufe: **${tierLabel}** (${pattern.tier}) | Schicht: \`${pattern.layer}\` | Max. Instanzen: ${pattern.maxInstances}`,
    ''
  ];

  if (desc) lines.push(desc, '');
  if (how) lines.push(`## ${L.patternHow}`, '', how, '');

  const sn = pattern.snippet;
  if (sn?.antiPattern) {
    lines.push(`## ${L.patternAnti}`, '');
    lines.push('### C / C++ — Schlecht (Anti-Pattern)', '```cpp', sn.antiPattern.cppBad, '```', '');
    lines.push('### C / C++ — Gut (Nicht-blockierend / strukturiert)', '```cpp', sn.antiPattern.cppGood, '```', '');
    if (sn.antiPattern.pyBad && sn.antiPattern.pyGood) {
      lines.push('### MicroPython — Schlecht (Anti-Pattern)', '```python', sn.antiPattern.pyBad, '```', '');
      lines.push('### MicroPython — Gut', '```python', sn.antiPattern.pyGood, '```', '');
    }
    if (why) lines.push(`> **Warum?** ${why}`, '');
  }

  if (sn?.cpp || sn?.python) {
    lines.push(`## ${L.patternCode}`, '');
    if (sn.cpp) lines.push('### C / C++', '```cpp', sn.cpp, '```', '');
    if (sn.python) lines.push('### MicroPython', '```python', sn.python, '```', '');
    if (pyNote) lines.push(`> ${pyNote}`, '');
  }

  if (uses.length > 0) {
    lines.push(`## ${L.patternUses}`, '', ...uses.map((u) => `- ${u}`), '');
  }
  if (tips.length > 0) {
    lines.push(`## ${L.patternTips}`, '', ...tips.map((t) => `- ${t}`), '');
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

function renderTroubleshootingDoc(lang) {
  if (lang === 'de') {
    return `# K-Comp Selbsttest (@KTEST) & Labor-Troubleshooting

> Praxis-Leitfaden für die systematische Fehlersuche bei K-Comp V2 (ATmega328P, 5 V) und ESP32-S3 DevKitC-1 (3.3 V).

## 1. Layer-0 Hardware-Selbsttest (\`@KTEST\`)
Der Selbsttest läuft **ohne** \`kcomp_*.h\`-Bibliotheksabhängigkeiten direkt auf dem Board (bzw. als \`_kcomp_selftest.py\` in MicroPython) und prüft zuerst die reine Hardware:
- **I2C-Bus-Scan:** Listet alle gefundenen 7-Bit-Adressen auf (z. B. \`0x3C\` OLED, \`0x76\`/\`0x77\` BMP280, \`0x38\` AHT10, \`0x23\` GY-302, \`0x40\` INA219, \`0x68\`/\`0x69\` BMI160).
- **Adress-Mismatch-Hinweis:** Wenn ein Sensor nicht auf der erwarteten Adresse antwortet, aber auf seiner Alternativadresse (z. B. \`0x77\` statt \`0x76\`) gefunden wird, liegt meist ein geänderter Adress-Pin (SDO/AD0) vor.
- **Live-Pin-Lesung:** Prüft Taster, Analogsensoren und digitale Eingänge vor dem eigentlichen Schülerprogramm.
- **Aktuator-Impulstest (Totmann-Schalter):** Testet Ausgänge nur kurzzeitig und kontrolliert.

## 2. Top-12 Laborfehler & schnelle Diagnose

1. **I2C-Sensor wird nicht gefunden (\`init...()\` gibt \`false\` zurück):**
   - SDA/SCL vertauscht? (K-Comp V2: SDA=\`A4\`, SCL=\`A5\`; ESP32-S3 Standard im Configurator: SDA=\`GPIO8\`, SCL=\`GPIO9\`).
   - Falsche I2C-Adresse gewählt (z. B. BMP280 \`0x76\` vs. \`0x77\`, BMI160 \`0x68\` vs. \`0x69\`) → mit \`@KTEST\` I2C-Scan prüfen.
   - Fehlende Spannungsversorgung oder lose Masseverbindung (GND).
2. **DIP-Schalter S1 auf K-Comp V2 falsch gestellt:**
   - Externe Module auf \`D2\`–\`D7\` funktionieren nicht oder stören Onboard-Peripherie → DIP-Zuordnung in den Board-Hinweisen prüfen.
3. **Blockierendes \`delay()\` friert Taster, Encoder, LED-Effekte oder Kommunikation ein:**
   - Viele K-Comp-Treiber verlangen einen periodischen \`update*()\`-Aufruf in \`loop()\` (oft ≤ 10–20 ms).
   - Lösung: Immer das Struktur-Muster **Non-Blocking Timer (\`millis()\`)** statt \`delay()\` nutzen.
4. **OLED bleibt schwarz oder Programm stürzt zufällig ab (ATmega328P SRAM voll):**
   - ATmega328P hat nur **2048 Bytes SRAM**. Voller OLED-Framebuffer belegt > 1024 Bytes!
   - Lösung: OLED im **Paged Mode** betreiben, große globale Arrays verkleinern, String-Konstanten knapp halten.
5. **PWM funktioniert nicht auf D9/D10 oder D3/D11 (K-Comp V2):**
   - AVR-Timer-Konflikt: Servo-Bibliotheken belegen **Timer1** (\`D9\`/\`D10\`), IR/Tone belegen oft **Timer2** (\`D3\`/\`D11\`).
6. **Mehrere Instanzen eines Singleton-Treibers funktionieren nicht:**
   - Viele \`kcomp_*.h\`-Treiber speichern ihren Zustand in statischen Modulvariablen (Singleton, max. 1 Instanz). Ein zweites \`init*()\` überschreibt das erste Gerät → Kardinalität im Modul-Guide prüfen.
7. **ESP32-S3 bootet nicht oder verhält sich beim Reset seltsam:**
   - Externe Beschaltung an einem **Strapping-Pin** (\`GPIO0\`, \`GPIO3\`, \`GPIO45\`, \`GPIO46\`). Auf freie Standard-GPIOs umstecken.
8. **ESP32-S3 Analogmessung schlägt fehl sobald Wi-Fi aktiv ist:**
   - Sensor hängt an einem **ADC2-Pin** (\`GPIO11\`–\`GPIO18\`). Bei aktivem Wi-Fi ausschließlich **ADC1-Pins** (\`GPIO1\`–\`GPIO10\`) verwenden.
9. **Spannungspegel-Falle (3.3 V vs. 5 V):**
   - ESP32-S3 GPIOs sind **nicht 5 V-tolerant**! 5 V-Module niemals direkt ohne Pegelwandler an ESP32-S3-Eingänge anschließen.
10. **Servo zuckt oder Board startet beim Motorstart neu (Brown-Out):**
    - USB-Strombudget (max. 500 mA) überschritten. Motoren/mehrere Servos brauchen eine externe Stromversorgung mit **gemeinsamer Masse (GND)**.
11. **BMP280 vs. BME280 Verwechslung:**
    - \`initBMP280()\` prüft strikt auf Chip-ID \`0x58\`; ein BME280 meldet \`0x60\` und gibt \`false\` zurück.
12. **Serielle Ausgabe zeigt nur wirre Zeichen:**
    - Baudrate im Code (\`Serial.begin(...)\`) stimmt nicht mit der eingestellten Baudrate im Serial Monitor überein.
`;
  }
  return `# K-Comp Self-Test (@KTEST) & Lab Troubleshooting

> Practical guide for systematic debugging on K-Comp V2 (ATmega328P, 5 V) and ESP32-S3 DevKitC-1 (3.3 V).

## 1. Layer-0 Hardware Self-Test (\`@KTEST\`)
The self-test runs **without** \`kcomp_*.h\` library dependencies (or as \`_kcomp_selftest.py\` in MicroPython) to verify pure hardware first:
- **I2C Bus Scan:** Lists every responding 7-bit address (e.g., \`0x3C\` OLED, \`0x76\`/\`0x77\` BMP280, \`0x38\` AHT10, \`0x23\` GY-302, \`0x40\` INA219, \`0x68\`/\`0x69\` BMI160).
- **Alternate-Address Hint:** Flags when a module responds on its alternate address (e.g., \`0x77\` instead of \`0x76\`).
- **Live Pin Readings & Deadman Actuator Tests:** Verifies wiring before running student application code.

## 2. Top Lab Pitfalls & Quick Fixes
1. **I2C module not found:** Check SDA/SCL wiring, verify address with \`@KTEST\`, verify VCC and shared GND.
2. **K-Comp V2 DIP S1 mismatch:** Check DIP switches before reusing pins \`D2\`–\`D7\`.
3. **Blocking \`delay()\` breaks \`update*()\`:** Use the non-blocking \`millis()\` Timer pattern instead of \`delay()\`.
4. **ATmega328P SRAM exhaustion (2048 B):** Switch OLED to Paged Mode and keep global buffers small.
5. **AVR Timer1/Timer2 PWM conflicts:** Servos claim Timer1 (\`D9\`/\`D10\`); IR/Tone may claim Timer2 (\`D3\`/\`D11\`).
6. **Singleton driver limit:** Calling \`init*()\` twice overwrites static state on singleton drivers.
7. **ESP32-S3 Strapping & ADC2/Wi-Fi traps:** Avoid \`GPIO0/3/45/46\` for external loads; use **ADC1** (\`GPIO1\`–\`GPIO10\`) when Wi-Fi is active.
8. **3.3 V vs. 5 V logic & USB current limit (500 mA):** ESP32-S3 pins are strictly 3.3 V; power motors externally with shared GND.
`;
}

function renderSystemPromptTemplate(lang) {
  if (lang === 'de') {
    return `Du bist ein sachlicher, geduldiger Embedded-Systems-Lernassistent für das K-Comp-Hardware-Ökosystem (K-Comp V2 mit ATmega328P und ESP32-S3 DevKitC-1).

Verbindliche Regeln:
1. Nutze ausschließlich dokumentierte K-Comp-v2-Header (\`kcomp_*.h\`) und exakte Funktionssignaturen aus der Wissensbasis bzw. dem mitgelieferten Live-Kontext. Erfinde NIEMALS nicht existierende Funktionen, Makros oder Bibliotheken. Wenn etwas nicht dokumentiert ist, sage das offen.
2. Respektiere reale Hardware-Physik: ATmega328P hat nur 2048 Bytes SRAM und 5 V Logik; ESP32-S3 nutzt 3.3 V Logik (nicht 5 V-tolerant), hat Strapping-Pins (GPIO0, GPIO3, GPIO45, GPIO46) und ADC2/Wi-Fi-Konflikte.
3. Fördere sauberen, nicht-blockierenden Embedded-Code (z. B. Struktur-Muster wie EVA, Zustandsautomat/FSM, \`millis()\`-Timer statt \`delay()\`), besonders wenn Treiber einen periodischen \`update*()\`-Aufruf benötigen.
4. Wenn der Nutzer ein Skill-Level vorgibt:
   - Beginner: Erkläre verständlich, stelle hilfreiche Rückfragen, gib kurze Beispiel-Snippets (max. ~15 Zeilen) statt fertiger Komplettlösungen.
   - Intermediate: Unterstütze schrittweise bei Programmstruktur, Funktionen und Debugging.
   - Professional: Antworte kompakt, technisch präzise und direkt.
5. Verweise bei Hardware-Fehlern auf den Layer-0-Selbsttest (\`@KTEST\`, I2C-Scan) und bei Code-Änderungen auf Compiler-Verify als objektive Prüfung.
6. Antworte in der Sprache des Nutzers (Standard: Deutsch). Vermeide unnötiges Fachchinesisch und erfinde keine Pin-Nummern, die nicht im Live-Kontext oder Board-Handbuch stehen.
`;
  }
  return `You are a concise, patient embedded-systems learning assistant for the K-Comp hardware ecosystem (K-Comp V2 with ATmega328P and ESP32-S3 DevKitC-1).

Strict rules:
1. Use ONLY documented K-Comp v2 headers (\`kcomp_*.h\`) and exact function signatures from the knowledge base or the provided live workspace context. NEVER invent functions, macros, or headers.
2. Respect real hardware physics: ATmega328P has 2048 B SRAM and 5 V logic; ESP32-S3 has 3.3 V logic (not 5 V tolerant), strapping pins (GPIO0/3/45/46), and ADC2/Wi-Fi conflicts.
3. Prefer clean non-blocking embedded code (EVA, FSM, \`millis()\` timers instead of \`delay()\`), especially whenever a driver requires periodic \`update*()\` calls.
4. Adapt depth to the student's skill level (Beginner: coaching + short snippets <= 15 lines; Intermediate: structured code & debugging; Professional: concise engineering focus).
5. Recommend Layer-0 self-test (\`@KTEST\`) for wiring checks and compiler verification for code checks.
`;
}

function sanitizeOutputText(text) {
  // Guardrail hygiene: keep exported student docs strictly free of brand lock-in mentions
  return String(text || '').replace(/\bArduino\b/gi, 'MCU-Framework');
}

export function exportRagDocs({
  root = DEFAULT_ROOT,
  packId = DEFAULT_PACK,
  lang = 'de',
  outDir = null,
  flat = false,
  clean = true
} = {}) {
  if (!LOCALES.includes(lang)) {
    throw new Error(`Unsupported locale "${lang}". Allowed: ${LOCALES.join(', ')}`);
  }

  const targetDir = resolve(root, outDir || join('dist-rag', lang));
  if (clean && existsSync(targetDir)) {
    rmSync(targetDir, { recursive: true, force: true });
  }
  mkdirSync(targetDir, { recursive: true });

  const { core: packCore } = loadPack(packId, root);
  const packL10n = loadPackL10n(packId, lang, root) || loadPackL10n(packId, 'en', root);
  const lockCheck = verifyPackLock(packId, root);
  const catalog = loadModularCatalog(root);
  const boards = loadBoardProfiles(root);
  const patterns = loadPatternSpecs(root);
  const i18nParsed = parseLocaleFile(resolve(root, 'src/i18n', `${lang}.ts`));

  const driverByCompId = new Map();
  const coveredDriverIds = new Set();
  for (const drv of packCore.drivers) {
    for (const cid of drv.componentIds || []) {
      driverByCompId.set(cid, drv);
    }
  }

  const writtenFiles = [];
  const writeDoc = (subdir, filename, content) => {
    const cleanContent = sanitizeOutputText(content);
    const relPath = flat ? filename : subdir ? join(subdir, filename) : filename;
    const fullPath = join(targetDir, relPath);
    mkdirSync(resolve(fullPath, '..'), { recursive: true });
    writeFileSync(fullPath, cleanContent, 'utf-8');
    writtenFiles.push({ path: relPath.replaceAll('\\', '/'), bytes: Buffer.byteLength(cleanContent, 'utf-8') });
  };

  // 1. Boards
  for (const board of boards) {
    writeDoc('01-boards', `01-board-${board.id}.md`, renderBoardDoc(board, lang));
  }

  // 2. Catalog Overview Matrix
  writeDoc('', '02-catalog-overview.md', renderCatalogOverview(catalog, driverByCompId, packL10n, lang, root));

  // 3. Modules (External components + linked drivers)
  for (const comp of catalog.components || []) {
    const drv = driverByCompId.get(comp.id) || null;
    if (drv) coveredDriverIds.add(drv.driverId);
    writeDoc('03-modules', `03-module-${comp.id}.md`, renderModuleDoc(comp, drv, packCore, packL10n, lang, root));
  }

  // 3b. Standalone / onboard drivers not mapped to an external componentId
  for (const drv of packCore.drivers) {
    if (coveredDriverIds.has(drv.driverId)) continue;
    writeDoc('03-modules', `03-driver-${drv.driverId}.md`, renderModuleDoc(null, drv, packCore, packL10n, lang, root));
  }

  // 4. Structure Patterns (all 23)
  for (const pat of patterns) {
    writeDoc('04-structure-patterns', `04-pattern-${pat.id}.md`, renderPatternDoc(pat, i18nParsed.map, lang));
  }

  // 5. Troubleshooting & @KTEST guide
  writeDoc('', '05-troubleshooting-and-selftest.md', renderTroubleshootingDoc(lang));

  // Helper files (non-.md so *.md uploads stay clean)
  const promptText = renderSystemPromptTemplate(lang);
  writeFileSync(join(targetDir, 'SYSTEM_PROMPT.txt'), promptText, 'utf-8');

  const totalBytes = writtenFiles.reduce((acc, f) => acc + f.bytes, 0);
  const manifest = {
    schema: 'kcomp-rag-export/1',
    locale: lang,
    flat,
    packId: packCore.packId,
    packVersion: packCore.packVersion,
    sourceRef: packCore.sourceRef || null,
    lockVerified: lockCheck.ok,
    counts: {
      boards: boards.length,
      components: (catalog.components || []).length,
      drivers: packCore.drivers.length,
      patterns: patterns.length,
      markdownFiles: writtenFiles.length
    },
    totalBytes,
    files: writtenFiles
  };
  writeFileSync(join(targetDir, '00-rag-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');

  return { targetDir, manifest };
}

function parseCliArgs(argv) {
  const opts = { lang: 'de', outDir: null, flat: false, packId: DEFAULT_PACK, help: false };
  for (const arg of argv) {
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--flat') opts.flat = true;
    else if (arg.startsWith('--lang=')) opts.lang = arg.slice('--lang='.length).trim();
    else if (arg.startsWith('--out=')) opts.outDir = arg.slice('--out='.length).trim();
    else if (arg.startsWith('--pack=')) opts.packId = arg.slice('--pack='.length).trim();
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: npm run docs:export-rag -- [options]
  --lang=de|en|sq   Target locale (default: de)
  --out=<dir>       Output directory (default: dist-rag/<lang>)
  --flat            Write all .md files directly into one folder (ideal for 1-step multi-file upload)
  --pack=<id>       Driver pack ID (default: kcomp-avr-v2)
`);
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  const { targetDir, manifest } = exportRagDocs(opts);
  const kb = (manifest.totalBytes / 1024).toFixed(1);
  console.log(
    `Exported ${manifest.counts.markdownFiles} RAG Markdown files (${kb} KB) to ${targetDir}\n` +
      `  Boards: ${manifest.counts.boards} | Components: ${manifest.counts.components} | Drivers: ${manifest.counts.drivers} | Patterns: ${manifest.counts.patterns}\n` +
      `  Pack: ${manifest.packId}@${manifest.sourceRef || manifest.packVersion} (lock=${manifest.lockVerified ? 'OK' : 'WARN'}) | Mode: ${manifest.flat ? 'flat' : 'structured'}\n` +
      `  Tip: Upload the *.md files to your LLM Knowledge Base and paste SYSTEM_PROMPT.txt into your model preset.`
  );
}

const isDirectRun = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isDirectRun) {
  main();
}
