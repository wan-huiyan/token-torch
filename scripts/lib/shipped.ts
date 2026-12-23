/* ============================================================================
 * "What did this month's Claude Code spend ship?"
 *
 * Reads raw transcripts under <logs>/<project>/<session-uuid>.jsonl (plus each
 * session's subagents/), prices every assistant message once, links each
 * session to the pull requests it worked on, and marks a PR merged only when
 * the log shows it. Rules, so the figures can be checked:
 *   - a message counts once, by message.id, even when a resumed session copies it;
 *   - a session is linked to a PR if Claude Code recorded a pr-link, or it
 *     created the PR, or it ran a merge for it;
 *   - a session linked to several PRs splits its spend equally between them;
 *   - "merged" needs evidence in the log: output saying so, a `gh pr merge` that
 *     ran with no error in its output, or the PR's merge commit in git output.
 * No network. Nothing is written.
 * ========================================================================== */
import { closeSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { priceUsd, familyOf, ratesForModel } from "./pricing";
import { extractUsageTokens } from "./ingest";

/* ---------- shell command reading ---------- */

export interface Segment {
  text: string;
  /** operator that follows this segment: "&&", "||", ";", "|" or "" at the end */
  op: string;
}

/** Split a shell command at unquoted operators. Heredoc bodies are dropped first. */
export function splitCommand(cmd: string): Segment[] {
  const src = cmd
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n[ \t]*\2(?=\n|\)|$)/g, "$3")
    .replace(/\\\n/g, " ");
  const out: Segment[] = [];
  let cur = "";
  let quote = "";
  const push = (op: string) => {
    if (cur.trim()) out.push({ text: cur.trim(), op });
    else if (out.length && op && !out[out.length - 1].op) out[out.length - 1].op = op;
    cur = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"') cur += src[++i] ?? "";
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; }
    else if (ch === "\\") { cur += ch + (src[++i] ?? ""); }
    else if (ch === "&" && src[i + 1] === "&") { push("&&"); i++; }
    else if (ch === "|" && src[i + 1] === "|") { push("||"); i++; }
    else if (ch === "|") push("|");
    else if (ch === ";" || ch === "\n") push(";");
    else if (ch === "&" && src[i - 1] !== ">" && src[i + 1] !== ">") push(";"); // background
    else cur += ch;
  }
  push("");
  if (out.length) out[out.length - 1].op = "";
  return out;
}

const words = (s: string): string[] =>
  (s.match(/"(?:\\.|[^"\\])*"|'[^']*'|[^\s]+/g) ?? []).map((w) => w.replace(/^(["'])([\s\S]*)\1$/, "$2"));

const VALUE_FLAGS = new Set(["-R", "--repo", "-t", "--subject", "-b", "--body", "-F", "--body-file",
  "--match-head-commit", "-A", "--author-email", "--json", "--jq", "-q", "--template"]);
const PR_URL = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/;

export interface PrRef {
  kind: "merge" | "view";
  repo?: string;
  num?: number; // absent = the current branch's PR
  auto: boolean;
  segment: number;
}

/** PRs named by `gh pr merge|view` and `gh api repos/o/r/pulls/N[/merge]`. */
export function prRefs(segments: Segment[]): PrRef[] {
  const refs: PrRef[] = [];
  segments.forEach((seg, i) => {
    const gh = /^(?:\(\s*)?(?:\w+=\S*\s+)*gh\s+(.*)$/s.exec(seg.text);
    if (!gh) return;
    const args = words(gh[1].replace(/\d?>>?\s*&?\s*[\w/.-]+/g, " ")); // drop redirections
    if (args[0] === "pr" && (args[1] === "merge" || args[1] === "view")) {
      let repo: string | undefined;
      let target: string | undefined;
      let auto = false;
      for (let a = 2; a < args.length; a++) {
        const w = args[a];
        if (w === "--auto" || w === "--disable-auto") auto = true;
        else if (w === "-R" || w === "--repo") repo = args[++a];
        else if (w.startsWith("--repo=")) repo = w.slice(7);
        else if (VALUE_FLAGS.has(w)) a++;
        else if (!w.startsWith("-") && target === undefined) target = w;
      }
      const url = target ? PR_URL.exec(target) : null;
      if (url) refs.push({ kind: args[1] as "merge" | "view", repo: url[1], num: Number(url[2]), auto, segment: i });
      else if (target === undefined || /^\d+$/.test(target))
        refs.push({ kind: args[1] as "merge" | "view", repo, num: target ? Number(target) : undefined, auto, segment: i });
      // a $variable or a branch name cannot be resolved: ignored, never guessed
    } else if (args[0] === "api") {
      const m = args.map((w) => /^\/?repos\/([\w.-]+\/[\w.-]+)\/pulls\/(\d+)(\/merge)?$/.exec(w)).find(Boolean);
      if (!m) return;
      const put = /(?:-X|--method)[ =]*PUT/i.test(seg.text);
      if (m[3] && !put) return;
      refs.push({ kind: m[3] ? "merge" : "view", repo: m[1], num: Number(m[2]), auto: false, segment: i });
    }
  });
  return refs;
}

const SAYS_MERGED = /Pull Request successfully merged|(?:Merged|Squashed and merged|Rebased and merged) pull request|"state"\s*:\s*"MERGED"|"merged"\s*:\s*true|\bmerged\s*[:=]\s*true\b|^\s*MERGED\b/m;
const SAYS_FAILED = /GraphQL:|not mergeable|failed to|could not|merge conflict|HTTP [45]\d\d|^X |is in draft|base branch policy|status check|not authorized|no pull requests found|Command running in background|timed out/im;
const THROWN_AWAY = /2>\s*\/dev\/null|>\s*\/dev\/null\s+2>&1|&>\s*\/dev\/null/;

/** A `gh pr merge` that ran, with nothing in its output saying it failed. */
export function mergeRan(command: string, ref: PrRef, res: { text: string; error: boolean }): boolean {
  if (ref.kind !== "merge" || ref.auto || res.error || SAYS_FAILED.test(res.text) || THROWN_AWAY.test(command)) return false;
  // `merge || ...` or `... || merge` can end cleanly without the merge having worked
  return splitCommand(command).every((s, i) => i > ref.segment || s.op !== "||");
}

/** A squash or merge commit for PR `num` in git output, e.g. "9f3c1ab Cache the catalogue (#13)". */
export function logShowsMerge(text: string, num: number): boolean {
  if (!text.includes(`#${num}`)) return false;
  return new RegExp(`^[* |\\\\/]*[0-9a-f]{7,40} (\\([^)]*\\) )?.*\\(#${num}\\)\\s*$|Merge pull request #${num} from`, "m").test(text);
}

/* ---------- reading transcripts ---------- */

interface Message { id: string; ts: number; usd: number; knownModel: boolean }
interface Call { id: string; command: string; cwd: string; background: boolean }
interface Result { id: string; text: string; error: boolean }

interface Session {
  id: string;
  slug: string;
  firstTs: number;
  messages: Map<string, Message & { out: number }>;
  calls: Call[];
  results: Map<string, Result>;
  links: { repo: string; num: number }[];
}

const flat = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((x: any) => (x?.type === "text" ? x.text : "")).join("\n")
      : "";

/** Calls `onLine` for each line. Reads in chunks: a transcript can be larger than one string can hold. */
export function eachLine(path: string, onLine: (line: Buffer) => void, chunkBytes = 1 << 22): void {
  const fd = openSync(path, "r");
  try {
    const chunk = Buffer.alloc(chunkBytes);
    let held: Buffer[] = [];
    for (let n = readSync(fd, chunk); n > 0; n = readSync(fd, chunk)) {
      const data = chunk.subarray(0, n);
      let from = 0;
      for (let nl = data.indexOf(10); nl !== -1; nl = data.indexOf(10, from)) {
        const piece = data.subarray(from, nl);
        onLine(held.length ? Buffer.concat([...held, piece]) : piece);
        held = [];
        from = nl + 1;
      }
      if (from < n) held.push(Buffer.from(data.subarray(from)));
    }
    if (held.length) onLine(Buffer.concat(held));
  } finally {
    closeSync(fd);
  }
}

const RESULT_ID = Buffer.from('"tool_use_id":"');
const USES_GIT = /\bgit\b[^\n]*\b(?:log|pull|fetch|merge|show)\b/;
const CHANGES_DIR = /(^|[;&|]\s*)cd\s/;

/** Most tool results are file contents and screenshots: parse a line only if it answers a gh or git command. */
function answersOneOf(line: Buffer, ids: Set<string>): boolean {
  for (let at = line.indexOf(RESULT_ID); at !== -1; at = line.indexOf(RESULT_ID, at + 1)) {
    const from = at + RESULT_ID.length;
    if (ids.has(line.toString("utf8", from, line.indexOf(34, from)))) return true;
  }
  return false;
}

function readInto(session: Session, path: string): void {
  const wanted = new Set<string>();
  eachLine(path, (line) => {
    const reply = line.includes('"type":"assistant"');
    if (!(reply && line.includes('"usage"')) && !line.includes('"pr-link"') && !answersOneOf(line, wanted)) return;
    let r: any;
    try { r = JSON.parse(line.toString("utf8")); } catch { return; }
    if (r.type === "pr-link" && r.prRepository && r.prNumber) {
      session.links.push({ repo: String(r.prRepository), num: Number(r.prNumber) });
      return;
    }
    const ts = Date.parse(r.timestamp ?? "");
    if (!Number.isNaN(ts) && ts < session.firstTs) session.firstTs = ts;
    const m = r.message;
    if (r.type === "assistant" && m?.usage && !Number.isNaN(ts)) {
      const id = m.id ?? r.uuid;
      const out = m.usage.output_tokens ?? 0;
      const prev = session.messages.get(id);
      if (!prev || out > prev.out) {
        const model = String(m.model ?? "unknown");
        const usd = priceUsd(extractUsageTokens(m.usage), ratesForModel(model));
        session.messages.set(id, { id, ts: prev?.ts ?? ts, usd, out, knownModel: familyOf(model) !== null });
      }
    }
    if (!Array.isArray(m?.content)) return;
    for (const b of m.content) {
      const command: string = b?.type === "tool_use" && b.name === "Bash" ? b.input?.command ?? "" : "";
      if (/\bgh\b/.test(command) || USES_GIT.test(command)) {
        wanted.add(b.id);
        session.calls.push({ id: b.id, command: b.input.command, cwd: r.cwd ?? "", background: !!b.input.run_in_background });
      } else if (b?.type === "tool_result" && wanted.has(b.tool_use_id))
        session.results.set(b.tool_use_id, { id: b.tool_use_id, text: flat(b.content), error: !!b.is_error });
    }
  });
}

const baseSlug = (slug: string) => slug.replace(/--claude-worktrees-.*$/i, "");

function jsonlUnder(dir: string, out: string[]): void {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) jsonlUnder(p, out);
    else if (e.name.endsWith(".jsonl")) out.push(p);
  }
}

/** All sessions with a file changed since `sinceMs`. One session may span several project folders. */
export function readSessions(logsDir: string, sinceMs: number): Session[] {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const files = new Map<string, { slug: string; paths: string[] }>();
  for (const project of readdirSync(logsDir, { withFileTypes: true })) {
    if (!project.isDirectory()) continue;
    const dir = join(logsDir, project.name);
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const id = e.name.replace(/\.jsonl$/, "");
      if (!UUID.test(id)) continue;
      const paths: string[] = [];
      if (e.isDirectory()) jsonlUnder(join(dir, e.name, "subagents"), paths);
      else paths.push(join(dir, e.name));
      const entry = files.get(id) ?? { slug: baseSlug(project.name), paths: [] };
      entry.paths.push(...paths);
      files.set(id, entry);
    }
  }
  const sessions: Session[] = [];
  for (const [id, { slug, paths }] of files) {
    const recent = paths.filter((p) => statSync(p).mtimeMs >= sinceMs);
    if (!recent.length) continue;
    const s: Session = { id, slug, firstTs: Infinity, messages: new Map(), calls: [], results: new Map(), links: [] };
    for (const p of paths.sort()) readInto(s, p);
    sessions.push(s);
  }
  return sessions.sort((a, b) => a.firstTs - b.firstTs || a.id.localeCompare(b.id));
}

/* ---------- the report ---------- */

export interface PrRow { pr: string; merged: boolean; cents: number; sessions: number }

export interface Report {
  month: string;
  rows: PrRow[];
  mergedCents: number;
  unconfirmedCents: number;
  unlinkedCents: number;
  totalCents: number;
  mergedCount: number;
  perMergedCents: number | null;
  /** share of spend from model names that are not in the rate table (priced as Opus) */
  unknownModelShare: number;
  sessions: number;
}

export function monthRange(month: string): [number, number] {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new Error(`--month wants YYYY-MM, got "${month}"`);
  return [new Date(Number(m[1]), Number(m[2]) - 1, 1).getTime(), new Date(Number(m[1]), Number(m[2]), 1).getTime()];
}

const PR_URL_LINE = /^\s*https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\s*$/gm;

export function buildReport(logsDir: string, month: string): Report {
  const [from, to] = monthRange(month);
  const sessions = readSessions(logsDir, from);

  // PRs each session created, and which repo each project folder talks about.
  const seenCalls = new Set<string>();
  const slugRepos = new Map<string, Set<string>>();
  const learn = (slug: string, repo: string) => {
    if (!slugRepos.has(slug)) slugRepos.set(slug, new Set());
    slugRepos.get(slug)!.add(repo.toLowerCase());
  };
  const prepared = sessions.map((s) => {
    // a resumed session copies earlier tool calls: only the first copy links a PR
    const calls = s.calls.filter((c) => !seenCalls.has(c.id));
    calls.forEach((c) => seenCalls.add(c.id));
    const linked: { repo: string; num: number }[] = [...s.links];
    for (const c of calls) {
      const res = s.results.get(c.id);
      if (res && /\bgh\s+pr\s+create\b/.test(c.command))
        for (const u of res.text.matchAll(PR_URL_LINE)) linked.push({ repo: u[1], num: Number(u[2]) });
    }
    for (const l of linked) learn(s.slug, l.repo);
    return { s, calls, linked };
  });

  const merged = new Set<string>();
  const perSession = prepared.map(({ s, calls, linked }) => {
    const prs = new Set(linked.map((l) => `${l.repo.toLowerCase()}#${l.num}`));
    const resolve = (ref: PrRef, command: string): string | undefined => {
      if (ref.num === undefined) return !ref.repo && prs.size === 1 ? [...prs][0] : undefined;
      if (ref.repo) return `${ref.repo.toLowerCase()}#${ref.num}`;
      const own = [...prs].filter((k) => k.endsWith(`#${ref.num}`));
      if (own.length === 1) return own[0];
      const known = slugRepos.get(s.slug);
      if (known?.size === 1 && !CHANGES_DIR.test(command)) return `${[...known][0]}#${ref.num}`;
      return `(repository not in the log: ${s.slug})#${ref.num}`;
    };
    const attempted: string[] = [];
    for (const c of calls) {
      const segments = splitCommand(c.command);
      const refs = prRefs(segments);
      if (!refs.length || c.background) continue;
      const res = s.results.get(c.id);
      const keys = refs.map((r) => resolve(r, c.command));
      const onlyOne = new Set(keys).size === 1;
      refs.forEach((ref, i) => {
        const key = keys[i];
        if (!key) return;
        if (ref.kind === "merge") attempted.push(key);
        if (!res) return;
        // output that says "merged" only counts when the command names a single PR
        if (onlyOne && SAYS_MERGED.test(res.text)) merged.add(key);
        else if (mergeRan(c.command, ref, res)) merged.add(key);
      });
    }
    attempted.forEach((k) => prs.add(k));
    return { s, calls, prs: [...prs] };
  });

  // Merge commits listed by git, for this session's PRs and for others from the same project folder's repo.
  const everyPr = new Set(perSession.flatMap((x) => x.prs));
  for (const { s, calls, prs } of perSession) {
    const known = slugRepos.get(s.slug);
    const repo = known?.size === 1 ? [...known][0] : undefined;
    const sameRepo = repo ? [...everyPr].filter((k) => k.startsWith(`${repo}#`)) : [];
    for (const c of calls) {
      const res = s.results.get(c.id);
      if (!res || res.error || !USES_GIT.test(c.command)) continue;
      for (const k of CHANGES_DIR.test(c.command) ? prs : new Set([...prs, ...sameRepo]))
        if (!merged.has(k) && logShowsMerge(res.text, Number(k.slice(k.lastIndexOf("#") + 1)))) merged.add(k);
    }
  }

  const seenMessages = new Set<string>();
  const prSpend = new Map<string, { usd: number; sessions: number }>();
  let unlinked = 0;
  let total = 0;
  let unknown = 0;
  let counted = 0;
  for (const { s, prs } of perSession) {
    let usd = 0;
    for (const m of s.messages.values()) {
      if (seenMessages.has(m.id)) continue;
      seenMessages.add(m.id);
      if (m.ts < from || m.ts >= to) continue;
      usd += m.usd;
      if (!m.knownModel) unknown += m.usd;
    }
    if (!usd) continue;
    counted++;
    total += usd;
    if (!prs.length) unlinked += usd;
    for (const k of prs) {
      const e = prSpend.get(k) ?? { usd: 0, sessions: 0 };
      e.usd += usd / prs.length;
      e.sessions++;
      prSpend.set(k, e);
    }
  }

  // Round to cents so that the rows plus the unlinked spend add up to the month's total exactly.
  const parts = [...prSpend.entries()].map(([pr, e]) => ({ pr, raw: e.usd * 100, sessions: e.sessions }));
  parts.push({ pr: "", raw: unlinked * 100, sessions: 0 });
  const cents = parts.map((p) => Math.floor(p.raw + 1e-7));
  let left = Math.round(total * 100) - cents.reduce((a, b) => a + b, 0);
  const byRemainder = parts.map((p, i) => [p.raw - cents[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let n = 0; left > 0; n++, left--) cents[byRemainder[n % byRemainder.length][1]]++;

  const unlinkedCents = cents.pop()!;
  parts.pop();
  const rows: PrRow[] = parts
    .map((p, i) => ({ pr: p.pr, merged: merged.has(p.pr), cents: cents[i], sessions: p.sessions }))
    .sort((a, b) => b.cents - a.cents || a.pr.localeCompare(b.pr));
  const sum = (xs: PrRow[]) => xs.reduce((a, r) => a + r.cents, 0);
  const done = rows.filter((r) => r.merged);
  return {
    month,
    rows,
    mergedCents: sum(done),
    unconfirmedCents: sum(rows.filter((r) => !r.merged)),
    unlinkedCents,
    totalCents: Math.round(total * 100),
    mergedCount: done.length,
    perMergedCents: done.length ? Math.round(sum(done) / done.length) : null,
    unknownModelShare: total ? unknown / total : 0,
    sessions: counted,
  };
}

export function formatReport(r: Report, top = 15): string {
  const usd = (c: number) =>
    `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const line = (label: string, value: string, extra = "") => `  ${label.padEnd(44)} ${value.padStart(11)}${extra}`;
  const out = [
    `Claude Code spend that shipped, ${r.month} (local time)`,
    "An estimate at list prices. On a Pro or Max plan you do not pay this per token.",
    "",
    r.perMergedCents === null
      ? "No merged pull request found for this month's spend."
      : `${r.mergedCount} merged pull request${r.mergedCount === 1 ? "" : "s"}: ${usd(r.perMergedCents)} each`,
  ];
  const group = (title: string, rows: PrRow[]) => {
    if (!rows.length) return;
    out.push("", line(title, "spend", "  sessions"));
    for (const row of rows.slice(0, top)) out.push(line(`  ${row.pr}`, usd(row.cents), `  ${String(row.sessions).padStart(8)}`));
    const rest = rows.slice(top);
    if (rest.length) out.push(line(`  and ${rest.length} more (--top to see them)`, usd(rest.reduce((a, x) => a + x.cents, 0))));
  };
  group("Merged (the log shows the merge)", r.rows.filter((x) => x.merged));
  group("No merge seen (maybe merged elsewhere)", r.rows.filter((x) => !x.merged));
  out.push(
    "",
    line("Merged pull requests", usd(r.mergedCents)),
    line("No merge seen", usd(r.unconfirmedCents)),
    line("Sessions with no pull request", usd(r.unlinkedCents)),
    line(`Month total (${r.sessions} session${r.sessions === 1 ? "" : "s"})`, usd(r.totalCents)),
  );
  if (r.unknownModelShare > 0.0005)
    out.push("", `${(r.unknownModelShare * 100).toFixed(1)}% of the total is from models not in the rate table, priced as Opus.`);
  return out.join("\n") + "\n";
}
