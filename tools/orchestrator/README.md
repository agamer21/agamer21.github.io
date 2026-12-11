# AG Arcade orchestrator

Claude supervises; OpenCode Go models do delegated work. Nothing here is deployed (the Pages
workflow only publishes listed site folders).

## Pieces

| File | What it does |
| --- | --- |
| `config.json` | Model tiers, difficulty routing, allowance thresholds, worktree settings, OpenCode permissions for delegated runs |
| `lib/models.mjs` | Discovers models with `opencode models` (+ Ollama), keeps only Go and free ones, picks a model |
| `lib/usage.mjs` | Reads the real Go allowance (`/api/experimental/usage/limits`): rolling 5-hour, weekly, monthly. Falls back to a local token estimate |
| `lib/tasks.mjs` | Persistent queue, runner, resume, limit fallback, path guard |
| `lib/worktree.mjs` | One sparse git worktree per task on `orch/<id>`; merge after review (never pushes) |
| `cli.mjs` | Command line + background worker |
| `mcp.mjs` | MCP server (`.mcp.json` registers it as `ag-orchestrator`) |
| `dashboard.mjs` | http://127.0.0.1:8791/ : allowance, routing, model usage, tasks, catalog |
| `catalog/classify.mjs` | Script-only catalog triage (no AI) |

State lives in `.orchestrator/` (gitignored): `state.json`, `ledger.jsonl`, `logs/<task>.jsonl`, `catalog/`.

## Routing

- difficulty `trivial` → free, `easy`/`normal` → efficient (default `opencode-go/deepseek-v4.1-flash`), `hard` → standard, `critical` → premium.
- Allowance peak (highest of 5-hour/weekly/monthly) ≥ 60 % blocks premium, ≥ 75 % blocks standard, ≥ 88 % or any window limited → free/local only.
- A rate-limit/quota error puts that model (and Go, if it was a Go model) on a 30-minute cooldown and resumes the same OpenCode session on the next allowed model.
- Paid pay-per-use models (`opencode/*` without `-free`) are never used. `paidOverage` is `false` and nothing in this tool can change billing.

## Real allowance numbers

OpenCode only reports the Go allowance when it is signed in to an OpenCode Console workspace. Until then
the numbers are an estimate from tokens this orchestrator used against `localEstimate` in `config.json`.

## Safety

- Sessions are created through the OpenCode API pinned to the task's worktree (OpenCode otherwise maps a worktree to the main checkout).
- Per-worktree `opencode.jsonc` denies push, remote changes, gh, curl/wget, firebase, web fetch/search and paths outside the worktree.
- A task fails if any tool call uses a path outside its worktree.
- Tasks stop at `review`. Merging is a separate step; deploying stays with the supervisor.

## Commands

```
node tools/orchestrator/cli.mjs models | usage | list [status] | show <id> [lines]
node tools/orchestrator/cli.mjs add '{"title":"…","prompt":"…","difficulty":"easy","base":"main","paths":["/files/games/hextris/"]}'
node tools/orchestrator/cli.mjs start | dashboard | cancel <id> | merge <id> [target]
node tools/orchestrator/catalog/classify.mjs <stash_entries.json> [outDir]
```
