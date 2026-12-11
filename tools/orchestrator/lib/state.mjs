// Persistent state: task queue, model cooldowns and a token ledger.
// Everything lives in <repo>/.orchestrator (gitignored) so it survives restarts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOOL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = path.resolve(TOOL_DIR, '..', '..');
export const DATA = path.join(REPO, '.orchestrator');
export const LOGS = path.join(DATA, 'logs');
const STATE = path.join(DATA, 'state.json');
const LEDGER = path.join(DATA, 'ledger.jsonl');
const LOCK = path.join(DATA, 'state.lock');

fs.mkdirSync(LOGS, { recursive: true });

export function loadConfig() {
  return JSON.parse(fs.readFileSync(path.join(TOOL_DIR, 'config.json'), 'utf8'));
}

const empty = () => ({ version: 1, nextId: 1, tasks: [], cooldowns: {}, worker: null, models: null, usage: null });

export function read() {
  try { return { ...empty(), ...JSON.parse(fs.readFileSync(STATE, 'utf8')) }; }
  catch { return empty(); }
}

function write(state) {
  const tmp = STATE + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
  fs.renameSync(tmp, STATE);
}

// Simple cross-process lock (worker, MCP server and CLI may all write).
function withLock(fn) {
  const start = Date.now();
  for (;;) {
    try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); break; }
    catch {
      try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 10000) fs.unlinkSync(LOCK); } catch {}
      if (Date.now() - start > 15000) throw new Error('state lock timeout');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { try { fs.unlinkSync(LOCK); } catch {} }
}

export function update(fn) {
  return withLock(() => { const s = read(); const r = fn(s); write(s); return r; });
}

export function addLedger(entry) {
  fs.appendFileSync(LEDGER, JSON.stringify({ at: Date.now(), ...entry }) + '\n');
}

export function readLedger(sinceMs = 0) {
  let text = '';
  try { text = fs.readFileSync(LEDGER, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try { const e = JSON.parse(line); if (e.at >= sinceMs) out.push(e); } catch {}
  }
  return out;
}

export function logPath(id) { return path.join(LOGS, `${id}.jsonl`); }

export function pidAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
