# cc-rewind — design

> **Renamed 2026-12-14:** the tool is published as **cc-flashback** (`npx cc-flashback`). npm refused `cc-rewind` as too similar to the existing package `ccrewind`. This document keeps the original name where it describes the design history.

- **Date:** 2026-12-14
- **Status:** approved in brainstorming, awaiting written-spec review
- **Owner:** Usman1Abbas (public repo `Usman1Abbas/cc-rewind`, MIT)
- **Mockups:** `.superpowers/brainstorm/*/content/` (git-ignored): `visual-style.html` (style C chosen), `cards.html`, `summary-layout.html`, `summary-alive.html` (the approved look and motion)

## 1. Goal

`npx cc-rewind` gives any Claude Code user a Spotify-Wrapped-style recap of their last 12 months, built entirely on their own machine from every Claude Code folder it can find (several accounts, WSL included), with history that Claude Code's cleanup deleted recovered where possible. The result is a terminal-styled, animated page with a summary card and 13 detail cards, plus shareable PNGs.

## 2. Non-goals

- No upload, hosted site, share links or telemetry. The tool makes no network requests.
- No per-account breakdown, `--account` filter or `--dir` flag. Extra folders are reached through `CLAUDE_CONFIG_DIR`.
- No calendar-year mode. The window is always the last 12 months.
- No local server, no React and no build step.
- It never edits the user's Claude settings and never writes into Claude folders.
- No import of non-Claude tools (e.g. Copilot chats); sessions whose `version` is `copilot` are skipped.

## 3. Experience

1. The user runs `npx cc-rewind`. The terminal prints the boot log: folders found (each as it finishes reading), sessions read, history recovered, duplicates dropped, and any warnings.
2. It writes `cc-rewind-YYYY-MM-DD.html` into a new private folder in the OS temp folder (`cc-rewind-XXXXXX`, mode 0700, file 0600; never an existing path), or to `--out`. It prints the path and opens it in the default browser, but only if it is an `.html` file.
3. The page plays the boot animation (click to skip). Then the **summary** (1200×630, landscape) assembles: a header with the date range ("Dec 2025 – Dec 2026"), `> you are THE <PERSONALITY>`, and 12 tiles.
4. Clicking a tile (or the personality line) opens that card as a 9:16 **story**:
   - ← → step between cards, and Esc or ✕ closes.
   - **▶ play all** runs every card at 3.5 s each with Spotify-style progress bars. Space pauses or resumes, and any manual step stops play-all.
5. Each story has **⤓ save image** (1080×1920 PNG) and the summary has **⤓ save summary** (1200×630 PNG).

**Style:** style C, Terminal.
- Colours: near-black background (`#0b0f0c`, radial vignette), phosphor green `#7dffa1`, white `#e9ffe9`, dim `#4a6b55`, muted `#a8cbb2`.
- Monospace system fonts: `ui-monospace, "Cascadia Code", Consolas, Menlo, monospace`.
- Scanlines and a soft glow.

**Motion**, as in `summary-alive.html`:
- a typed boot log with a progress bar
- tiles staggered in at 70 ms intervals
- numbers count up (e.g. `3,014`, `$1,342`) and words decode from random glyphs
- the personality glitches in, followed by a blinking cursor
- cards type their header, then the big value, then their body
- cards slide left or right when stepping
- hover: the label nudges, the value glows, and the hint shows `› open`
- the save button flashes `✓ saved`

Under `prefers-reduced-motion: reduce`, everything renders in its final state immediately.

## 4. Data sources

The tool reads every **Claude folder** found (§5), plus the CLI cache logs for that OS user. Everything is read as a line-by-line stream.

| Source | Path | Fields used | Gives |
|---|---|---|---|
| Session logs | `<folder>/projects/<slug>/<id>.jsonl` | `type`, `timestamp`, `sessionId`, `cwd`, `version`, `isMeta`, `message.{content,model,id,usage}` (tool names and `input.file_path` come from `content[]` `tool_use` blocks), `requestId`, `uuid` | everything |
| Subagent logs | any file named `agent-*.jsonl` under `projects/` | `message.{model,id,usage}`, `requestId` | tokens only (and so cost and model mix) |
| Prompt history | `<folder>/history.jsonl` | `display`, `timestamp` (ms), `project`, `sessionId` (missing on older lines) | prompts + times for deleted sessions |
| Stats cache | `<folder>/stats-cache.json` | `dailyActivity[{date,messageCount,sessionCount,toolCallCount}]`, `dailyModelTokens[{date,tokensByModel}]`, `modelUsage{model:{inputTokens,outputTokens,cacheReadInputTokens,cacheCreationInputTokens}}` | days and tokens with no other record |
| CLI cache logs | Windows `%LOCALAPPDATA%\claude-cli-nodejs\Cache\**`; Linux/WSL `${XDG_CACHE_HOME:-~/.cache}/claude-cli-nodejs/**`; macOS `~/Library/Caches/claude-cli-nodejs/**` (unverified) | per line `sessionId`, `timestamp`, `cwd` | session ids, times and folders for deleted sessions |

## 5. Folder discovery

A path counts as a Claude folder if it contains a `projects/` directory or a `history.jsonl` file. Candidates are checked in this order, and duplicates are removed by resolved real path:

1. `~/.claude`
2. every `~/.claude-*` directory
3. `$CLAUDE_CONFIG_DIR` (if set)
4. **On Windows:** for each distro from `wsl.exe -l -q` (UTF-16 output), `\\wsl.localhost\<distro>\home\*\.claude` and `\\wsl.localhost\<distro>\root\.claude`. The distro's CLI cache logs (`<home>/.cache/claude-cli-nodejs`) are read too. The log prints `waking wsl:<distro>…` first, because access can start the distro.
5. **Inside WSL** (detected by `WSL_DISTRO_NAME`): `/mnt/c/Users/*/.claude`, plus that user's `AppData/Local/claude-cli-nodejs/Cache`.

A folder that can't be read is listed as skipped, with the reason, and the run continues.

## 6. Merge and recovery rules

- **One record per `sessionId`** across all folders. When the same id has several log files, the one with the most `user`/`assistant` entries wins. A file whose first lines contain `rebuilt_from_logs` or `version: "rebuilt"` loses to any real log.
- **Tokens are deduplicated** across every file by `message.id + ":" + requestId` (falling back to `uuid`), so resumed and copied sessions never double-count. This is essential: Claude Code writes each content block of one API reply (thinking, text, each tool call) as its own line with the same `usage`. On one real 2026 history, counting every line gave about 2.2 times the tokens of counting each reply once.
- **Recovered sessions:** a `sessionId` that appears in `history.jsonl` or the cache logs but has no log file becomes a recovered session. Its timestamps come from both sources, its prompts from history, and its folder from history `project`, then cache `cwd`.
  - It is dropped as "opened, never used" if it appears only in the cache logs and spans under 60 s, or if every prompt it has is a slash command, `exit`, `quit` or empty. This filter was calibrated on 2026-12-13: used sessions pass 91/97, unused ones 2/171.
  - It counts toward sessions, prompts, hours, active days, streaks, busiest hour and day, and projects. It never counts toward tools, models, tokens, cost, languages or fun counters.
- **History lines without a `sessionId`** count as prompts (and toward active days and busiest hour/day) only on days that have no session-log or recovered-session data.
- **Stats-cache precedence:** on a day with any session-log or recovered data, stats-cache is ignored.
  - Otherwise `dailyActivity.sessionCount` adds sessions and the day counts as active. `messageCount` is not prompts and is not used.
  - Tokens come from `dailyModelTokens`, split into input/output/cache using that model's ratios in `modelUsage`. The resulting cost is marked as an estimate.

## 7. Window, time and definitions

- **Window:** from today minus 12 months plus 1 day, to today, in the machine's local time zone. Only activity whose timestamp falls inside it counts.
- **Prompt:** a `user` entry that is not `isMeta`, whose content is a string or contains a `text` block, and that has no `tool_result` block. Excluded: text starting with `<local-command-` and text starting with `[Request interrupted by user`; the latter counts as a "stopped" event. Slash commands (`<command-name>`) do count.
- **Session duration:** sort the session's `user`/`assistant` timestamps (recovered: all known timestamps) and sum the gaps between consecutive timestamps that are both inside the window, **each gap capped at 30 min**.
- **Tool-result lines are skipped before parsing.** A line containing `"type":"tool_result"` but not `"type":"assistant"` is never parsed. These lines are 69% of log bytes and feed no card. Each sits between a tool call and the next reply, so durations barely change. The check can't drop an assistant reply. On a large real history this plus reading 8 files at a time cut a run from 3 min 38 s to about 1 min 30 s.
- **Counted session:** a session-log session with at least one prompt in the window, or a recovered session (that survived the "never used" filter) with at least one timestamp in the window. Stats-cache `sessionCount` adds to the total only (§6).
- **Active day:** a local date with any prompt, session-log entry, recovered-session timestamp, history line, or (on days without those) a stats-cache `dailyActivity` row. Days active, the heatmap and streaks all use this one set.
- **Project:** the last segment of the session's first `cwd`. Names are merged case-insensitively, keeping the first spelling seen. A `cwd` equal to the home folder shows as `~`, and so does a last segment equal to the OS user name (`/home2/jdoe`, `D:\jdoe`). `OneDrive - <Employer>` shows as `OneDrive`.

## 8. Cards

The summary shows the first 12 cards as tiles; the personality opens from the header line.

| # | Card | Tile value / sub | Story body |
|---|---|---|---|
| 1 | Hours with Claude | `195h` / "≈ 8 days" | bar, day-equivalent, "a gap over 30 min counts as 30 min" |
| 2 | Sessions | sessions / prompts | sessions, prompts, prompts per session |
| 3 | Top project | name / hours · sessions | top 5 by hours |
| 4 | Top tool | name / calls | top 5 by calls with bars. `mcp__<server>__*` is grouped as `mcp:<server>` |
| 5 | Top model | e.g. `Opus 5.5` / % of tokens | share of tokens per model. Names parsed from `claude-<family>-<maj>-<min>`, older `claude-<maj>-<min>-<family>-<date>` forms, matched anywhere in the id (so Bedrock ids parse), else just the family name, else `other`. A raw id is never shown: ARNs and gateway names can hold account ids or emails. `<synthetic>` is skipped |
| 6 | API value | `$N` / tokens | total tokens by type, "estimate at API list prices", "N days without token data" when recovered |
| 7 | Busiest hour | `HH:00` / weekday | 24-hour sparkline of prompts, peak hour and weekday, share of prompts 10pm–5am |
| 8 | Days active | count / "last 12 months" | heatmap, one cell per day, shade 0 for none, 1–4 by quartiles of prompts on active days (an active day with no prompt record, e.g. stats-cache only, is shade 1) |
| 9 | Longest streak | days / current | longest, current (counts if active today, else from yesterday, else 0), total active days |
| 10 | Busiest day | date / prompts | that date + prompts, longest session duration |
| 11 | Top language | name / % of edits | top 5. Source is `file_path` / `notebook_path` from `Edit`, `MultiEdit`, `Write`, `NotebookEdit`, mapped by a small extension table (`.ts/.tsx`→TypeScript, …); an unknown extension shows as `other` (it can be a piece of a file name), and `Dockerfile`/`Makefile` by name |
| 12 | Agents spawned | count / "stopped Claude N×" | agents (`Task` or `Agent` tool uses), times stopped, "please" and "thanks"/"thank you" counts (whole words, any case) |
| 13 | Personality | `THE <NAME>` | the reason line + "also qualified: …" |

**Personality** (first match wins):

| Name | Rule |
|---|---|
| Night Owl | ≥ 40% of prompts between 22:00 and 04:59 |
| Marathoner | average session ≥ 3 h |
| Conductor | `Task`/`Agent` is in the top 3 tools |
| Shell Wizard | `Bash` + `PowerShell` ≥ 50% of tool calls |
| Streak Keeper | longest streak ≥ 21 days |
| Polyglot | ≥ 4 languages, each ≥ 10% of edits |
| Sprinter | average session < 20 min and ≥ 50 sessions |
| Builder | default |

**API value:**
- Cost = Σ per model of input × price_in + output × price_out + cache_write × price_write + cache_read × price_read.
- Cache writes use `usage.cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens` when present (5-minute and 1-hour write prices), else `cache_creation_input_tokens` at the 5-minute price.
- Prices live in `src/prices.js`, re-checked on each release. The model id is normalised by dropping `claude-` and any `-YYYYMMDD` suffix. Table as of **2026-12-14**, from `platform.claude.com/docs/en/about-claude/pricing.md`, in $ per million tokens:

| Model | Input | 5m write | 1h write | Cache read | Output |
|---|---|---|---|---|---|
| fable-5-2, mythos-5-2 | 8 | 10 | 16 | 0.20 | 40 |
| fable-5-1, mythos-5-1 | 10 | 12.50 | 20 | 0.25 | 50 |
| fable-5, mythos-5 | 10 | 12.50 | 20 | 1 | 50 |
| opus-5-5 | 4 | 5 | 8 | 0.20 | 20 |
| opus-5, opus-4-8, opus-4-7, opus-4-6, opus-4-5 | 5 | 6.25 | 10 | 0.50 | 25 |
| opus-4-1, opus-4 | 15 | 18.75 | 30 | 1.50 | 75 |
| sonnet-5-5 | 2 | 2.50 | 4 | 0.10 | 10 |
| sonnet-5 | 2 | 2.50 | 4 | 0.20 | 10 |
| sonnet-4-6, sonnet-4-5, sonnet-4 | 3 | 3.75 | 6 | 0.30 | 15 |
| haiku-5-5 (prompt ≤ 100K) | 0.10 | 0.125 | 0.20 | 0.01 | 0.50 |
| haiku-5-5 (prompt > 100K) | 0.50 | 0.625 | 1 | 0.05 | 2.50 |
| haiku-4-5 | 1 | 1.25 | 2 | 0.10 | 5 |

- Cache reads are **not** a flat 0.1× of input: Fable/Mythos 5.1–5.2 are 0.025×, Opus 5.5 and Sonnet 5.5 are 0.05×, everything else (Fable 5 included) is 0.1×. Because Claude Code traffic is mostly cache reads, this matters. On one real 2026 history, cache reads were 98% of tokens, and assuming 0.1× would have overstated the cost by 57%.
- **Haiku 5.5** is priced per reply. If input + cache writes + cache reads exceed 100,000 tokens, the whole reply uses the >100K row.
- **Fast mode** (`usage.speed == "fast"`) uses base prices of opus-5-5 $8/$40, fable-5-2 and mythos-5-2 $16/$80, and opus-5 $10/$50. That model's cache multipliers apply on top: write 1.25× / 2×, read at the model's own ratio.
- **US-only inference** (`usage.inference_geo == "us"`) on 4.6+ models multiplies every category by 1.1.
- An unknown model id is priced at its family's newest known price and its value shows `~`. An unknown family is not priced, and the card shows "N tokens unpriced". Batch and Bedrock/Vertex partner prices are out of scope, because Claude Code logs don't show them.

**Thin data:** with fewer than 3 sessions, the page still renders, and a card without enough data shows `not enough data yet`. With no Claude folder found, the CLI prints where it looked and exits with code 1 without writing a page.

**Missing-data notice:** if any recovered session or stats-cache day was used, or `cleanupPeriodDays` in a found `settings.json` is missing or ≤ 30:
- the terminal prints the fix (`add "cleanupPeriodDays": 3650 to <folder>/settings.json`)
- the page shows a dim line under the header (`⚠ N of 12 months recovered from logs · no token data for them · keep everything ›`) that opens a card explaining the fix

## 9. Page, sharing and privacy

- **One self-contained HTML file.** CSS, JS and data are inlined, and it carries a Content-Security-Policy: `default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-<hash of the page's one script>'; img-src data: blob:; base-uri 'none'; form-action 'none'`. `render.js` computes the hash after inlining the data, so no other script or inline handler can run.
- **What the embedded data may contain:** aggregates only. That means numbers, dates, tool names, model names, language names and project display names (last folder segment). It never contains prompt text, full paths, account emails or ids, or file names.
- **Accessibility:**
  - Tiles are `<button>`s.
  - The story is `role="dialog"` with a focus trap, and Esc closes it.
  - Animated values carry their final value in `aria-label`, and the scramble layer is `aria-hidden`.
  - Reduced motion is honoured.
  - Below 700 px wide, the tiles become 2 columns.
- **Share PNGs** are drawn on `<canvas>` from the data with the same palette, font stack and scanlines, then downloaded through `toBlob` and an `<a download>`. File names: `cc-rewind-summary.png`, `cc-rewind-<card>.png`.
- The **"names on images"** toggle is off by default. While it's off, the images show projects as `project 1…5` and `mcp:<server>` as `mcp`. Every image carries the footer `npx cc-rewind`.

## 10. CLI

`npx cc-rewind [--demo] [--out <file>] [--no-open] [--json] [--help] [--version]`

| Flag | Effect |
|---|---|
| `--demo` | fictional dataset; reads no folders |
| `--out <file>` | write the page here instead of the temp folder |
| `--no-open` | write the page but don't open a browser |
| `--json` | print the stats JSON to stdout; no page is written |
| `--help` | print usage |
| `--version` | print the version |

**Opening the browser:**
- Windows: `cmd /c start "" <file>`
- macOS: `open`
- Linux: `xdg-open`
- WSL: `wslview`, else `explorer.exe $(wslpath -w <file>)`

If opening fails, the path is printed and the exit code is still 0.

**Errors:**
- Bad JSON lines are skipped and counted (`skipped N bad lines`).
- An unreadable file or folder is reported and skipped.
- Only "no folders found" (exit 1) and an unwritable `--out` (exit 2) stop the run.

## 11. Code layout

Node ≥ 18, ES modules, plain JavaScript, zero runtime dependencies, no build step.

```
bin/cc-rewind.js     flags, terminal boot log, write + open
src/find.js          folder discovery (§5)
src/read.js          session + subagent logs → session records, token dedupe
src/recover.js       history.jsonl, cache logs, stats-cache → recovered sessions + day fill (§6)
src/stats.js         window, definitions, 13 cards, personality (§7–8)
src/prices.js        price table + cost
src/render.js        inline stats JSON into the template (every `<` escaped as `\u003c`)
src/demo.js          fictional dataset
web/template.html    page, motion, story cards, canvas export
test/*.test.js       node:test
test/fixtures/home/  fake home: .claude, .claude-work, a WSL-style copy, history, stats-cache, cache logs
```

## 12. Testing

Run with `node --test`, against the fixtures:
- Discovery finds `.claude`, `.claude-work` and `CLAUDE_CONFIG_DIR`, and skips an unreadable folder.
- The same session in two folders counts once. A rebuilt file loses to a real one. Tokens are deduplicated across copies.
- Tool results, `isMeta` entries, `<local-command-` text and interrupt markers are not prompts. The interrupt is counted as "stopped".
- The 30-min cap. The streak "yesterday" rule. The order of the personality rules.
- Recovery: a history-only session is recovered, a cache-only session under 60 s is dropped, a slash-command-only session is dropped, and stats-cache is ignored on a day that has logs.
- Cost arithmetic, including the 1-hour cache-write price and unknown-model `~`.
- **Privacy:** a fixture prompt contains `SECRET-PROMPT-MARKER` and the fixture paths contain `PRIVATE-PATH-MARKER`. Neither may appear in the rendered HTML or in the `--json` output.
- **No network:** no source file imports `http`, `https`, `net`, `dgram` or `tls`, or calls `fetch(`.

CI runs GitHub Actions on `windows-latest`, `macos-latest` and `ubuntu-latest` with Node 18 and 22.

## 13. Release

- The README has a GIF and screenshot from `--demo`, explains how the numbers are worked out (the 30-min cap, recovery, estimate), lists what stays private, and says "Not affiliated with Anthropic or Spotify".
- Publishing to npm is done by the owner after `npm login`. Nothing is published or pushed without the owner's go-ahead.

## 14. Open items, resolved during build

- The macOS cache-log path (§4) follows the Node `env-paths` convention but has not been seen on a real Mac; if it's absent, it's skipped.
- ~~Fill the price table~~: done 2026-12-14 (§8). Re-check the pricing page before each release.
