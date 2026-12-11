// Isolated git worktrees, one per task, on branch orch/<taskId>.
import fs from 'node:fs';
import path from 'node:path';
import { sh } from './oc.mjs';
import { REPO, loadConfig } from './state.mjs';

const git = (args, cwd = REPO) => sh('git', args, { cwd, timeout: 120000 });

export async function ensureWorktree(task) {
  const cfg = loadConfig();
  const dir = path.join(cfg.worktreeRoot, task.id);
  const branch = `orch/${task.id}`;
  if (fs.existsSync(path.join(dir, '.git'))) return { dir, branch };
  fs.mkdirSync(cfg.worktreeRoot, { recursive: true });
  const base = task.base || cfg.defaultBase;
  const exists = (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
  // Check out without files first, then apply a sparse pattern: the repo is ~3.9 GB, mostly game
  // payloads in files/ and assets/arcade/ports/. Tasks list any of those they need in task.paths.
  const r = exists ? await git(['worktree', 'add', '--no-checkout', dir, branch]) : await git(['worktree', 'add', '--no-checkout', '-b', branch, dir, base]);
  if (r.code !== 0) throw new Error('git worktree add failed: ' + (r.stderr || r.stdout).slice(0, 400));
  const patterns = ['/*', ...(cfg.sparseExclude || []).map(p => '!' + p), ...(task.paths || [])];
  const sp = await git(['sparse-checkout', 'set', '--no-cone', ...patterns], dir);
  if (sp.code !== 0) throw new Error('sparse-checkout failed: ' + sp.stderr.slice(0, 300));
  const co = await git(['checkout', branch], dir);
  if (co.code !== 0) throw new Error('checkout failed: ' + co.stderr.slice(0, 300));
  // Per-worktree OpenCode permissions: no push, no network, nothing outside the worktree.
  fs.writeFileSync(path.join(dir, 'opencode.jsonc'), JSON.stringify({ $schema: 'https://opencode.ai/config.json', permissions: cfg.permissions }, null, 2));
  const exclude = path.join((await git(['rev-parse', '--git-path', 'info/exclude'], dir)).stdout.trim());
  const excludePath = path.isAbsolute(exclude) ? exclude : path.join(dir, exclude);
  fs.mkdirSync(path.dirname(excludePath), { recursive: true });
  const cur = fs.existsSync(excludePath) ? fs.readFileSync(excludePath, 'utf8') : '';
  if (!cur.includes('opencode.jsonc')) fs.appendFileSync(excludePath, '\nopencode.jsonc\n.orchestrator/\n');
  return { dir, branch };
}

// Commit anything the model left uncommitted, then summarise the branch.
export async function finalize(task, dir) {
  await git(['add', '-A'], dir);
  const staged = await git(['diff', '--cached', '--quiet'], dir);
  if (staged.code !== 0) await git(['-c', 'user.name=AG Orchestrator', '-c', 'user.email=orchestrator@localhost', 'commit', '-q', '-m', `orch(${task.id}): ${task.title}`], dir);
  const base = task.base || loadConfig().defaultBase;
  const stat = await git(['diff', '--stat', `${base}...HEAD`], dir);
  const commits = await git(['rev-list', '--count', `${base}..HEAD`], dir);
  return { diffStat: stat.stdout.trim().split('\n').slice(-15).join('\n'), commits: Number(commits.stdout.trim()) || 0 };
}

export async function removeWorktree(task) {
  const dir = path.join(loadConfig().worktreeRoot, task.id);
  if (fs.existsSync(dir)) await git(['worktree', 'remove', '--force', dir]);
}

// Merge a finished task branch into a local target branch. Never pushes.
export async function mergeTask(task, target) {
  const branch = `orch/${task.id}`;
  const cur = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
  const dirty = (await git(['status', '--porcelain', '--untracked-files=no'])).stdout.trim();
  if (dirty) throw new Error('Main checkout has uncommitted changes; commit or stash them first.');
  if (cur !== target) { const s = await git(['switch', target]); if (s.code) throw new Error(s.stderr); }
  const m = await git(['merge', '--no-ff', '-m', `Merge ${branch}: ${task.title}`, branch]);
  if (m.code !== 0) { await git(['merge', '--abort']); throw new Error('Merge conflict; left unmerged. ' + m.stdout.slice(0, 300)); }
  return (await git(['log', '--oneline', '-1'])).stdout.trim();
}
