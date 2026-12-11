#!/usr/bin/env node
// Smoke check for the ten open-source games wrapped under assets/arcade/oss/.
// No dependencies: reads files with node:fs only.
//
// For each slug it verifies:
//   1. assets/arcade/players/<slug>.html exists and its iframe src is the game page
//   2. assets/arcade/oss/<slug>/index.html exists
//   3. every local src=/href= in that index.html resolves to a real file
//   4. a LICENSE / LICENCE / COPYING file is present in the game folder
//   5. the arcade index.html has a game-card with data-game="<slug>"
//
// Runs with: node tools/smoke/oss-games.mjs
// Exit code: 0 when everything passes, 1 on any failure.

import { readFileSync, statSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SLUGS = [
  'antimatter-dimensions',
  'dino-runner',
  'n-gon',
  'prestige-tree',
  'space-company',
  'clumsy-bird',
  'core-ball',
  'dodecadragons',
  'omega-layers',
  'idle-football-manager',
];

const PLAYERS_DIR = join(ROOT, 'assets', 'arcade', 'players');
const OSS_DIR = join(ROOT, 'assets', 'arcade', 'oss');
const SITE_INDEX = join(ROOT, 'index.html');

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

// Attribute names that are exactly src/href count. Namespaced or bound forms
// (xlink:href, v-bind:href) are runtime expressions, not local files.
function localRefs(html, gameDir) {
  const refs = [];
  for (const body of tags(html)) {
    const name = tagName(body);
    if (!name) continue;
    for (const { name: attr, value } of parseAttrs(body)) {
      if (attr !== 'src' && attr !== 'href') continue;
      const raw = (value || '').trim();
      if (!raw) continue;
      if (raw.startsWith('#') || raw.startsWith('//')) continue;
      if (REMOTE.test(raw)) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(raw) && !/^[a-z]:[\\/]/i.test(raw)) continue;

      const pathPart = raw.split('#')[0].split('?')[0];
      if (!pathPart) continue;

      let decoded = pathPart;
      try {
        decoded = decodeURIComponent(pathPart);
      } catch {
        /* keep the raw value */
      }
      const target = decoded.startsWith('/')
        ? join(ROOT, decoded)
        : resolve(gameDir, decoded);
      refs.push({ raw, target });
    }
  }
  return refs;
}

function findLicense(gameDir) {
  for (const candidate of ['LICENSE', 'LICENCE', 'COPYING']) {
    if (isFile(join(gameDir, candidate))) return candidate;
  }
  // Fall back to licence files with an extension, such as LICENSE.md.
  try {
    for (const entry of readdirSync(gameDir)) {
      if (/^(licen[cs]e|copying)([._-].*)?$/i.test(entry) && isFile(join(gameDir, entry))) return entry;
    }
  } catch {
    /* folder missing: nothing to find */
  }
  return null;
}

function checkGame(slug) {
  const results = [];
  const playerPath = join(PLAYERS_DIR, `${slug}.html`);
  const gameDir = join(OSS_DIR, slug);
  const gameIndex = join(gameDir, 'index.html');
  const expectedSrc = `/assets/arcade/oss/${slug}/index.html`;

  // 1. player wrapper page + iframe target
  if (!isFile(playerPath)) {
    results.push([false, `players/${slug}.html is missing`]);
  } else {
    const html = read(playerPath) || '';
    let frameSrc = null;
    for (const body of tags(html)) {
      if (tagName(body) !== 'iframe') continue;
      const attr = parseAttrs(body).find((a) => a.name === 'src');
      frameSrc = attr ? (attr.value || '').trim() : null;
      break;
    }
    if (frameSrc === null) {
      results.push([false, 'player page has no iframe src']);
    } else if (frameSrc !== expectedSrc) {
      results.push([false, `iframe src is "${frameSrc}", expected "${expectedSrc}"`]);
    } else {
      results.push([true, `iframe -> ${frameSrc}`]);
    }
  }

  // 2. packaged game index
  const indexExists = isFile(gameIndex);
  results.push([
    indexExists,
    indexExists ? `oss/${slug}/index.html found` : `oss/${slug}/index.html is missing`,
  ]);

  // 3. local asset references resolve
  if (!indexExists) {
    results.push([false, 'cannot inspect: game index.html missing']);
  } else {
    const html = read(gameIndex) || '';
    const refs = localRefs(html, gameDir);
    const missing = refs.filter((ref) => !isFile(ref.target));
    if (missing.length === 0) {
      results.push([true, `${refs.length} local src/href reference(s) resolve`]);
    } else {
      const shown = missing.slice(0, 5).map((ref) => ref.raw).join(', ');
      const more = missing.length > 5 ? ` (+${missing.length - 5} more)` : '';
      results.push([false, `${missing.length}/${refs.length} broken: ${shown}${more}`]);
    }
  }

  // 4. license file
  const license = findLicense(gameDir);
  results.push([Boolean(license), license ? `${license} in game folder` : 'no LICENSE/LICENCE/COPYING']);

  // 5. arcade catalogue entry
  const siteHtml = read(SITE_INDEX) ?? '';
  const pattern = new RegExp(`data-game\\s*=\\s*["']${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`);
  const catalogued = pattern.test(siteHtml);
  results.push([catalogued, catalogued ? `index.html has data-game="${slug}"` : `no game-card for "${slug}"`]);

  return results;
}

let failures = 0;
for (const slug of SLUGS) {
  const results = checkGame(slug);
  console.log(`\n${slug}`);
  results.forEach(([ok, detail], i) => {
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'} [${i + 1}/5] ${detail}`);
  });
}

console.log(
  `\n${failures === 0 ? 'OK' : 'FAILED'}: ${SLUGS.length} games checked, ${failures} failing check(s).`,
);
process.exit(failures === 0 ? 0 : 1);
