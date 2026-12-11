// Model discovery and routing.
import { listModels, ollamaModels } from './oc.mjs';
import { loadConfig, read, update } from './state.mjs';
import { allowedTiers } from './usage.mjs';

const TIER_ORDER = ['free', 'efficient', 'standard', 'premium'];

// A model counts as free only if its own name says so (or it runs locally).
// Paid pay-as-you-go models (opencode/* without -free) are never used: no extra paid usage.
export function isFree(id) {
  return id.startsWith('ollama/') || /-free$/.test(id) || /-free#/.test(id);
}
export function providerOf(id) { return id.split('/')[0]; }

export async function discover() {
  const cfg = loadConfig();
  const all = [...await listModels(), ...await ollamaModels()];
  const available = all.filter(id => cfg.allowedProviders.includes(providerOf(id)))
    // Zen pay-per-use models are excluded unless free; Go models are covered by the subscription.
    .filter(id => providerOf(id) !== 'opencode' || isFree(id));
  const tiers = {};
  for (const t of TIER_ORDER) tiers[t] = (cfg.tiers[t] || []).filter(m => available.includes(m));
  // Local models are the last free fallback.
  tiers.free.push(...available.filter(m => m.startsWith('ollama/') && !tiers.free.includes(m)));
  const configured = new Set(Object.values(cfg.tiers).flat());
  const models = { discoveredAt: Date.now(), available, tiers,
    unassigned: available.filter(m => !configured.has(m) && !m.startsWith('ollama/')),
    missing: [...configured].filter(m => !available.includes(m)) };
  update(s => { s.models = models; });
  return models;
}

export async function getModels() {
  const m = read().models;
  if (m && Date.now() - m.discoveredAt < 6 * 3600e3) return m;
  return discover();
}

function coolingDown(model, state) {
  const until = state.cooldowns[model] || state.cooldowns[providerOf(model)];
  return until && until > Date.now();
}

// Pick a model: start at the tier the difficulty asks for, never above what the
// allowance permits, and fall down to cheaper tiers (ending at free) if needed.
export function pickModel({ difficulty = 'normal', exclude = [], forceModel }, models, usage) {
  const cfg = loadConfig();
  const state = read();
  const allowed = allowedTiers(usage, cfg);
  if (forceModel) {
    const tier = TIER_ORDER.find(t => models.tiers[t]?.includes(forceModel));
    if (tier && allowed.includes(tier) && !coolingDown(forceModel, state)) return { model: forceModel, tier };
  }
  const wanted = cfg.difficultyTier[difficulty] || 'efficient';
  let start = TIER_ORDER.indexOf(wanted);
  while (start > 0 && !allowed.includes(TIER_ORDER[start])) start--;
  for (let i = start; i >= 0; i--) {
    const tier = TIER_ORDER[i];
    for (const m of models.tiers[tier] || []) {
      if (!exclude.includes(m) && !coolingDown(m, state)) return { model: m, tier };
    }
  }
  return null;
}

export function coolDown(modelOrProvider, minutes) {
  update(s => { s.cooldowns[modelOrProvider] = Date.now() + minutes * 60e3; });
}
