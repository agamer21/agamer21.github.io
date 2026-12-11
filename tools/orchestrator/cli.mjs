#!/usr/bin/env node
// AG Arcade orchestrator CLI.
//   node tools/orchestrator/cli.mjs models | usage | list | show <id> | add <json> | worker | cancel <id> | merge <id> [target] | dashboard
import { spawn } from 'node:child_process';
import path from 'node:path';
import { read, update, loadConfig, pidAlive, TOOL_DIR, DATA, REPO } from './lib/state.mjs';
import { discover } from './lib/models.mjs';
import { getUsage } from './lib/usage.mjs';
import * as tasks from './lib/tasks.mjs';
import { mergeTask, removeWorktree } from './lib/worktree.mjs';
import fs from 'node:fs';

const [cmd, ...args] = process.argv.slice(2);
const out = (x) => console.log(typeof x === 'string' ? x : JSON.stringify(x, null, 2));

export async function worker() {
  const cfg = loadConfig();
  const st = read();
  if (st.worker && st.worker.pid !== process.pid && pidAlive(st.worker.pid)) { out(`worker already running (pid ${st.worker.pid})`); return; }
  update(s => { s.worker = { pid: process.pid, startedAt: Date.now() }; });
  tasks.recoverOrphans();
  const running = new Map();
  let idleSince = Date.now();
  for (;;) {
    // Re-queue tasks that were waiting for a model once their cooldown could have passed.
    update(s => { for (const t of s.tasks) if (t.status === 'waiting' && Date.now() - (t.waitingSince ||= Date.now()) > cfg.guard.limitCooldownMinutes * 60e3) { t.status = 'queued'; delete t.waitingSince; } });
    while (running.size < cfg.concurrency) {
      const t = tasks.nextTask();
      if (!t) break;
      tasks.setTask(t.id, { status: 'starting' });
      running.set(t.id, tasks.runTask(t.id).finally(() => running.delete(t.id)));
    }
    if (running.size) idleSince = Date.now();
    else if (Date.now() - idleSince > 120e3 && !read().tasks.some(t => t.status === 'waiting')) break; // idle 2 min: exit
    await new Promise(r => setTimeout(r, 3000));
  }
  update(s => { if (s.worker?.pid === process.pid) s.worker = null; });
}

// Start the worker detached so it outlives the caller (MCP server or CLI).
export function startWorker() {
  const st = read();
  if (st.worker && pidAlive(st.worker.pid)) return { started: false, pid: st.worker.pid };
  const logFile = fs.openSync(path.join(DATA, 'worker.log'), 'a');
  const child = spawn(process.execPath, [path.join(TOOL_DIR, 'cli.mjs'), 'worker'], { cwd: REPO, detached: true, stdio: ['ignore', logFile, logFile], windowsHide: true });
  child.unref();
  return { started: true, pid: child.pid };
}

export function startDashboard() {
  const port = loadConfig().dashboardPort;
  const child = spawn(process.execPath, [path.join(TOOL_DIR, 'dashboard.mjs')], { cwd: REPO, detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return { url: `http://127.0.0.1:${port}/`, pid: child.pid };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(TOOL_DIR, 'cli.mjs')) {
  switch (cmd) {
    case 'models': out(await discover()); break;
    case 'usage': out(await getUsage({ fresh: true })); break;
    case 'list': out(tasks.list({ status: args[0] })); break;
    case 'show': { const t = tasks.get(args[0]); out({ ...t, log: tasks.tail(args[0], Number(args[1]) || 20) }); break; }
    case 'add': out(tasks.enqueue(JSON.parse(args.join(' ')))); break;
    case 'worker': await worker(); break;
    case 'start': out(startWorker()); break;
    case 'cancel': out(tasks.cancel(args[0])); break;
    case 'merge': { const t = tasks.get(args[0]); out(await mergeTask(t, args[1] || t.base)); tasks.setTask(t.id, { status: 'done', mergedAt: Date.now() }); await removeWorktree(t); break; }
    case 'dashboard': out(startDashboard()); break;
    default: out('commands: models | usage | list [status] | show <id> [n] | add <json> | start | worker | cancel <id> | merge <id> [target] | dashboard');
  }
}
