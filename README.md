<h1 align="center"><img src="docs/readme/banner.svg" width="100%" alt="Token Torch"/></h1>

<p align="center">
  <img src="docs/readme/how-it-works.svg" width="720" alt="A small film. A robot, Claude, works through November: coins leave a purse and seven parcels of work pile up while the sun sleeps behind a hill. The purse is empty and the robot has no idea what the money paid for. The sun rises, the command pnpm shipped runs, and its light falls on four merged pull requests, one by one: 5, 3, 2 and 1 dollars. The rest is listed too: 3.50 dollars on pull requests with no merge seen and 3.50 dollars on sessions with no pull request. Last, a bar for the month: 11 of 18 dollars went to merged pull requests."/>
  <br/><sub>A drawn story. The amounts are what the command prints for <a href="#what-it-prints">the made-up logs below</a>, at list prices.</sub>
</p>

<p align="center">
  <a href="https://github.com/wan-huiyan/token-torch/releases"><img src="https://img.shields.io/github/v/release/wan-huiyan/token-torch" alt="GitHub release"/></a>
  <a href="https://github.com/wan-huiyan/token-torch/actions/workflows/test.yml"><img src="https://github.com/wan-huiyan/token-torch/actions/workflows/test.yml/badge.svg" alt="tests"/></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/wan-huiyan/token-torch" alt="license"/></a>
  <a href="https://github.com/wan-huiyan/token-torch/commits"><img src="https://img.shields.io/github/last-commit/wan-huiyan/token-torch" alt="last commit"/></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-20+-5fa04e" alt="Node 20 or newer"/></a>
</p>

> **What did this month's Claude Code spend ship?** One command reads the session logs already on your computer and shows what each merged pull request cost.

## Run it

```bash
git clone https://github.com/wan-huiyan/token-torch && cd token-torch
pnpm install
pnpm shipped
```

Needs Node 20 or newer and pnpm. Nothing is uploaded and nothing is written.

<img src="docs/readme/toy-train.svg" width="100%" alt=""/>

## What it prints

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

<img src="docs/readme/toy-train.svg" width="100%" alt=""/>

## How it counts

- **Logs:** `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`). `--logs DIR` reads another folder, `--month 2026-11` picks a month, `--top 40` lists more pull requests.
- **Cost:** each reply counted once, subagents included, at list prices per model family (`scripts/lib/pricing.ts`). A model name it does not know is priced as Opus, and the report says so. If you are on a Pro or Max plan this is not what you pay.
- **Which pull request:** a session belongs to a pull request if Claude Code recorded a link to it, or the session created or merged it. A session with several splits its spend equally.
- **Month:** only spend inside the chosen month is counted. A pull request worked on across two months shows part of its cost here, and its merge may have happened after the month ended.
- **Merged:** the log shows output saying it merged, a `gh pr merge` with no error in its output, or the pull request's merge commit in `git` output.

## What it can get wrong

- A pull request merged on the website, with no later trace in your logs, is listed under "No merge seen".
- The last two "merged" signs are inferences, so it can call a pull request merged when it was not.
- A session's whole spend goes to its pull requests, including unrelated work done in the same session.
- A session that only reviewed or pushed to a pull request, with no recorded link, counts as "no pull request".
- The prices were checked on 29 May 2026 and have not been refreshed since 1 June 2026. There is one set per model family (Opus, Sonnet, Haiku). A model that costs more or less than its family is priced wrong.
- One-hour cache writes are priced at the five-minute rate, so the estimate runs low where they are used.
- The 1M-context and fast-mode price premiums are not in the price table, so sessions that used them are priced at standard rates. The Anthropic billing page is the authority.
- It has been checked on one person's logs and the made-up ones. **Looking for a first tester:** [TESTING.md](TESTING.md) is three steps, and you send back counts only.

It reads every transcript changed since the month began, so it is slow if your logs are very large.

<img src="docs/readme/toy-train.svg" width="100%" alt=""/>

## The dashboard that used to be here

Until version 0.2.0 this repo also had a web dashboard of cost, time and cache use, with written insights. It was removed so that the repo answers one question. The last commit that has it is [`bdaa38c`](https://github.com/wan-huiyan/token-torch/tree/bdaa38c5d8d542b1d78f5e905b6720b72d714bfc). It is not maintained.

<details><summary>How to get it back</summary>

```bash
git clone https://github.com/wan-huiyan/token-torch token-torch-dashboard
cd token-torch-dashboard && git checkout bdaa38c5d8d542b1d78f5e905b6720b72d714bfc
```

Its README at that commit says how to run it.

</details>

## License

MIT, see [LICENSE](LICENSE). The bundled price table comes from [LiteLLM](https://github.com/BerriAI/litellm); its notice is in [litellm-prices.provenance.md](scripts/lib/litellm-prices.provenance.md).
