/* ============================================================================
 * Token counts to dollars. All cost figures are ESTIMATES at list prices.
 *
 * Every cost is worked out again from token counts; a dollar figure stored in a
 * log is never trusted. Not priced: the 1M-context-window premium, the
 * fast-mode premium, and the higher rate for one-hour cache writes.
 * ========================================================================== */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const round2 = (v: number): number => Math.round(v * 100) / 100;

export interface Rates {
  fresh_input: number;
  output: number;
  cache_write: number;
  cache_read: number;
}

export type ModelFamily = "opus" | "sonnet" | "haiku";

/**
 * Rates checked against platform.claude.com/docs on 2026-05-29: Opus 4.5+
 * (incl. 4.7 & 4.8) in=$5/out=$25 · Sonnet 4.x in=$3/out=$15 · Haiku 4.5
 * in=$1/out=$5 per MTok. Every family: cache_write = 1.25× input,
 * cache_read = 0.1× input.
 */
/** Hardcoded $/MTok literal — the drift baseline AND the fallback when the
 *  bundled LiteLLM snapshot is missing/absent/drifted for a family. */
const HARDCODED_RATES: Record<ModelFamily, Rates> = {
  opus: { fresh_input: 5.0, output: 25.0, cache_write: 6.25, cache_read: 0.5 },
  sonnet: { fresh_input: 3.0, output: 15.0, cache_write: 3.75, cache_read: 0.3 },
  haiku: { fresh_input: 1.0, output: 5.0, cache_write: 1.25, cache_read: 0.1 },
};

/** One representative bare LiteLLM key per family (canonical API ids, matching
 *  what familyOf() resolves). */
const SNAPSHOT_REP: Record<ModelFamily, string> = {
  opus: "claude-opus-4-8",
  sonnet: "claude-sonnet-4-6",
  haiku: "claude-haiku-4-5",
};

type LitellmRow = {
  input_cost_per_token?: number;
  output_cost_per_token?: number;
  cache_creation_input_token_cost?: number;
  cache_read_input_token_cost?: number;
};

/**
 * Derive per-family $/MTok rates from a LiteLLM snapshot. For each family: read
 * its representative bare key, convert each per-token cost ×1e6 → round2 → $/MTok.
 * DRIFT GUARD: if the row is absent, a field is missing, or any derived rate
 * diverges from the hardcoded literal by > $0.01/MTok, KEEP the hardcoded family
 * rate (never ship a broken rate source — LiteLLM also lags brand-new models).
 */
export function deriveModelRates(
  snapshot: Record<string, LitellmRow>,
): Record<ModelFamily, Rates> {
  const out = {} as Record<ModelFamily, Rates>;
  for (const fam of Object.keys(HARDCODED_RATES) as ModelFamily[]) {
    const hc = HARDCODED_RATES[fam];
    const row = snapshot[SNAPSHOT_REP[fam]];
    const perMtok = (perTok: number | undefined): number | null =>
      typeof perTok === "number" ? round2(perTok * 1_000_000) : null;
    const derived: Rates | null =
      row && perMtok(row.input_cost_per_token) != null
        ? {
            fresh_input: perMtok(row.input_cost_per_token)!,
            output: perMtok(row.output_cost_per_token) ?? hc.output,
            cache_write: perMtok(row.cache_creation_input_token_cost) ?? hc.cache_write,
            cache_read: perMtok(row.cache_read_input_token_cost) ?? hc.cache_read,
          }
        : null;
    const drifted =
      derived == null ||
      Math.abs(derived.fresh_input - hc.fresh_input) > 0.01 ||
      Math.abs(derived.output - hc.output) > 0.01 ||
      Math.abs(derived.cache_write - hc.cache_write) > 0.01 ||
      Math.abs(derived.cache_read - hc.cache_read) > 0.01;
    out[fam] = drifted ? hc : derived!;
  }
  return out;
}

/** Bundled LiteLLM Claude/anthropic snapshot (provenance in
 *  litellm-prices.provenance.md). Empty object if the file is absent or
 *  unreadable → deriveModelRates then yields all-hardcoded rates. */
function loadLitellmSnapshot(): Record<string, LitellmRow> {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    return JSON.parse(readFileSync(join(here, "litellm-prices.json"), "utf8")) as Record<string, LitellmRow>;
  } catch {
    return {};
  }
}

/**
 * Per-model $/MTok rates. SOURCE: the bundled LiteLLM snapshot, drift-guarded
 * against the hardcoded literal (see deriveModelRates). When the snapshot is
 * absent/drifted the hardcoded literal is used.
 */
export const MODEL_RATES: Record<ModelFamily, Rates> = deriveModelRates(loadLitellmSnapshot());

/** Opus 4.5+ rates, $/MTok. */
export const OPUS_RATES: Rates = MODEL_RATES.opus;

/** Map a raw `message.model` id to its pricing family; null if unrecognised. */
export function familyOf(modelId: string): ModelFamily | null {
  const m = modelId.toLowerCase();
  if (m.includes("opus")) return "opus";
  if (m.includes("sonnet")) return "sonnet";
  if (m.includes("haiku")) return "haiku";
  return null;
}

/**
 * Rates for a given model id. Unknown ids fall back to Opus — the HIGHEST rate —
 * so an unrecognised model is never silently under-priced (honest upper bound).
 */
export function ratesForModel(modelId: string): Rates {
  return MODEL_RATES[familyOf(modelId) ?? "opus"];
}

/** Token counts of one reply, or of several added up. */
export interface TokenSet {
  fresh_input: number;
  output: number;
  cache_write: number;
  cache_read: number;
}

/** Precise (unrounded) dollar cost of a token set at given rates. */
export function priceUsd(t: TokenSet, rates: Rates = OPUS_RATES): number {
  return (
    (t.fresh_input * rates.fresh_input +
      t.output * rates.output +
      t.cache_write * rates.cache_write +
      t.cache_read * rates.cache_read) /
    1_000_000
  );
}

type RawUsage = {
  input_tokens?: number; output_tokens?: number;
  cache_read_input_tokens?: number; cache_creation_input_tokens?: number;
};

/** THE single token-extraction funnel. Top-level `message.usage` fields only:
 *  iterations[] is not summed (the top-level cache figures are already totals). */
export function extractUsageTokens(u: RawUsage): TokenSet {
  return {
    fresh_input: u.input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    cache_write: u.cache_creation_input_tokens ?? 0,
    cache_read: u.cache_read_input_tokens ?? 0,
  };
}
