# Looking for a first tester

`pnpm shipped` has been checked on one person's logs and on made-up ones. It would help a lot to know whether its list of merged pull requests is right on someone else's. You need Claude Code logs for a month in which you merged some pull requests, Node 20 or newer and pnpm.

## 1. Run it on one finished month

```bash
git clone https://github.com/wan-huiyan/token-torch && cd token-torch
pnpm install
pnpm shipped --month 2026-11 --top 1000
```

Nothing is uploaded and nothing is written. Put your own month in place of `2026-11`.

## 2. Compare it with GitHub

The list has two groups: **Merged** and **No merge seen**. With the GitHub CLI signed in, this prints GitHub's own answer beside each pull request in both groups, in the same order:

```bash
pnpm -s shipped --month 2026-11 --top 1000 |
  grep -oE '[A-Za-z0-9._-]+/[A-Za-z0-9._-]+#[0-9]+' |
  while IFS='#' read -r repo n; do
    echo "$repo#$n $(gh pr view "$n" -R "$repo" --json state --jq .state </dev/null)"
  done
```

Without the CLI, open each pull request in a browser.

Then think of pull requests you know you worked on with Claude Code that month, and see whether any is in neither group.

## 3. Send back five numbers

[Open an issue](https://github.com/wan-huiyan/token-torch/issues/new?title=Tester+result) with:

1. How many pull requests are under **Merged**.
2. How many of those GitHub says are not merged.
3. How many are under **No merge seen**.
4. How many of those GitHub says are merged.
5. How many pull requests you worked on with Claude Code that month are in neither group.

Add your operating system and Node version. A word on why a row was wrong helps, for example "merged on the website".

**Send numbers only.** Issues here are public. Do not paste the command's output (it names your repositories) or any part of your logs.
