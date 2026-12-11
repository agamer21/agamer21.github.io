#!/usr/bin/env node
// Local dashboard: http://127.0.0.1:<dashboardPort>/ (bound to localhost only).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { read, loadConfig, readLedger, DATA } from './lib/state.mjs';
import { getUsage, allowedTiers } from './lib/usage.mjs';
import { getModels } from './lib/models.mjs';

const port = loadConfig().dashboardPort;

async function snapshot() {
  const s = read();
  const usage = await getUsage();
  const models = await getModels();
  const day = Date.now() - 24 * 3600e3;
  const byModel = {};
  for (const e of readLedger(day)) { const m = (byModel[e.model] ||= { tokens: 0, cost: 0, steps: 0 }); m.tokens += e.tokens; m.cost += e.cost; m.steps++; }
  let catalog = null;
  try { catalog = JSON.parse(fs.readFileSync(path.join(DATA, 'catalog', 'catalog-summary.json'), 'utf8')); } catch {}
  return { now: Date.now(), usage, allowed: allowedTiers(usage), tiers: models.tiers, worker: s.worker, byModel, catalog,
    tasks: s.tasks.map(({ prompt, summary, ...t }) => ({ ...t, summary: (summary || '').slice(0, 300), attempts: t.attempts.length })).reverse() };
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AG Orchestrator</title>
<style>body{margin:0;background:#0d1117;color:#e6edf3;font:14px/1.45 system-ui,Segoe UI,sans-serif}main{max-width:1150px;margin:auto;padding:20px}h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;color:#9fb3c8}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:14px}.big{font-size:26px;font-weight:700}
.bar{height:8px;border-radius:9px;background:#30363d;overflow:hidden;margin:8px 0 4px}.bar i{display:block;height:100%;background:#3fb950}.warn i{background:#d29922}.bad i{background:#f85149}
table{width:100%;border-collapse:collapse;background:#161b22;border:1px solid #30363d;border-radius:12px;overflow:hidden}td,th{padding:8px 10px;border-bottom:1px solid #30363d;text-align:left;vertical-align:top}th{color:#9fb3c8;font-weight:600;font-size:12px}
.pill{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;background:#30363d}.running,.starting{background:#1f6feb}.review{background:#8957e5}.done{background:#238636}.failed{background:#da3633}.waiting{background:#9e6a03}
small,.muted{color:#8b949e}code{font-size:12px}</style></head><body><main><h1>AG Arcade orchestrator</h1><div class="muted" id="sub"></div>
<h2>Go allowance</h2><div class="grid" id="usage"></div><h2>Routing</h2><div class="grid" id="routing"></div>
<h2>Model usage, last 24 h</h2><table id="models"></table><h2>Tasks</h2><table id="tasks"></table><h2>Catalog</h2><div id="catalog" class="card"></div></main>
<script>
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ago=t=>t?Math.round((Date.now()-t)/60000)+' min ago':'';
function meter(name,m){if(!m)return'';const p=m.percent??0,c=p>=88?'bad':p>=60?'warn':'';return '<div class="card"><div class="muted">'+name+'</div><div class="big">'+p+'%</div><div class="bar '+c+'"><i style="width:'+p+'%"></i></div><small>'+(m.limited?'LIMITED · ':'')+(m.resetsAt?'resets '+new Date(m.resetsAt).toLocaleString():(m.used!=null?m.used.toLocaleString()+' / '+m.limit.toLocaleString()+' tokens':''))+'</small></div>'}
async function load(){const d=await (await fetch('/api/state')).json();const u=d.usage;
sub.textContent='Allowance source: '+(u.source==='opencode'?'OpenCode Console (real)':'local estimate')+' · worker '+(d.worker?'running (pid '+d.worker.pid+')':'stopped')+' · updated '+new Date().toLocaleTimeString();
usage.innerHTML=meter('Rolling 5-hour',u.rolling)+meter('Weekly',u.weekly)+meter('Monthly',u.monthly)+(u.note?'<div class="card"><small>'+esc(u.note)+'</small></div>':'');
routing.innerHTML=Object.entries(d.tiers).map(([t,ms])=>'<div class="card"><div class="muted">'+t+(d.allowed.includes(t)?' · allowed':' · blocked')+'</div>'+ms.map(m=>'<div><code>'+esc(m)+'</code></div>').join('')+'</div>').join('');
const bm=Object.entries(d.byModel);models.innerHTML='<tr><th>Model</th><th>Steps</th><th>Tokens</th><th>Cost</th></tr>'+(bm.length?bm.map(([m,v])=>'<tr><td><code>'+esc(m)+'</code></td><td>'+v.steps+'</td><td>'+v.tokens.toLocaleString()+'</td><td>$'+v.cost.toFixed(4)+'</td></tr>').join(''):'<tr><td colspan=4 class="muted">No delegated work yet</td></tr>');
tasks.innerHTML='<tr><th>Task</th><th>Status</th><th>Model</th><th>Tokens</th><th>Result</th></tr>'+(d.tasks.length?d.tasks.map(t=>'<tr><td><b>'+t.id+'</b> '+esc(t.title)+'<br><small>'+esc(t.difficulty)+' · '+ago(t.createdAt)+'</small></td><td><span class="pill '+t.status+'">'+t.status+'</span></td><td><code>'+esc(t.model||'')+'</code><br><small>'+esc(t.tier||'')+'</small></td><td>'+(t.tokens||0).toLocaleString()+'</td><td><small>'+esc(t.error||t.reason||t.summary||'')+'</small></td></tr>').join(''):'<tr><td colspan=5 class="muted">No tasks</td></tr>');
const c=d.catalog;catalog.innerHTML=c?'<b>'+c.total+'</b> entries · '+Object.entries(c.counts).map(([k,v])=>k+': '+v).join(' · ')+'<br><small>'+esc(c.at)+'</small>':'<span class="muted">Not processed yet</span>'}
load();setInterval(load,5000);</script></body></html>`;

http.createServer(async (req, res) => {
  try {
    if (req.url === '/api/state') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(await snapshot())); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE);
  } catch (e) { res.writeHead(500); res.end(String(e.message || e)); }
}).listen(port, '127.0.0.1', () => console.log(`dashboard http://127.0.0.1:${port}/`));
