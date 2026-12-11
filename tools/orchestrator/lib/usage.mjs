// Go allowance tracking. Prefers OpenCode's real meters; falls back to a local token estimate.
import { api } from './oc.mjs';
import { readLedger, loadConfig, update, read } from './state.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOUR = 3600e3;

function localEstimate(cfg) {
  const now = Date.now();
  const e = cfg.localEstimate;
  const goTokens = (since) => readLedger(since)
    .filter(x => x.provider === 'opencode-go')
    .reduce((a, x) => a + (x.tokens || 0), 0);
  const startOfMonth = new Date(); startOfMonth.setDate(1); startOfMonth.setHours(0, 0, 0, 0);
  const meter = (used, limit, resetsAt) => ({ percent: Math.min(100, Math.round(used / limit * 1000) / 10), limited: used >= limit, used, limit, resetsAt });
  return {
    source: 'local-estimate',
    note: 'OpenCode is not signed in to an OpenCode Console workspace, so these are estimates from tokens this orchestrator used. Sign in with `opencode auth login` (OpenCode Console) for real numbers.',
    rolling: meter(goTokens(now - e.rollingHours * HOUR), e.tokens5h, null),
    weekly: meter(goTokens(now - 7 * 24 * HOUR), e.tokensWeek, null),
    monthly: meter(goTokens(startOfMonth.getTime()), e.tokensMonth, null),
    budgets: [],
  };
}

// Real Go meters from OpenCode (GET /inference/go/v1/usage) with the Go key OpenCode already stores.
// The key is read at call time and only sent to opencode.ai; it is never logged or saved.
async function goMeters() {
  const dataDir = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const key = JSON.parse(fs.readFileSync(path.join(dataDir, 'opencode', 'auth.json'), 'utf8'))['opencode-go']?.key;
  if (!key) throw new Error('no OpenCode Go key stored (run `opencode auth login`, choose OpenCode Go)');
  const r = await fetch('https://opencode.ai/inference/go/v1/usage', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Go usage endpoint returned HTTP ${r.status}`);
  const u = (await r.json()).usage;
  const meter = (m) => ({ percent: m.percent, limited: m.status !== 'ok', status: m.status, resetsAt: m.resetsAt });
  return { source: 'opencode-go', rolling: meter(u.rolling), weekly: meter(u.weekly), monthly: meter(u.monthly), budgets: [] };
}

export async function getUsage({ fresh = false } = {}) {
  const cached = read().usage;
  if (!fresh && cached && Date.now() - cached.checkedAt < 60e3) return cached;
  const cfg = loadConfig();
  let usage;
  try {
    usage = await goMeters();
  } catch (goErr) { try {
    const r = await api('GET', '/api/experimental/usage/limits');
    if (r.data?.go) {
      usage = { source: 'opencode', workspace: r.data.workspace?.name, usageURL: r.data.workspace?.usageURL,
        rolling: r.data.go.rolling, weekly: r.data.go.weekly, monthly: r.data.go.monthly, budgets: r.data.budgets || [] };
    } else usage = localEstimate(cfg);
  } catch (err) {
    usage = { ...localEstimate(cfg), error: String(goErr.message || goErr) + '; ' + String(err.message || err) };
  } }
  usage.checkedAt = Date.now();
  usage.peak = Math.max(usage.rolling?.percent ?? 0, usage.weekly?.percent ?? 0, usage.monthly?.percent ?? 0);
  usage.limited = Boolean(usage.rolling?.limited || usage.weekly?.limited || usage.monthly?.limited);
  update(s => { s.usage = usage; });
  return usage;
}

// Which tiers are allowed right now, given the allowance.
export function allowedTiers(usage, cfg = loadConfig()) {
  const g = cfg.guard, p = usage?.peak ?? 0;
  if (usage?.limited || p >= g.goMax) return ['free'];
  if (p >= g.standardMax) return ['free', 'efficient'];
  if (p >= g.premiumMax) return ['free', 'efficient', 'standard'];
  return ['free', 'efficient', 'standard', 'premium'];
}
