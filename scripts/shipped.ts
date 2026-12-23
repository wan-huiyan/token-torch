#!/usr/bin/env tsx
/* `pnpm shipped` — what did this month's Claude Code spend ship?
 *   --month YYYY-MM   default: the current month
 *   --logs DIR        default: $CLAUDE_CONFIG_DIR/projects, else ~/.claude/projects
 *   --top N           pull requests listed per group (default 15) */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildReport, formatReport } from "./lib/shipped";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const now = new Date();
const month = arg("--month") ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const logs = arg("--logs") ?? join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects");
const top = Number(arg("--top") ?? 15);

if (!existsSync(logs)) {
  console.error(`No Claude Code logs at ${logs}. Point --logs at your projects folder.`);
  process.exit(1);
}
try {
  process.stdout.write(formatReport(buildReport(logs, month), top));
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
