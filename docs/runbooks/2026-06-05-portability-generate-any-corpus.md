# Runbook — Run Token Torch on any `~/.claude/projects/` corpus

Token Torch reads **only** `~/.claude/projects/` — no usage-tracking corpus step required.

## Quick start
1. `pnpm install`
2. `pnpm generate`              # auto-discovers ~/.claude/projects/, writes public/data/*.json
3. `pnpm build && pnpm preview` # build (dist/ is gitignored) then serve the dashboard
   #   — or `pnpm dev` for the no-build dev server (port 5273)

A brand-new user is all `jsonl` data-tier (no `enriched` usage-tracking overlay) and still sees a
fully-populated, honestly-labelled dashboard immediately — each session row in the table view shows its data tier.

## Optional: AI insights with no API key
`pnpm generate` emits `insights-request.md`. Paste it to your own coding agent (Claude Code / Codex /
Cursor / …); it writes `insights.local.md`; re-run `pnpm generate` and the note is re-validated
server-side (no-fabrication + no-superlative gate) and baked in, tagged "written by your agent".
Both handshake files are gitignored. An `ANTHROPIC_API_KEY` is an optional power-user/CI path.

## Optional freshness
`pnpm generate` is incremental (cached) — re-run after new sessions; it only re-reads changed files.

## Verify the build
`pnpm generate:verify` asserts the cost / coverage / timing / breakdown / no-fabrication invariants and
exits non-zero on any breach. CI (`.github/workflows/test.yml`) runs `pnpm typecheck` and `pnpm test`, not
this gate, because this gate needs a real log folder. Run it by hand. It also exits with an error if no session in
your logs has an observed `/effort` setting, even when the dashboard built correctly.

## Framing caveat (read before sharing)
The dashboard and `pnpm shipped` read `~/.claude/projects/`. They have been checked only on **one person's**
logs (the transcripts that carry `message.usage`) and, for `pnpm shipped`, the made-up logs in
`examples/shipped-logs/`. Older Claude Code versions or different transcript schemas may not populate the
same fields. Validate on a second person's logs before claiming it works for everyone.
