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
- The 1M-context and fast-mode price premiums are not in the price table, so sessions that used them are priced at standard rates. The Anthropic billing page is the authority.
- It has been checked on one person's logs and the made-up ones. **Looking for a first tester:** [TESTING.md](TESTING.md) is three steps, and you send back counts only.

It reads every transcript changed since the month began, so it is slow if your logs are very large.

## The dashboard that used to be here

Until version 0.2.0 this repo also had a web dashboard of cost, time and cache use, with written insights. It was removed so that the repo answers one question. The last commit that has it is [`bdaa38c`](https://github.com/wan-huiyan/token-torch/tree/bdaa38c5d8d542b1d78f5e905b6720b72d714bfc):

```bash
git clone https://github.com/wan-huiyan/token-torch token-torch-dashboard
cd token-torch-dashboard && git checkout bdaa38c5d8d542b1d78f5e905b6720b72d714bfc
```

Its README at that commit says how to run it. It is not maintained.

## License

MIT, see [LICENSE](LICENSE). The bundled price table comes from [LiteLLM](https://github.com/BerriAI/litellm); its notice is in [litellm-prices.provenance.md](scripts/lib/litellm-prices.provenance.md).
