# cc-flashback

Your last 12 months with Claude Code, Wrapped-style. Built on your machine; nothing is uploaded.

```
npx cc-flashback
```

![cc-flashback summary](docs/demo-summary.png)

It finds every Claude Code folder on the computer, works out your year, writes one HTML file
to your temp folder and opens it. Click any tile for its story card, or press **▶ play all**.
Every card has **⤓ save image** for sharing.

## What it reads

- `~/.claude`, any `~/.claude-*` folder (one per account) and `$CLAUDE_CONFIG_DIR`
- On Windows, the `~/.claude` of every WSL distro; inside WSL, the Windows side
- Session logs, `history.jsonl`, `stats-cache.json` and Claude Code's CLI cache logs

Claude Code deletes session logs after 30 days by default. cc-flashback rebuilds what it can from
the prompt history and cache logs, and tells you how to keep everything:
add `"cleanupPeriodDays": 3650` to `~/.claude/settings.json`.

## How the numbers are worked out

- **Hours:** time between activity in a session, with any gap over 30 minutes counted as 30.
- **API value:** an estimate at Anthropic's API list prices, per model, including cache
  reads and writes. Each API reply is counted once. On a subscription you didn't pay this.
- **Recovered months** have prompts and times but no tools or tokens.
- **Personality:** the first of eight rules that matches (Night Owl, Marathoner, Conductor,
  Shell Wizard, Streak Keeper, Polyglot, Sprinter, Builder).

## Privacy

- No network requests. The page carries a Content-Security-Policy that blocks them, and it allows
  only the page's own script (by hash), so nothing injected could run.
- The page holds totals only: no prompt text, file paths, file names or account details. File types
  and model ids it doesn't recognise show as "other", because they can contain names.
- The page is written to a new private folder in your temp directory (readable only by you).
- Project names (the last folder name) appear on the page. On saved images they're
  replaced with "project 1…5" unless you tick **names on images**.

## Options

```
npx cc-flashback --demo          fictional data, for a look first
npx cc-flashback --out file.html write somewhere else
npx cc-flashback --no-open       don't open the browser
npx cc-flashback --json          print the stats as JSON
```

Node 18.3 or newer. Not affiliated with Anthropic or Spotify. MIT license.
