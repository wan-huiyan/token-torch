/* Run with TZ=UTC (the package.json test script does): months are cut in local time. */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { buildReport, formatReport, splitCommand, prRefs, mergeRan, logShowsMerge, eachLine } from "./shipped";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOGS = join(ROOT, "examples", "shipped-logs");

let passed = 0;
const check = (name: string, fn: () => void) => { fn(); passed++; console.log(`  ok  ${name}`); };

// A fresh copy, so the "changed since the month began" file filter does not depend on the checkout's mtimes.
const logs = mkdtempSync(join(tmpdir(), "shipped-"));
cpSync(LOGS, logs, { recursive: true });
const touch = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) touch(p);
    else utimesSync(p, new Date("2026-11-20"), new Date("2026-11-20"));
  }
};
touch(logs);

const r = buildReport(logs, "2026-11");
const row = (pr: string) => r.rows.find((x) => x.pr === pr);

// Worked by hand from examples/shipped-logs: opus output $25/M, sonnet output $15/M.
check("month total counts each message once, subagents included, October excluded", () => {
  assert.equal(r.totalCents, 1800);
  assert.equal(r.sessions, 7);
});
check("merged, unconfirmed and unlinked spend add up to the month", () => {
  assert.equal(r.mergedCents, 1100);
  assert.equal(r.unconfirmedCents, 350);
  assert.equal(r.unlinkedCents, 350);
  assert.equal(r.mergedCents + r.unconfirmedCents + r.unlinkedCents, r.totalCents);
});
check("cost per merged pull request", () => {
  assert.equal(r.mergedCount, 4);
  assert.equal(r.perMergedCents, 275);
});
check("a merge command with a clean result counts", () => {
  assert.deepEqual(row("example-org/shop-api#12"), { pr: "example-org/shop-api#12", merged: true, cents: 500, sessions: 1 });
});
check("two pull requests split the spend; git log proves one, auto-merge does not prove the other", () => {
  assert.deepEqual(row("example-org/shop-api#13"), { pr: "example-org/shop-api#13", merged: true, cents: 200, sessions: 1 });
  assert.deepEqual(row("example-org/shop-api#14"), { pr: "example-org/shop-api#14", merged: false, cents: 200, sessions: 1 });
});
check("a merge followed by other commands counts", () => {
  assert.deepEqual(row("example-org/shop-api#16"), { pr: "example-org/shop-api#16", merged: true, cents: 300, sessions: 1 });
});
check("a REST merge counts, with only the in-month spend", () => {
  assert.deepEqual(row("example-org/shop-api#15"), { pr: "example-org/shop-api#15", merged: true, cents: 100, sessions: 1 });
});
check("a failed merge is not a merge, and #12 in another repository stays separate", () => {
  assert.deepEqual(row("example-org/web#12"), { pr: "example-org/web#12", merged: false, cents: 150, sessions: 1 });
});
check("the committed output is what the command prints", () => {
  assert.equal(formatReport(r), readFileSync(join(ROOT, "examples", "shipped-output.txt"), "utf8"));
});
check("a month with no spend says so", () => {
  const empty = buildReport(logs, "2026-09");
  assert.equal(empty.totalCents, 0);
  assert.equal(empty.perMergedCents, null);
});

const ran = (command: string, text = "", error = false) => {
  const ref = prRefs(splitCommand(command)).find((x) => x.kind === "merge");
  return ref ? mergeRan(command, ref, { text, error }) : false;
};
check("a merge command counts only when nothing says or hides that it failed", () => {
  assert.equal(ran("gh pr merge 5 --squash"), true);
  assert.equal(ran("cd /x && gh pr merge 5 -s -d && git pull"), true);
  assert.equal(ran("gh pr merge 5 --squash 2>&1 | tail -3"), true);
  assert.equal(ran("gh pr merge 5 --squash", "", true), false);
  assert.equal(ran("gh pr merge 5 --squash; git pull", "GraphQL: Pull Request is not mergeable"), false);
  assert.equal(ran("gh pr merge 5 --squash | tail -1", "X Pull request is in draft"), false);
  assert.equal(ran("gh pr merge 5 --squash 2>/dev/null; echo done"), false);
  assert.equal(ran("gh pr merge 5 --squash || true"), false);
  assert.equal(ran("gh pr checks 5 || gh pr merge 5"), false);
  assert.equal(ran("gh pr merge 5 --auto --squash"), false);
});
check("git output proves a merge only for the right number, on a commit line", () => {
  assert.equal(logShowsMerge("9f3c1ab Cache the catalogue (#13)", 13), true);
  assert.equal(logShowsMerge("* 9f3c1ab (HEAD -> main) Cache it (#13)", 13), true);
  assert.equal(logShowsMerge("Merge pull request #13 from example-org/cache", 13), true);
  assert.equal(logShowsMerge("9f3c1ab Cache the catalogue (#131)", 13), false);
  assert.equal(logShowsMerge("Opened the follow-up (#13)", 13), false);
});
check("`gh pr view` saying MERGED counts", () => {
  const dir = mkdtempSync(join(tmpdir(), "shipped-view-"));
  mkdirSync(join(dir, "-p"));
  const call = (id: string, command: string, text: string) => [
    { type: "assistant", timestamp: "2026-11-02T10:00:00Z", message: { id, model: "claude-opus-4-8", usage: { output_tokens: 40000 }, content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } },
    { type: "user", timestamp: "2026-11-02T10:00:01Z", message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } },
  ];
  const lines = [...call("c1", "gh pr create", "https://github.com/o/r/pull/20"), ...call("c2", "gh pr view 20 --json state", '{"state":"MERGED"}')];
  writeFileSync(join(dir, "-p", "00000000-0000-4000-8000-000000000001.jsonl"), lines.map((l) => JSON.stringify(l)).join("\n"));
  assert.deepEqual(buildReport(dir, "2026-11").rows.map((x) => [x.pr, x.merged]), [["o/r#20", true]]);
});
check("flags, URLs and quoted text are read correctly", () => {
  const one = (cmd: string) => prRefs(splitCommand(cmd))[0];
  assert.equal(one("gh pr merge -R example-org/web --squash 7").repo, "example-org/web");
  assert.equal(one("gh pr merge --subject 'fix: 42 things' 7").num, 7);
  assert.equal(one("gh pr merge https://github.com/example-org/web/pull/9").num, 9);
  assert.equal(prRefs(splitCommand('git commit -m "then gh pr merge 3"')).length, 0);
  assert.equal(prRefs(splitCommand("for n in 1 2; do gh pr merge $n; done")).length, 0);
  assert.equal(prRefs(splitCommand("cat > x <<'EOF'\ngh pr merge 3\nEOF\ngit status")).length, 0);
});

check("lines longer than one read are put back together", () => {
  const file = join(logs, "lines.txt");
  writeFileSync(file, "short\na much longer line than the chunk\n\ntail without newline");
  const seen: string[] = [];
  eachLine(file, (l) => seen.push(l.toString("utf8")), 8);
  assert.deepEqual(seen, ["short", "a much longer line than the chunk", "", "tail without newline"]);
});

check("the command reads --month=, and stops on a mistyped option instead of reporting on something else", () => {
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, ["--import", "tsx", join(ROOT, "scripts", "shipped.ts"), "--logs", logs, ...args], { cwd: ROOT, encoding: "utf8" });
  const expected = readFileSync(join(ROOT, "examples", "shipped-output.txt"), "utf8");
  assert.equal(cli("--month=2026-11").stdout, expected);
  assert.equal(cli("--", "--month", "2026-11").stdout, expected);
  for (const bad of [["--mnth", "2026-11"], ["--month"], ["--month", "2026-11", "--top", "abc"], ["2026-11"]]) {
    const r = cli(...bad);
    assert.equal(r.status, 1, bad.join(" "));
    assert.equal(r.stdout, "", bad.join(" "));
  }
});

console.log(`shipped.test: ${passed} checks passed`);
