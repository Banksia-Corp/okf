/**
 * @fileoverview OKF v0.3 verification normalization and trust-tier derivation (§5.3).
 *
 * Evaluates current verification events relative to generation provenance timestamps
 * to derive `'unverified'`, `'machine-confirmed'`, or `'human-reviewed'`.
 *
 * @packageDocumentation
 */

import type { Generated, TrustTier, Verified } from './schema.js';
import { parseOkfTimestampMs } from './timestamp.js';

/**
 * Normalizes verification metadata into an array of {@link Verified} entries.
 *
 * @param verified - Single verification entry, array of entries, or `undefined`.
 * @returns Normalized array of {@link Verified} entries.
 */
export function normalizeVerified(
  verified?: Verified[] | Verified
): Verified[] {
  if (!verified) return [];
  return Array.isArray(verified) ? verified : [verified];
}

/**
 * Derives the effective trust tier for a concept from its **current** verification events (§5.3).
 *
 * A verification event is current when `verified.at >= generated.at`, or when `generated.at` is absent.
 * - No current events → `'unverified'`
 * - Any current event with `by` starting with `'human:'` → `'human-reviewed'`
 * - Current events from non-`human:` actors only (including `team:` and `process:`) → `'machine-confirmed'`
 *
 * @param verified - Verification attestations to inspect.
 * @param generated - Optional generation provenance metadata to compare timestamps against.
 * @returns Derived {@link TrustTier} value.
 */
export function deriveTrustTier(
  verified?: Verified[] | Verified,
  generated?: Generated
): TrustTier {
  if (!verified) return 'unverified';
  const list = normalizeVerified(verified);
  if (list.length === 0) return 'unverified';

  const generatedMs = generated?.at
    ? parseOkfTimestampMs(generated.at)
    : undefined;

  const currentEvents = list.filter((v) => {
    if (!v.by || !v.at) return false;
    const verifiedMs = parseOkfTimestampMs(v.at);
    if (isNaN(verifiedMs)) return false;
    if (generatedMs !== undefined && !isNaN(generatedMs)) {
      return verifiedMs >= generatedMs;
    }
    return true;
  });

  if (currentEvents.length === 0) return 'unverified';
  if (currentEvents.some((v) => v.by.startsWith('human:'))) {
    return 'human-reviewed';
  }
  return 'machine-confirmed';
}
