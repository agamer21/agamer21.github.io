// Deterministic catalog triage (no AI). Sorts every stash entry by redistribution status.
// Default is "uncertain": nothing is treated as allowed without a verified license.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from '../lib/state.mjs';

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();

// Verified licenses (checked against official repos 2026-12-11).
const IMPORTED = {
  'antimatter dimensions': 'Imported: MIT, IvarK/IvarK.github.io',
  'google dino': 'Imported as Dino Runner: BSD-3-Clause (Chromium), wayou/t-rex-runner',
  'n gon': 'Imported: GPL-3.0, landgreen/n-gon',
  'prestige tree': 'Imported: MIT, Jacorb90/Prestige-Tree',
  'space company': 'Imported: MIT, sparticle999/SpaceCompany',
};
const ON_SITE = {
  'a dark room': 'Already on AG Arcade (MPL-2.0)',
  '2048': 'Already on AG Arcade (MIT)',
  'hextris': 'Already on AG Arcade (GPL-3.0)',
  'wordle': 'AG Arcade already has Wordle+; the NYT Wordle itself is not openly licensed',
};
// Open licenses exist but more work or a decision is needed.
const NEEDS_WORK = {
  'doom emscripten': 'Engine is GPL, but Doom game data is commercial. Use Freedoom (BSD) data instead.',
  'bit burner': 'Apache-2.0 + Commons Clause (no selling). Needs a full build (~300 MB repo).',
  'survev io': 'GPL-3.0, but needs its own game server to play.',
  'taisei project': 'MIT code; asset licenses vary and it is a Touhou fan game. Needs a check of every asset license.',
  'gorescript classic': 'MIT code; the separate asset bundle has no stated license. Ask the author or skip.',
  'sandboxels': 'Custom R74n Content License. Read its terms before hosting.',
  'scp containment breach': 'Original game is CC BY-SA 3.0, but the origin and license of this web port are unknown.',
  'freegemas': 'GPL-2.0, but it is a C++/SDL game that would need a WebAssembly build.',
  'nazi zombies portable nzp': 'Public repo has no license file. Ask the authors.',
  'candy box 1': 'Free web game; no license found. Ask the author (aniwey).',
  'friday night funkin': 'Code is Apache-2.0, but art and music are not openly licensed.',
};
const TOOLS = ['ruffle emulator', 'emulatorjs', 'scratch editor with turbowarp options', 'dos wasm x', 'meowio nes emulator', 'jsvecx', 'pico 8 edu', 'github search', 'ai', 'soundboard', 'silk', 'html', 'npm', 'single file with all the games'];
const BYPASS = ['about blank html launcher', 'sandstone proxy', 'nautilusos', 'nikehub', 'don t you lecture me with your thirty dollar website'];

// Commercial franchises / publishers: not permitted without the rights holder's license.
const COMMERCIAL = [
  'among us', 'angry birds', 'bad piggies', 'baldi', 'subway surfers', 'fnaf', 'five nights at freddy', 'minecraft', 'eaglercraft', 'eagler',
  'mario', 'luigi', 'sonic', 'pokemon', 'poke', 'gta', 'grand theft auto', 'undertale', 'deltarune', 'cut the rope', 'fruit ninja',
  'jetpack joyride', 'geometry dash', 'bloons', 'btd6', 'vampire survivors', 'brotato', 'plants vs zombies', 'crossy road', 'doodle jump',
  'temple run', 'slither io', 'hole io', 'paper io', 'retro bowl', 'moto x3m', 'motox3m', 'tiny fishing', 'cookie clicker', 'bitlife',
  'rocket league', 'fall guys', 'half life', 'c s 1 6', 'csgo', 'cs go', 'counter', 'quake', 'duke nukem', 'wolfenstein', 'command and conquer',
  'superhot', 'ultrakill', 'pizza tower', 'cave story', 'celeste', 'getting over it', 'gorilla tag', 'granny', 'slender', 'webfishing',
  'yandere', 'doki doki', 'yume nikki', 'helltaker', 'oneshot', 'cry of fear', 'osu', 'pou', 'uno', 'tetris', 'bowmasters', 'hill climb',
  'smash karts', '1v1 lol', 'run 3', 'vex', 'fireboy', 'papa s', 'ovo', 'level devil', 'animal crossing', 'smash bros', 'monkey ball',
  'super monkey', 'spelunky', 'jazz jackrabbit', 'medal of honor', 'postal', 'skate 3', 'drive mad', 'getaway shootout', 'slope', 'snow rider',
  'stickman hook', 'tomb of the mask', 'basket random', 'soccer random', 'boxing random', 'volley random', 'happy wheels', 'shell shockers',
  'krunker', 'bob the robber', 'duck life', 'strikeforce kitty', 'burrito bison', 'cluster rush', 'tunnel rush', 'madalin', 'drift hunters',
  'suika', 'block blast', 'monkey mart', 'dumb ways to die', 'little alchemy', 'infinite craft', 'trivia crack', 'helix jump', 'stack ball',
  'red ball', 'bad time simulator', 'townscraper', 'melon playground', 'garten of banban', 'huggy', 'rolling sky', 'pixel gun', 'only up',
  'sprunki', 'incredibox', 'steal a brainrot', 'grow a garden', 'doors', 'scary teacher', 'zombotron', 'kirby', 'dan the man', 'dadish',
  'leaf blower revolution', 'ngu idle', 'idle miner tycoon', 'adventure capitalist', 'cell to singularity', 'mr mine', 'doge miner',
  'shogun showdown', 'dome romantik', 'deepest sword', 'iron lung', 'fears to fathom', 'dead plate', 'buckshot roulette', 'r e p o',
  'karlson', 'rooftop snipers', 'time shooter', 'stick merge', 'gladihoppers', 'ragdoll archers', 'we become what we behold', 'polytrack',
  'papas', 'penguin diner', 'cannon basketball', 'raft wars', 'learn to fly', 'interactive buddy', 'super smash flash', 'bloxorz',
  'territorial io', 'survivor io', 'agar io', 'diep io', 'zombs', 'skribbl', 'surviv', 'yohoho', 'ev io', 'smash karts',
];

const has = (n, k) => (' ' + n + ' ').includes(' ' + k + ' ');

export function classify(e) {
  const n = norm(e.name);
  if (IMPORTED[n]) return ['imported', IMPORTED[n]];
  if (ON_SITE[n]) return ['on-site', ON_SITE[n]];
  for (const [k, v] of Object.entries(NEEDS_WORK)) if (n === k || (k === 'friday night funkin' && (n.startsWith('friday night') || n.startsWith('fnf ') || n.includes('funkin')))) return ['needs-work', v];
  if (TOOLS.includes(n)) return ['tool', 'Emulator/editor/utility, not a game. Evaluate as a tool if wanted.'];
  if (BYPASS.includes(n) || /proxy|launcher|about blank/.test(n)) return ['excluded', 'Proxy or filter-bypass launcher, not a game.'];
  if (e.section === 'EMULATED GAMES') return ['not-permitted', `Commercial console ROM (${e.tab}). Needs the publisher's license.`];
  if (e.tab === 'Eaglercraft' || e.tab === 'FNF') return e.tab === 'FNF' ? ['needs-work', NEEDS_WORK['friday night funkin']] : ['not-permitted', 'Minecraft port; Mojang/Microsoft content.'];
  const hit = COMMERCIAL.find(k => has(n, k));
  if (hit) return ['not-permitted', `Commercial or trademarked game/franchise ("${hit}"). Needs the rights holder's license.`];
  return ['uncertain', e.section === 'FLASH GAMES' ? 'Flash game: creator-owned, no redistribution license found. Needs author permission.' : 'No redistribution license found. Check the creator or ask for permission.'];
}

const csv = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

export function runCatalog(input, outDir = path.join(DATA, 'catalog')) {
  const entries = JSON.parse(fs.readFileSync(input, 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const rows = entries.map(e => { const [status, reason] = classify(e); return { ...e, status, reason }; });
  const order = ['imported', 'on-site', 'needs-work', 'uncertain', 'not-permitted', 'tool', 'excluded'];
  rows.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name));
  fs.writeFileSync(path.join(outDir, 'catalog-review.csv'), 'status,name,section,tab,reason\n' + rows.map(r => [r.status, r.name, r.section, r.tab, r.reason].map(csv).join(',')).join('\n'));
  const counts = Object.fromEntries(order.map(s => [s, rows.filter(r => r.status === s).length]));
  const bySection = {};
  for (const r of rows) (bySection[r.section] ||= {})[r.status] = ((bySection[r.section] ||= {})[r.status] || 0) + 1;
  fs.writeFileSync(path.join(outDir, 'catalog-summary.json'), JSON.stringify({ total: rows.length, counts, bySection, at: new Date().toISOString() }, null, 1));
  return { total: rows.length, counts, outDir };
}

if (process.argv[1]?.endsWith('classify.mjs')) console.log(JSON.stringify(runCatalog(process.argv[2], process.argv[3]), null, 1));
