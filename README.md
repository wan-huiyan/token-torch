# Token Torch

**What did this month's Claude Code spend ship?** One command reads the session logs already on your computer and shows what each merged pull request cost.

```bash
git clone https://github.com/wan-huiyan/token-torch && cd token-torch
pnpm install
pnpm shipped
```

Needs Node 20 or newer and pnpm. Nothing is uploaded and nothing is written.

This is the output on the **made-up** logs in [examples/shipped-logs](examples/shipped-logs). Every name and number in it is synthetic. A test checks the command against these totals, worked out by hand:

```bash
TZ=UTC pnpm shipped --logs examples/shipped-logs --month 2026-11
```

```
Claude Code spend that shipped, 2026-11 (local time)
An estimate at list prices. On a Pro or Max plan you do not pay this per token.

4 merged pull requests: $2.75 each

  Merged (the log shows the merge)                   spend  sessions
    example-org/shop-api#12                          $5.00         1
    example-org/shop-api#16                          $3.00         1
    example-org/shop-api#13                          $2.00         1
    example-org/shop-api#15                          $1.00         1

  No merge seen (maybe merged elsewhere)             spend  sessions
    example-org/shop-api#14                          $2.00         1
    example-org/web#12                               $1.50         1

  Merged pull requests                              $11.00
  No merge seen                                      $3.50
  Sessions with no pull request                      $3.50
  Month total (7 sessions)                          $18.00
```

### How it counts

- **Logs:** `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`). `--logs DIR` reads another folder, `--month 2026-11` picks a month, `--top 40` lists more pull requests.
- **Cost:** each reply counted once, subagents included, at list prices per model family (`scripts/lib/pricing.ts`). If you are on a Pro or Max plan this is not what you pay.
- **Which pull request:** a session belongs to a pull request if Claude Code recorded a link to it, or the session created or merged it. A session with several splits its spend equally.
- **Month:** only spend inside the chosen month is counted. A pull request worked on across two months shows part of its cost here, and its merge may have happened after the month ended.
- **Merged:** the log shows output saying it merged, a `gh pr merge` with no error in its output, or the pull request's merge commit in `git` output.

### What it can get wrong

- A pull request merged on the website, with no later trace in your logs, is listed under "No merge seen".
- The last two "merged" signs are inferences, so it can call a pull request merged when it was not.
- A session's whole spend goes to its pull requests, including unrelated work done in the same session.
- A session that only reviewed or pushed to a pull request, with no recorded link, counts as "no pull request".
- One-hour cache writes are priced at the five-minute rate, so the estimate runs low where they are used.
- It has been checked on one person's logs and the made-up ones. If you run it on yours, please [open an issue](https://github.com/wan-huiyan/token-torch/issues) saying whether the merged list is right.

It reads every transcript changed since the month began, so with many gigabytes of logs allow a minute or more.

## The dashboard

The same logs also drive a dashboard of cost, time and cache use, served as a static page. All cost figures are estimates, and it labels them as such.

```bash
pnpm generate    # reads ~/.claude/projects, writes public/data/ (gitignored)
pnpm build && pnpm preview   # build and serve the dashboard
```

Its "what shipped" view counts a pull request as merged as soon as a merge command appears in the log, so it can disagree with `pnpm shipped`.

Project-name grouping is configurable via a gitignored `scripts/lib/projects.local.json`
(see `scripts/lib/projects.ts` for the format) so your real project names never enter
version control.

The shipped fixtures under `src/fixtures/` are **illustrative sample data**, not real
usage — they're only the fallback the UI renders before you run `pnpm generate`.

## Pricing limitations

Costs are recomputed from raw-transcript token counts at per-model list rates
(see `scripts/lib/pricing.ts`) — always an **estimate**; the Anthropic billing
dashboard is authoritative. Known unmodeled cases: the **1M-context-window
premium** and the **fast-mode premium** are not in the rate table, so sessions
that used them are priced at standard rates. As a mitigation, any session whose
per-turn context peaked above the standard **200k window** carries a
`pricing_note` caveat (on both the session row and the detail page data) stating
that its cost may be an underestimate — the flag is data-derived, never guessed.

## Ecosystem

Sibling projects by the same author that Token Torch pairs with:

- [context-police](https://github.com/wan-huiyan/context-police) — audits the always-injected skill/plugin catalog; **already integrated**: Token Torch reads its snapshots for the Catalog Savings panel (`catalogSnapshot.ts` / `catalogSavings.ts`).
- [memory-hygiene](https://github.com/wan-huiyan/memory-hygiene) — keeps agent memory files lean and current so stale notes don't pollute context.
- [session-handoff](https://github.com/wan-huiyan/session-handoff) — structured handoff notes for continuing work across Claude Code sessions.
- [claude-ecosystem-hygiene](https://github.com/wan-huiyan/claude-ecosystem-hygiene) — the plugin-marketplace bundle packaging these hygiene tools together.

## ✨ Generate AI insights with your own agent (no API key)

Token Torch's "insights" note can be written by **the coding agent you're already in** —
Claude Code, Codex, Cursor, or any agent — so you don't need an Anthropic API key.

1. Run `pnpm generate`. It writes `insights-request.md` (a paste-ready prompt: your real
   aggregates + strict no-fabrication rules + where to save the result).
2. Hand `insights-request.md` to your agent — paste its contents, or (Claude Code) run the
   bundled `token-torch-insights` skill. The agent writes a short note to `insights.local.md`.
3. Run `pnpm generate` again. Token Torch **re-validates every number server-side** and bakes
   the note in, tagged "written by your agent". Any figure not in your data is rejected and it
   falls back to the built-in template — so a wrong number can never ship.

> Re-run your agent if your usage data changed between steps — the validator checks the note
> against the *current* aggregates and will discard a stale figure.

**Codex / Cursor / other agents:** just paste `insights-request.md` and ask the agent to save
its answer to `insights.local.md`, then re-run `pnpm generate`.

**Optional API-key path (power users / CI):** set `ANTHROPIC_API_KEY` and `pnpm generate` will
write the note itself via the Claude API (same no-fabrication gate). An invalid key simply falls
back to the template — it never crashes generate. `insights.local.md` (if present **and valid**)
takes precedence over the API path; an invalid local file falls back to the API path (then template).

## License

MIT, see [LICENSE](LICENSE). The bundled price table comes from [LiteLLM](https://github.com/BerriAI/litellm); its notice is in [litellm-prices.provenance.md](scripts/lib/litellm-prices.provenance.md).
