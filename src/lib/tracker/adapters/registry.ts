/**
 * Adapter registry. Orders protocol adapters from most to least specific and
 * keeps the generic adapter as the guaranteed fallback. A program id maps to
 * at most one adapter; unknown programs resolve to the generic adapter, which
 * stores the raw event and classifies it UNKNOWN rather than guessing.
 */
import { genericAdapter } from "./generic";
import { pumpfunAdapter } from "./pumpfun";
import type { ParsedTransferEvent, SolanaProgramAdapter, TokenMeta } from "./interface";

/** Protocol adapters, most specific first. Append new ones before the fallback. */
const ADAPTERS: readonly SolanaProgramAdapter[] = [pumpfunAdapter];

/** Every adapter the registry knows about, including the fallback. */
export function allAdapters(): readonly SolanaProgramAdapter[] {
  return [...ADAPTERS, genericAdapter];
}

/** The guaranteed fallback adapter. */
export function genericFallback(): SolanaProgramAdapter {
  return genericAdapter;
}

/**
 * Select the adapter that owns `programId`. Returns the generic fallback for
 * any program no protocol adapter claims.
 */
export function adapterForProgram(programId: string): SolanaProgramAdapter {
  for (const adapter of ADAPTERS) {
    if (adapter.supportedProgramIds.includes(programId)) return adapter;
  }
  return genericAdapter;
}

/**
 * The adapters that detect the token as being on their platform, from the
 * observed token metadata. Detection is evidence-based: each adapter returns
 * true only when the observed `poolProgram`/`tokenProgram` facts match.
 */
export function detectingAdapters(meta: TokenMeta): readonly SolanaProgramAdapter[] {
  const hits = ADAPTERS.filter((a) => a.detect(meta.mint, meta));
  return hits.length > 0 ? hits : [genericAdapter];
}

/**
 * Classify one parsed event: run the protocol adapters first, and use the
 * first non-null result. When none can classify it, fall through to the
 * generic adapter, which records the raw movement as UNKNOWN.
 */
export function classifyEvent(
  event: ParsedTransferEvent,
  meta: TokenMeta,
): {
  classification: import("../types").RevenueClassification;
  evidence: string;
  adapter: string;
} {
  const adapters = detectingAdapters(meta);
  for (const adapter of adapters) {
    const result = adapter.classifyRevenue(event);
    if (result) return { ...result, adapter: adapter.name };
  }
  // The generic adapter is last in `adapters` when no protocol matched, but
  // be explicit: a protocol adapter can also hand off even when it detects
  // the platform. The final guarantee is the generic fallback.
  const fallback = genericAdapter;
  const result = fallback.classifyRevenue(event);
  if (result) return { ...result, adapter: fallback.name };
  return {
    classification: "UNKNOWN",
    evidence: "no adapter could classify this movement; stored raw",
    adapter: fallback.name,
  };
}
