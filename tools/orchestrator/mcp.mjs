#!/usr/bin/env node
// MCP server (stdio, JSON-RPC 2.0) so a supervising agent can delegate to OpenCode models.
// No dependencies: implements initialize, tools/list and tools/call.
import readline from 'node:readline';
import { discover, getModels } from './lib/models.mjs';
import { getUsage, allowedTiers } from './lib/usage.mjs';
import * as tasks from './lib/tasks.mjs';
import { mergeTask, removeWorktree } from './lib/worktree.mjs';
import { startWorker, startDashboard } from './cli.mjs';
import { read } from './lib/state.mjs';
import { runCatalog } from './catalog/classify.mjs';

const str = (d) => ({ type: 'string', description: d });
const TOOLS = [
  { name: 'orch_status', description: 'One-call overview: Go allowance (5-hour/weekly/monthly), allowed model tiers, worker state, task counts and the tasks needing review.', inputSchema: { type: 'object', properties: {} } },
  { name: 'orch_models', description: 'Discover OpenCode models available now, grouped by tier (free, efficient, standard, premium). Paid pay-per-use models are excluded.', inputSchema: { type: 'object', properties: { refresh: { type: 'boolean' } } } },
  { name: 'orch_usage', description: 'Real OpenCode Go allowance if OpenCode is signed in to OpenCode Console, otherwise a local token estimate.', inputSchema: { type: 'object', properties: {} } },
  { name: 'orch_enqueue', description: 'Queue a development task for an OpenCode model. It runs in its own git worktree on branch orch/<id> and stops at status "review" (never pushes). Use difficulty to route: trivial=free, easy/normal=efficient (DeepSeek Flash), hard=standard, critical=premium.',
    inputSchema: { type: 'object', required: ['title', 'prompt'], properties: {
      title: str('Short task title'), prompt: str('Self-contained instructions. Name exact files and line ranges to keep tokens low.'),
      difficulty: { type: 'string', enum: ['trivial', 'easy', 'normal', 'hard', 'critical'] }, priority: { type: 'string', enum: ['high', 'normal', 'low'] },
      base: str('Branch to start from (default main)'), model: str('Optional exact model id to prefer'), dependsOn: { type: 'array', items: { type: 'string' } },
      paths: { type: 'array', items: { type: 'string' }, description: 'Extra sparse-checkout paths the task needs from files/ or assets/arcade/ports/ (those are skipped by default to keep worktrees small), e.g. "/files/games/hextris/"' },
      start: { type: 'boolean', description: 'Start the worker now (default true)' } } } },
  { name: 'orch_list', description: 'List tasks (optionally by status: queued, running, waiting, review, done, failed, cancelled).', inputSchema: { type: 'object', properties: { status: str('Filter') } } },
  { name: 'orch_task', description: 'Task detail: summary, diff stat, attempts, tokens and the last log lines.', inputSchema: { type: 'object', required: ['id'], properties: { id: str('Task id'), lines: { type: 'number' } } } },
  { name: 'orch_start', description: 'Start the background worker (and optionally the dashboard).', inputSchema: { type: 'object', properties: { dashboard: { type: 'boolean' } } } },
  { name: 'orch_cancel', description: 'Cancel a task.', inputSchema: { type: 'object', required: ['id'], properties: { id: str('Task id') } } },
  { name: 'orch_merge', description: 'After review, merge a task branch into a local branch (no push) and remove its worktree.', inputSchema: { type: 'object', required: ['id'], properties: { id: str('Task id'), target: str('Target branch (default: task base)') } } },
  { name: 'orch_catalog', description: 'Script-based (no AI) game catalog processing: classify every entry of a stash export by redistribution permission and write review files.', inputSchema: { type: 'object', required: ['input'], properties: { input: str('Path to stash_entries.json'), outDir: str('Output folder') } } },
];

async function status() {
  const [usage, models] = await Promise.all([getUsage(), getModels()]);
  const s = read();
  const counts = {};
  for (const t of s.tasks) counts[t.status] = (counts[t.status] || 0) + 1;
  return { usage: { source: usage.source, peak: usage.peak, limited: usage.limited, rolling: usage.rolling, weekly: usage.weekly, monthly: usage.monthly, note: usage.note },
    allowedTiers: allowedTiers(usage), defaultModel: models.tiers.efficient[0], worker: s.worker, counts,
    review: s.tasks.filter(t => t.status === 'review').map(t => ({ id: t.id, title: t.title, commits: t.commits, tokens: t.tokens })) };
}

async function call(name, a = {}) {
  switch (name) {
    case 'orch_status': return status();
    case 'orch_models': return a.refresh ? discover() : getModels();
    case 'orch_usage': return getUsage({ fresh: true });
    case 'orch_enqueue': { const t = tasks.enqueue(a); const w = a.start === false ? null : startWorker(); return { task: t.id, status: t.status, worker: w }; }
    case 'orch_list': return tasks.list({ status: a.status });
    case 'orch_task': { const t = tasks.get(a.id); if (!t) throw new Error('no task ' + a.id); const { prompt, ...rest } = t; return { ...rest, prompt: prompt.slice(0, 400), log: tasks.tail(a.id, a.lines || 15) }; }
    case 'orch_start': return { worker: startWorker(), dashboard: a.dashboard ? startDashboard() : null };
    case 'orch_cancel': return tasks.cancel(a.id);
    case 'orch_merge': { const t = tasks.get(a.id); if (t?.status !== 'review') throw new Error('task is not in review'); const r = await mergeTask(t, a.target || t.base); tasks.setTask(t.id, { status: 'done', mergedAt: Date.now() }); await removeWorktree(t); return { merged: r }; }
    case 'orch_catalog': return runCatalog(a.input, a.outDir);
    default: throw new Error('unknown tool ' + name);
  }
}

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notification
  try {
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'ag-orchestrator', version: '1.0.0' } } });
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    if (method === 'tools/call') {
      try { const r = await call(params.name, params.arguments || {}); return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(r, null, 1) }] } }); }
      catch (e) { return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: String(e.message || e) }] } }); }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
  } catch (e) { send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } }); }
});
