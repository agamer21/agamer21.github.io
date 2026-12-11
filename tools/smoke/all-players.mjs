#!/usr/bin/env node
// Smoke check for every player / launch page in the arcade.
// No dependencies: reads files with node:fs only.
//
// For each HTML file under assets/arcade/players/ and assets/arcade/launch/:
//   * every <iframe src> is collected
//   * every site-absolute (starts with "/") <script|link|img> src/href is collected
//   * http(s) / protocol-relative URLs are counted as EXTERNAL and never fetched
//   * "/ports/<folder>/..." is resolved against the known port folders served by
//     the separate ports repo and reported as PORT
//   * every other site-absolute path must exist in this repo, with a path ending
//     in "/" meaning its index.html; "?query" / "#hash" are stripped and %XX is
//     decoded
//
// It also verifies that each assets/arcade/players/<slug>.html is linked from the
// root index.html (substring match), without printing that huge file.
//
// Runs with: node tools/smoke/all-players.mjs (from any working directory)
// Exit code: 0 when everything passes, 1 on any failure.

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ARCADE = join(ROOT, 'assets', 'arcade');
const SCAN_DIRS = [join(ARCADE, 'players'), join(ARCADE, 'launch')];
const PLAYERS_DIR = join(ARCADE, 'players');
const SITE_INDEX = join(ROOT, 'index.html');

// Port games live in a separate repo and are served under /ports/. Only these
// folder names are valid there; anything else is a broken reference.
// Root folders served by their own GitHub Pages repos (agamer21/<name>), not by this repo.
const SEPARATE_REPOS = new Set(['hlm2-web', 'medieval2-web', 'openfront-friends']);

const PORT_FOLDERS = new Set([
  'aground',
  'angry-birds-star-wars-2',
  'cat-goes-fishing',
  'fnaf',
  'gang-beasts',
  'hill-climb-racing',
  'minecraft-story-mode',
  'slime-rancher',
  'subway-surfers',
]);

const REMOTE = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function read(p) {
  try {
    return readFileSync(p, 'utf8');
  } catch {
    return null;
  }
}

function rel(p) {
  return relative(ROOT, p).split(sep).join('/');
}

// Minimal HTML tag scanner: walks the markup and skips quoted attribute values,
// so `>` inside values and `src=` inside inline JavaScript strings do not throw
// off the attribute list. Comments are ignored because nothing in them loads.
function* tags(html) {
  const source = html.replace(/<!--[\s\S]*?-->/g, '');
  let i = 0;
  while (i < source.length) {
    const lt = source.indexOf('<', i);
    if (lt === -1) break;
    let j = lt + 1;
    let quote = '';
    while (j < source.length) {
      const ch = source[j];
      if (quote) {
        if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j++;
    }
    if (j >= source.length) break;
    yield source.slice(lt + 1, j);
    i = j + 1;
  }
}

function parseAttrs(body) {
  const attrs = [];
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i])) i++;
    if (i >= body.length) break;

    const start = i;
    while (i < body.length && !/[\s=/>]/.test(body[i])) i++;
    const name = body.slice(start, i).toLowerCase();
    if (!name) {
      i++;
      continue;
    }

    while (i < body.length && /\s/.test(body[i])) i++;
    if (body[i] !== '=') {
      attrs.push({ name, value: null });
      continue;
    }
    i++;
    while (i < body.length && /\s/.test(body[i])) i++;

    let value = '';
    const quote = body[i];
    if (quote === '"' || quote === "'") {
      i++;
      const end = body.indexOf(quote, i);
      value = end === -1 ? body.slice(i) : body.slice(i, end);
      i = end === -1 ? body.length : end + 1;
    } else {
      const vstart = i;
      while (i < body.length && !/[\s>]/.test(body[i])) i++;
      value = body.slice(vstart, i);
    }
    attrs.push({ name, value });
  }
  return attrs;
}

function tagName(body) {
  const match = /^([A-Za-z][^\s/>]*)/.exec(body.trimStart());
  return match ? match[1].toLowerCase() : '';
}

// Only the attributes that actually load something are relevant.
const REF_ATTR = {
  iframe: 'src',
  script: 'src',
  link: 'href',
  img: 'src',
};

function collectRefs(html) {
  const refs = [];
  const seen = new Set();
  for (const body of tags(html)) {
    const name = tagName(body);
    const attrName = REF_ATTR[name];
    if (!attrName) continue;
    for (const attr of parseAttrs(body)) {
      if (attr.name !== attrName) continue;
      const raw = (attr.value || '').trim().replace(/&amp;/gi, '&');
      if (!raw || raw.startsWith('#')) continue;
      if (seen.has(raw)) continue;
      seen.add(raw);
      refs.push({ tag: name, raw });
    }
  }
  return refs;
}

// Classify one reference. Returns { kind, raw, detail }.
function classify(raw) {
  if (raw.startsWith('//') || /^https?:/i.test(raw)) {
    return { kind: 'external', raw };
  }
  // Other schemes (data:, mailto:, javascript:, ...) are not repo files.
  if (REMOTE.test(raw)) return { kind: 'skip', raw };
  // Relative paths are out of scope: only site-absolute paths are checked.
  if (!raw.startsWith('/')) return { kind: 'skip', raw };

  const pathPart = raw.split('#')[0].split('?')[0];
  if (!pathPart) return { kind: 'skip', raw };

  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    /* keep the raw value when it is not valid percent-encoding */
  }

  const top = decoded.split('/')[1];
  if (SEPARATE_REPOS.has(top)) return { kind: 'port', raw, folder: top };

  if (decoded === '/ports' || decoded.startsWith('/ports/')) {
    const folder = decoded.slice('/ports/'.length).split('/')[0];
    if (folder && PORT_FOLDERS.has(folder)) return { kind: 'port', raw, folder };
    return {
      kind: 'broken',
      raw,
      detail: folder ? `unknown port folder "${folder}"` : 'missing port folder',
    };
  }

  const target = resolve(ROOT, '.' + decoded);
  if (target !== ROOT && !target.startsWith(ROOT + sep)) {
    return { kind: 'broken', raw, detail: 'escapes repo root' };
  }

  const file = decoded.endsWith('/') ? join(target, 'index.html') : target;
  if (isFile(file)) return { kind: 'local', raw, file };
  return {
    kind: 'broken',
    raw,
    detail: `missing ${rel(file)}`,
  };
}

function htmlFiles(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries
    .filter((entry) => /\.html?$/i.test(entry) && isFile(join(dir, entry)))
    .sort((a, b) => a.localeCompare(b))
    .map((entry) => join(dir, entry));
}

const totals = {
  pages: 0,
  passed: 0,
  failed: 0,
  local: 0,
  port: 0,
  external: 0,
  skipped: 0,
  broken: 0,
  linkChecks: 0,
  linkBroken: 0,
};

const siteIndex = read(SITE_INDEX);
// A player page also counts as linked when a page that /index.html links to (a root wrapper
// such as /half-life.html, or a folder such as /assets/arcade/web-balatro/) links it.
const wrapperTexts = [];
for (const m of (siteIndex || '').matchAll(/href="(\/[^"#?]+)"/g)) {
  const target = m[1].endsWith('/') ? m[1] + 'index.html' : m[1];
  if (!target.endsWith('.html') || target === '/index.html' || target.startsWith('/assets/arcade/players/')) continue;
  const text = read(join(ROOT, ...target.slice(1).split('/')));
  if (text) wrapperTexts.push(text);
}
const playerPages = htmlFiles(PLAYERS_DIR);
const seenSlugs = new Set();

for (const page of [...htmlFiles(SCAN_DIRS[0]), ...htmlFiles(SCAN_DIRS[1])]) {
  totals.pages++;

  const html = read(page);
  const broken = [];

  if (html === null) {
    broken.push('unreadable file');
  } else {
    for (const ref of collectRefs(html)) {
      const result = classify(ref.raw);
      if (result.kind === 'local') totals.local++;
      else if (result.kind === 'port') totals.port++;
      else if (result.kind === 'external') totals.external++;
      else if (result.kind === 'skip') totals.skipped++;
      else if (result.kind === 'broken') {
        totals.broken++;
        broken.push(`${result.raw} (${result.detail})`);
      }
    }
  }

  // Every players/<slug>.html must be reachable from the site's root index.
  if (dirname(page) === PLAYERS_DIR) {
    const slug = page.slice(PLAYERS_DIR.length + 1, -'.html'.length);
    seenSlugs.add(slug);
    totals.linkChecks++;
    const needle = `/assets/arcade/players/${slug}.html`;
    if (siteIndex === null) {
      totals.linkBroken++;
      broken.push(`/index.html (root index unreadable)`);
    } else if (!siteIndex.includes(needle) && !wrapperTexts.some(t => t.includes(needle))) {
      totals.linkBroken++;
      broken.push(`${needle} (not linked from /index.html)`);
    }
  }

  const ok = broken.length === 0;
  if (ok) totals.passed++;
  else totals.failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${rel(page)}${ok ? '' : ` -> ${broken.join('; ')}`}`,
  );
}

console.log(
  `\nSummary: ${totals.pages} page(s), ${totals.passed} pass, ${totals.failed} fail; ` +
    `${totals.local} local ref(s) checked, ${totals.port} port ref(s), ` +
    `${totals.external} external, ${totals.broken} broken ref(s); ` +
    `${totals.linkChecks} player link(s) checked, ${totals.linkBroken} missing.`,
);

process.exit(totals.failed === 0 ? 0 : 1);
