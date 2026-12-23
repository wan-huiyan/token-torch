#!/usr/bin/env tsx
/* `pnpm shipped` — what did this month's Claude Code spend ship?
 *   --month YYYY-MM   default: the current month
 *   --logs DIR        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects
 *   --top N           pull requests listed per group (default 15) */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildReport, formatReport } from "./lib/shipped";

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// Strict, so a mistyped option stops here instead of reporting on the wrong month or folder.
function options() {
  const args = process.argv.slice(2).filter((a) => a !== "--"); // `pnpm shipped -- --month ...`
  try {
    return parseArgs({ args, options: { month: { type: "string" }, logs: { type: "string" }, top: { type: "string" } } }).values;
  } catch (e) {
    return fail((e as Error).message);
  }
}

const opts = options();
const now = new Date();
const month = opts.month ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const logs = opts.logs ?? join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const top = Number(opts.top ?? 15);
if (!Number.isInteger(top) || top < 0) fail(`--top wants a whole number, got "${opts.top}"`);

if (!existsSync(logs)) fail(`No Claude Code logs at ${logs}. Point --logs at your projects folder.`);
try {
  process.stdout.write(formatReport(buildReport(logs, month), top));
} catch (e) {
  fail((e as Error).message);
}
