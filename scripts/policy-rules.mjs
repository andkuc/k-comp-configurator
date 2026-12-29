// SPDX-FileCopyrightText: 2025-2026 Andreas Kucher
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// [POLICY] rules for check-boundaries.mjs (#211): the Content-Security-Policy in index.html runs scripts only as files of the app, and
// the templates in deploy/ send the same one as a header. What the policy would stop anyway (a script in the page itself) is
// reported here, before somebody meets a button that does nothing. Unit-tested in policy-rules.test.mjs.

export const PAGE = 'index.html';
export const TEMPLATES = ['deploy/nginx.conf.example', 'deploy/Caddyfile.example'];

/** What keeps foreign code out. The other directives may change with the app. */
const REQUIRED = { 'default-src': "'none'", 'script-src': "'self'", 'base-uri': "'none'", 'form-action': "'none'" };

/** A script in markup: an element, a handler in an attribute or an address that is one. The page never runs any of them. */
export const CODE_IN_MARKUP = /<script\b(?![^>]*\ssrc=)|(?:^|["'\s])on[a-z]+\s*=\s*["']|javascript:/i;

/** `"img-src 'self' data:; base-uri 'none'"` → `{ 'img-src': "'self' data:", 'base-uri': "'none'" }` */
export function parsePolicy(text) {
  return Object.fromEntries(text.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [name, ...sources] = part.split(/\s+/);
    return [name.toLowerCase(), sources.join(' ')];
  }));
}

function checkPage(page) {
  const markup = page.replace(/<!--[\s\S]*?-->/g, '');
  const found = [...markup.matchAll(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/g)];
  if (found.length !== 1) return { policy: null, errors: [`needs one <meta http-equiv="Content-Security-Policy" content="…">, has ${found.length}`] };
  const errors = [];
  const firstUse = markup.search(/<(?:script|link|style)\b|<\/head>/i);
  if (firstUse >= 0 && firstUse < found[0].index) errors.push('has its policy after something it should apply to; move it to the top of <head>');
  const policy = parsePolicy(found[0][1]);
  for (const [name, sources] of Object.entries(REQUIRED)) {
    if (policy[name] !== sources) errors.push(`has the policy "${name} ${policy[name] ?? '(missing)'}" instead of "${name} ${sources}", which keeps foreign code out`);
  }
  const code = CODE_IN_MARKUP.exec(markup);
  if (code) errors.push(`has a script in its markup (${code[0].trim()}…), which the policy does not run; put it into a file of src/`);
  return { policy, errors };
}

/** The header may allow fewer addresses than the page, which has to work with every server. All else is the same. */
function checkTemplate(text, page) {
  const active = text.split(/\r?\n/).filter((line) => !line.trim().startsWith('#')).join('\n');
  const found = [...active.matchAll(/Content-Security-Policy "([^"]*)"/g)];
  if (found.length !== 1) return [`needs one header Content-Security-Policy "…", has ${found.length}`];
  const { 'connect-src': addresses = '', 'frame-ancestors': framedBy, ...rest } = parsePolicy(found[0][1]);
  const errors = [];
  if (!framedBy) errors.push('has no frame-ancestors, which works in a header only');
  if (/(?:^|\s)(?:\*|https?:)(?=\s|$)/.test(addresses)) errors.push(`allows every address with "connect-src ${addresses}"; name the servers`);
  for (const name of new Set([...Object.keys(page), ...Object.keys(rest)])) {
    if (name !== 'connect-src' && rest[name] !== page[name]) errors.push(`has "${name} ${rest[name] ?? '(missing)'}", ${PAGE} has "${name} ${page[name] ?? '(missing)'}"`);
  }
  return errors;
}

/** `page`: the text of index.html, `templates`: `{ file: text }`. Returns the errors. */
export function evaluatePolicy({ page, templates }) {
  const { policy, errors } = checkPage(page);
  const report = (file, list) => list.map((error) => `[POLICY] ${file} ${error}`);
  return [
    ...report(PAGE, errors),
    ...(policy ? Object.entries(templates).flatMap(([file, text]) => report(file, checkTemplate(text, policy))) : [])
  ];
}
