// Thin wrappers around the local `opencode` CLI. No AI calls happen here except in runPrompt.
import { spawn, execFile } from 'node:child_process';
import { REPO } from './state.mjs';

export function sh(cmd, args, { cwd = REPO, timeout = 60000, input } = {}) {
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { cwd, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true, shell: false },
      (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr), err }));
    if (input !== undefined) child.stdin.end(input); else child.stdin?.end();
  });
}

// `opencode api GET /path` handles the background server's password for us.
export async function api(method, pathname, { cwd = REPO } = {}) {
  const r = await sh('opencode', ['api', method, pathname], { cwd, timeout: 30000 });
  if (r.code !== 0) throw new Error(`opencode api ${pathname} failed: ${(r.stderr || r.stdout).slice(0, 300)}`);
  return JSON.parse(r.stdout);
}

// Create a session pinned to a directory. Needed for worktrees: without an explicit location,
// OpenCode maps a worktree to its project's main checkout and the model edits the wrong folder.
export async function createSession(directory, title) {
  const body = JSON.stringify({ title, location: { directory } });
  const r = await sh('opencode', ['api', 'POST', '/api/session', '-d', body], { timeout: 30000 });
  if (r.code !== 0) throw new Error('session create failed: ' + (r.stderr || r.stdout).slice(0, 300));
  const d = JSON.parse(r.stdout).data;
  if (!d?.id) throw new Error('session create returned no id');
  const got = d.location?.directory || '';
  if (got.replace(/\\/g, '/').toLowerCase() !== directory.replace(/\\/g, '/').toLowerCase()) throw new Error(`session pinned to ${got}, expected ${directory}`);
  return d.id;
}

export async function listModels() {
  const r = await sh('opencode', ['models'], { timeout: 60000 });
  if (r.code !== 0) throw new Error('opencode models failed: ' + r.stderr.slice(0, 300));
  return r.stdout.split(/\r?\n/).map(s => s.trim()).filter(s => /^[\w.-]+\/[\w.:#-]+$/.test(s));
}

export async function ollamaModels() {
  try {
    const res = await fetch('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
    const j = await res.json();
    return (j.models || []).map(m => 'ollama/' + m.name);
  } catch { return []; }
}

// Run one prompt through `opencode run` and stream JSON events to onEvent.
// stdin must be closed or opencode waits forever.
export function runPrompt({ cwd, model, prompt, sessionID, title, timeoutMs, onEvent }) {
  const args = ['run', '--format', 'json', '--auto', '--archived', '-m', model];
  if (sessionID) args.push('--session', sessionID); else if (title) args.push('--title', title);
  args.push(prompt);
  return new Promise((resolve) => {
    const child = spawn('opencode', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buf = '', stderr = '', killed = false;
    const timer = setTimeout(() => { killed = true; child.kill(); }, timeoutMs);
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let ev; try { ev = JSON.parse(line); } catch { ev = { type: 'raw', text: line }; }
        onEvent?.(ev);
      }
    });
    child.stderr.on('data', (d) => { stderr += d; if (stderr.length > 20000) stderr = stderr.slice(-20000); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stderr, timedOut: killed, pid: child.pid }); });
    onEvent?.({ type: 'spawned', pid: child.pid });
  });
}
