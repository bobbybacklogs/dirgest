<div align="center">

# dirgest

**Reads your codebase. Tells you what to build next — and hands you the prompt to build it.**

[![@dirgest/cli](https://img.shields.io/npm/v/%40dirgest%2Fcli?logo=npm&label=%40dirgest%2Fcli&color=cb3837)](https://www.npmjs.com/package/@dirgest/cli) [![@dirgest/sdk](https://img.shields.io/npm/v/%40dirgest%2Fsdk?logo=npm&label=%40dirgest%2Fsdk&color=cb3837)](https://www.npmjs.com/package/@dirgest/sdk) [![@dirgest/api](https://img.shields.io/npm/v/%40dirgest%2Fapi?logo=npm&label=%40dirgest%2Fapi&color=cb3837)](https://www.npmjs.com/package/@dirgest/api) [![node](https://img.shields.io/node/v/%40dirgest%2Fcli?logo=node.js&logoColor=white&color=5fa04e)](https://nodejs.org) [![license](https://img.shields.io/npm/l/%40dirgest%2Fcli?color=6e8cff)](LICENSE)

</div>

---

```sh
npx @dirgest/cli --suggest
```

That's it. Dirgest samples your project, works out what it actually is, and returns 4–6 feature ideas. Pick one and it prints a complete coding prompt you can paste straight into your agent.

<br>

## Why

| | |
|---|---|
| **Grounded** | Reads entry points, configs, schemas, and routes first — not a random file dump. |
| **Honest** | Ask it anything and it will tell you when your idea doesn't fit, and what does. |
| **Private** | Bounded sample only. No `.git`, no `node_modules`, no `.env`, no lockfiles, no binaries. |
| **Portable** | One engine (`@dirgest/sdk`) behind a CLI, an HTTP API, and a web UI. |

<br>

## Commands

```sh
dirgest --suggest                      # 4-6 balanced ideas
dirgest --suggest growth               # or: ux · technical · wild · ai · ai-wild · game
dirgest --suggest game                 # browser game mechanics, feel, levels, and more
dirgest --recommend                    # crawl, then top 10 ideas across every category
dirgest --recommend game               # browser game-focused recommendations
dirgest --backlog 10 --recommend game  # curate an agent-ready Markdown backlog
dirgest --backlog 5 --suggest game     # curate game suggestions (up to 6)
dirgest --backlog 5 --select 1,3 | codex exec - # send selected tasks to Codex
dirgest --recommend --count 15         # 5-20 recommendations (default 10)
dirgest --ask "add a dark mode toggle" # does this idea fit? save to remember
dirgest --review roadmap.md            # score a whole feature list
dirgest --suggest --crawl              # widen the context first
dirgest --history                      # what you've picked before
```

| Flag | Does |
|---|---|
| `-s, --suggest [mode]` | `growth` · `ux` · `technical` · `wild` · `ai` · `ai-wild` · `game`, or omit for balanced |
| `--backlog [1-20]` | Review and select ideas for a Markdown handoff in `.dirgest/backlogs/`; combine with `--suggest [mode]` or `--recommend [game]` |
| `--recommend [game]` | Use `game` for browser game-focused ideas; otherwise crawl the repo and surface 5–20 top ideas across every category (default 10; use `--count`) |
| `-a, --ask <question>` | Fit / no-fit verdict, with reasoning and a prompt or an alternative. In a real terminal, you can save the idea (or the recommended alternative) to history |
| `-r, --review <file>` | Review a `.md` / `.txt` feature list against the codebase |
| `-d, --dir <path>` | Target a different project (defaults to cwd) |
| `--crawl` | Map up to 2,000 files and sample 96 across directories |
| `--mock` | Deterministic offline output — no API key needed |
| `--history` / `--clear-history` | Read or wipe `.dirgest/history.json` (selections and exclusions) |

In a real terminal, suggestions open in an interactive browser — `↑`/`↓` or `j`/`k` to preview, `Enter` or `1`–`6` to pick, `x` to exclude, `a` for all, `q` to quit. Needs Node 26.4+; older versions fall back to a plain picker automatically.

When backlog output is piped, the handoff is written to stdout and saved to `.dirgest/backlogs/`; prompts and status go to stderr. With a terminal, choose the tasks interactively. Without one, all ideas are kept unless you pass `--select 1,3` or `--select all`.

Selections and exclusions are remembered in `.dirgest/history.json` and fed back into later prompts, so dirgest stops repeating ground you've already covered or dismissed. `--ask` offers the same save step after a good fit, or after you take the recommended alternative on a miss.

<br>

## Review a feature list

Got a roadmap doc full of ideas? Point dirgest at it.

```sh
dirgest --review roadmap.md
```

It reads one feature per line or list item, checks each against the whole crawled codebase, and splits the result:

```
Feature review: roadmap.md
4 reviewed  3 good fit  1 not a fit

✗ Not a fit (1)
   1  Ship a physical hardware dongle for offline use
      Dirgest is a Node monorepo with no hardware or firmware surface.
      Better fit: Add an offline cache so previously scanned projects…

✓ Good fits (3)

1. Export Prompts To File
Add an --export flag that writes prompts to a file
Implement an --export flag for @dirgest/cli that writes the selected prompt…
```

Misfits come with the specific reason and a better-fitting alternative. Good fits come as full coding prompts, same style as `--suggest`.

> `.txt` and `.md` only · max 64 KB · max 40 features · headings and list items are read as features, surrounding prose is ignored

<br>

## Web UI

```sh
npx @dirgest/api
```

Opens on [localhost:3940](http://localhost:3940). Drop in a project, then use the same capabilities from the browser — inspect, suggest, ask, review a list, collect saved prompts, and history.

<br>

## Configuration

`--mock` needs nothing. For real output, set any supported provider key and dirgest works out the rest.

```sh
export OPENAI_API_KEY=sk-...
dirgest --suggest
```

| Variable | Purpose |
|---|---|
| `DIRGEST_PROVIDER` | Force a ModelHitch provider |
| `DIRGEST_MODEL` | Force a model (tried first) |
| `DIRGEST_BRIDGE_URL` | Local ModelHitch bridge (default `http://127.0.0.1:3939`) |
| `DIRGEST_BRIDGE_MODEL` | Force the bridge model |
| `MODELHITCH_HOME` | ModelHitch config directory (default `~/.modelhitch`) |

<details>
<summary><b>How model selection actually works</b></summary>

<br>

Dirgest depends on `modelhitch@^2.0.0` and talks to a running ModelHitch bridge when one is healthy.

1. **Live ModelHitch bridge first.** If `http://127.0.0.1:3939` (or `DIRGEST_BRIDGE_URL`) is up, dirgest sends the request there and lets the bridge apply `~/.modelhitch/config.json` policy rotations. A direct provider key such as `AI_GATEWAY_API_KEY` does **not** skip the bridge. `DIRGEST_PROVIDER` still forces a direct provider.
2. **Honor ModelHitch rotations without a bridge.** If the bridge is down, dirgest loads `~/.modelhitch/config.json` (or `$MODELHITCH_HOME/config.json`). A `policy` (`trusted` then `fallback`) is passed into the ModelHitch client. Config `keys` go into the keystore. Without a policy, dirgest uses `autoMode: true` (ModelHitch's default gateway failover lineup).
3. **Configured provider next.** If there is no policy, dirgest scans ModelHitch's providers for a configured API-key env var (including fallbacks, and V2's private OpenAI-compatible `config` fields) and uses the first one it finds — typically `AI_GATEWAY_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GROQ_API_KEY` / etc. Config `defaultProviderId` / `defaultModel` win over that scan.
4. **Avoids rate-limited free-tier defaults.** Auto-detected OpenRouter free defaults and legacy `big-pickle` models are rewritten to sturdier defaults. Other providers keep their native default (`openai` → `gpt-4o-mini`, `vercel-ai-gateway` → `openai/gpt-5.4`, `groq` → `llama-3.3-70b-versatile`).
5. **Retry on failure.** Direct providers fail over through the loaded ModelHitch policy, or through `autoMode` lanes when no policy is configured. The bridge owns rotation for bridge requests. `DIRGEST_PROVIDER` / `DIRGEST_MODEL` pin the primary lane.

Dirgest never prints env values or API keys.

</details>

<details>
<summary><b>What dirgest reads</b></summary>

<br>

| | Default | `--crawl` |
|---|---|---|
| Files sampled | 24 | 96 |
| Files discovered | — | 2,000 |
| Sample budget | 12,000 chars | 36,000 chars |
| Project tree included | no | yes |

Max 48 KB per file. Always ignored: `.git`, `node_modules`, build and cache output, lockfiles, `.env*`, and binaries.

Files are ranked by architectural importance before sampling, so the model spends its budget on what matters:

```
0  entry points     index.js · main.ts · app.py · server.go
1  config & docs    package.json · tsconfig.json · README.md
2  schemas          schema.* · model.* · migration.*
3  routes           routes/ · handlers/ · controllers/
4  source
5  utilities        lib/ · utils/ · helpers/
6  tests
```

Dirgest also derives a project analysis — language, framework, project type, entry points, and notable dependencies — and sends that alongside the sample so the model understands the project before it reads code. Nothing is persisted except the selections and exclusions you make.

</details>

<br>

## Development

```sh
git clone https://github.com/bobbybacklogs/dirgest.git
cd dirgest && npm install && npm test
npm run dev        # API on :3940, Vite on :5173
```

| Package | |
|---|---|
| [`@dirgest/sdk`](packages/sdk) | The engine. Scanning, prompting, model fallback. |
| [`@dirgest/cli`](packages/cli) | Terminal client. |
| [`@dirgest/api`](packages/api) | Hono HTTP API, serves the web UI. |
| `@dirgest/web` | React SPA, bundled into the API package. |

> **No client implements dirgest intelligence.** Every client consumes `@dirgest/sdk`. See [ROADMAP.md](ROADMAP.md).

<br>

## License

MIT © [Bobby Backlogs](https://github.com/bobbybacklogs)
