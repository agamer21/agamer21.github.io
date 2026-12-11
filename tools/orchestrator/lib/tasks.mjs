// Task queue + runner. A task is a delegated prompt that runs in its own worktree.
import fs from 'node:fs';
import { read, update, addLedger, logPath, loadConfig, pidAlive } from './state.mjs';
import { runPrompt, createSession } from './oc.mjs';
import { getModels, pickModel, coolDown, providerOf } from './models.mjs';
import { getUsage } from './usage.mjs';
import { ensureWorktree, finalize } from './worktree.mjs';

const PRIORITY = { high: 0, normal: 1, low: 2 };

// Token discipline sent with every delegated task.
const PREAMBLE = `You are a delegated worker for the AG Arcade website (static GitHub Pages site).
Rules:
- Work only inside this git worktree. Do not push, deploy, or change git remotes.
- Save tokens: find code with grep/glob first and read only the line ranges you need. Never read whole large or minified files. index.html is one ~42 KB line: search it, do not read it.
- Keep every existing game, feature and save key working. Do not delete games or user data.
- Only add third-party game code whose license allows redistribution; keep its LICENSE file and credit it in THIRD-PARTY-GAMES.md.
- Commit your work with git (clear message) when done.
- Finish with a short plain-text summary: what changed, files touched, what you tested, anything unfinished.
Task:
`;

export function enqueue({ title, prompt, difficulty = 'normal', priority = 'normal', base, model, kind = 'dev', dependsOn = [], paths = [] }) {
  if (!title || !prompt) throw new Error('title and prompt are required');
  return update(s => {
    const id = 't' + String(s.nextId++).padStart(4, '0');
    const task = { id, title, prompt, difficulty, priority, base: base || loadConfig().defaultBase, forceModel: model || null,
      kind, dependsOn, paths, status: 'queued', createdAt: Date.now(), attempts: [], tokens: 0, cost: 0, sessionID: null };
    s.tasks.push(task);
    return task;
  });
}

export function list({ status } = {}) {
  return read().tasks.filter(t => !status || t.status === status)
    .map(({ prompt, attempts, ...t }) => ({ ...t, prompt: prompt.slice(0, 160), attempts: attempts.length }));
}

export function get(id) { return read().tasks.find(t => t.id === id); }

export function setTask(id, patch) {
  return update(s => { const t = s.tasks.find(x => x.id === id); if (!t) throw new Error('no task ' + id); Object.assign(t, patch); return t; });
}

export function cancel(id) {
  const t = get(id);
  if (t?.pid && pidAlive(t.pid)) try { process.kill(t.pid); } catch {}
  return setTask(id, { status: 'cancelled', finishedAt: Date.now() });
}

// Tail of a task's log as short readable lines (keeps supervisor reads cheap).
export function tail(id, n = 20) {
  let text = '';
  try { text = fs.readFileSync(logPath(id), 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.trim().split('\n').slice(-400)) {
    try {
      const e = JSON.parse(line);
      if (e.type === 'text' && e.part?.text) out.push('text: ' + e.part.text.slice(0, 300));
      else if (e.type === 'tool_use' || e.part?.type === 'tool') out.push('tool: ' + (e.part?.tool || '') + ' ' + JSON.stringify(e.part?.state?.input || {}).slice(0, 120));
      else if (e.type === 'error') out.push('error: ' + JSON.stringify(e).slice(0, 300));
      else if (e.type === 'orch') out.push('orch: ' + e.msg);
    } catch {}
  }
  return out.slice(-n);
}

const LIMIT_RE = /(rate.?limit|quota|usage limit|limit reached|exceeded|429|insufficient|billing|too many requests)/i;

// Recover tasks whose worker died mid-run: they resume their OpenCode session.
export function recoverOrphans() {
  update(s => {
    for (const t of s.tasks) if (t.status === 'running' && !pidAlive(t.workerPid)) { t.status = 'queued'; t.resume = true; }
  });
}

function ready(t, tasks) {
  return t.status === 'queued' && t.dependsOn.every(d => tasks.find(x => x.id === d)?.status === 'done');
}

export function nextTask() {
  const tasks = read().tasks;
  return tasks.filter(t => ready(t, tasks))
    .sort((a, b) => (PRIORITY[a.priority] ?? 1) - (PRIORITY[b.priority] ?? 1) || a.createdAt - b.createdAt)[0];
}

export async function runTask(id) {
  const cfg = loadConfig();
  const task = setTask(id, { status: 'running', startedAt: Date.now(), workerPid: process.pid });
  const log = fs.createWriteStream(logPath(id), { flags: 'a' });
  const note = (msg) => log.write(JSON.stringify({ type: 'orch', at: Date.now(), msg }) + '\n');
  try {
    const { dir, branch } = await ensureWorktree(task);
    setTask(id, { worktree: dir, branch });
    const models = await getModels();
    if (!get(id).sessionID) {
      const sid = await createSession(dir, `orch ${id}: ${task.title}`);
      setTask(id, { sessionID: sid, promptSent: false });
      note(`session ${sid} pinned to ${dir}`);
    }
    // Guard: every file path a tool touches must be inside the worktree.
    const inside = (p) => { const a = String(p).replace(/\\/g, '/').toLowerCase(), w = dir.replace(/\\/g, '/').toLowerCase();
      return !/^([a-z]:\/|\/)/.test(a) || a.startsWith(w) || a.includes('/temp/') || a.includes('/tmp/'); };
    let escaped = null;
    const tried = [];
    let text = '';
    for (let round = 0; round < 6; round++) {
      const usage = await getUsage();
      const pick = pickModel({ difficulty: task.difficulty, exclude: tried, forceModel: task.forceModel }, models, usage);
      if (!pick) { setTask(id, { status: 'waiting', reason: 'No allowed model available (limits or cooldowns). Will retry later.' }); note('no model available'); return; }
      tried.push(pick.model);
      const cur = get(id);
      note(`round ${round + 1}: ${pick.model} (${pick.tier}), Go allowance peak ${usage.peak}% [${usage.source}]`);
      let tokens = 0, cost = 0, limitHit = false, errText = '';
      const prompt = cur.promptSent
        ? 'Continue the task from where you stopped. If it is complete, commit and give the final summary.'
        : PREAMBLE + task.prompt;
      setTask(id, { promptSent: true });
      const res = await runPrompt({
        cwd: dir, model: pick.model, prompt, sessionID: cur.sessionID, title: `orch ${id}: ${task.title}`,
        timeoutMs: cfg.taskTimeoutMinutes * 60e3,
        onEvent: (ev) => {
          log.write(JSON.stringify(ev) + '\n');
          if (ev.type === 'spawned') setTask(id, { pid: ev.pid, model: pick.model, tier: pick.tier });
          if (ev.type === 'text' && ev.part?.text) text = ev.part.text;
          const inp = ev.part?.state?.input;
          if (inp) for (const k of ['path', 'filePath', 'file', 'directory', 'workdir', 'cwd']) if (inp[k] && !inside(inp[k])) escaped ||= `${ev.part.tool} ${k}=${inp[k]}`;
          if (ev.type === 'step_finish' && ev.part?.tokens) {
            const t = ev.part.tokens; const n = (t.input || 0) + (t.output || 0) + (t.reasoning || 0);
            tokens += n; cost += ev.part.cost || 0;
            addLedger({ task: id, model: pick.model, provider: providerOf(pick.model), tokens: n, cacheRead: t.cache?.read || 0, cost: ev.part.cost || 0 });
          }
          if (ev.type === 'error') { errText += JSON.stringify(ev).slice(0, 500); if (LIMIT_RE.test(errText)) limitHit = true; }
        },
      });
      const t2 = get(id);
      setTask(id, { tokens: (t2.tokens || 0) + tokens, cost: (t2.cost || 0) + cost,
        attempts: [...t2.attempts, { model: pick.model, tier: pick.tier, tokens, code: res.code, timedOut: res.timedOut, at: Date.now() }] });
      if (get(id).status === 'cancelled') { note('cancelled'); return; }
      if (escaped) throw new Error(`A tool used a path outside the worktree (${escaped}). Check the main checkout before merging anything.`);
      if (!limitHit && LIMIT_RE.test(res.stderr)) limitHit = true;
      if (limitHit) {
        coolDown(pick.model, cfg.guard.limitCooldownMinutes);
        if (providerOf(pick.model) === 'opencode-go') { coolDown('opencode-go', cfg.guard.limitCooldownMinutes); await getUsage({ fresh: true }); }
        note(`limit hit on ${pick.model}; switching model`);
        continue;
      }
      if (res.code !== 0 || res.timedOut) {
        note(`exit ${res.code}${res.timedOut ? ' (timeout)' : ''}: ${(errText || res.stderr).slice(0, 200)}`);
        if (round < 2) continue; // retry, resuming the same session
        throw new Error(`opencode exited ${res.code}${res.timedOut ? ' after timeout' : ''}`);
      }
      const fin = await finalize(task, dir);
      setTask(id, { status: 'review', finishedAt: Date.now(), summary: text.slice(0, 4000), ...fin, pid: null });
      note(`finished: ${fin.commits} commit(s)`);
      return;
    }
    throw new Error('gave up after 6 rounds');
  } catch (err) {
    setTask(id, { status: 'failed', error: String(err.message || err), finishedAt: Date.now(), pid: null });
    note('failed: ' + (err.message || err));
  } finally { log.end(); }
}
