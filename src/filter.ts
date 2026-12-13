/**
 * @fileoverview Universal concept filtering criteria and predicate evaluator for OKF v0.3.
 *
 * Extracted from graph and repository modules to avoid circular dependencies and adhere to SRP.
 *
 * @packageDocumentation
 */

import type { Concept, ConceptStatus, TrustTier } from './schema.js';
import { isFresh } from './timestamp.js';
import { deriveTrustTier } from './trust.js';

/**
 * Filter predicate parameters used when querying concepts from a repository or collection.
 */
export interface ConceptFilter {
  /** Filter by one or more concept types (e.g. `'Metric'`, `'Attested Computation'`). */
  type?: string | string[];
  /** Filter by tags; matches if the concept contains any of the specified tags. */
  tags?: string[];
  /** Filter by lifecycle status (`'draft' | 'stable' | 'deprecated'` or custom string). */
  status?: ConceptStatus;
  /** Filter by derived verification trust tier (calculated from current events only, §5.3). */
  trustTier?: TrustTier;
  /**
   * Filter by staleness; `true` returns only stale concepts (`now >= stale_after`),
   * `false` returns only fresh concepts.
   */
  stale?: boolean;
}

/**
 * Filters an array of concepts based on matching criteria in {@link ConceptFilter}.
 *
 * Evaluates concept type, status (default `'stable'`), tags, current trust tier derivation (§5.3),
 * and freshness expiration (§5.5).
 *
 * @param concepts - Array of concepts to filter.
 * @param filter - Criteria filter object.
 * @returns Subset of concepts matching all specified criteria.
 */
export function filterConcepts(
  concepts: Concept[],
  filter: ConceptFilter
): Concept[] {
  return concepts.filter((c) => {
    if (filter.type) {
      const types = Array.isArray(filter.type) ? filter.type : [filter.type];
      if (!types.includes(c.frontmatter.type)) return false;
    }
    if (filter.status) {
      const status = c.frontmatter.status || 'stable';
      if (status !== filter.status) return false;
    }
    if (filter.tags && filter.tags.length > 0) {
      const conceptTags = c.frontmatter.tags || [];
      if (!filter.tags.some((t) => conceptTags.includes(t))) return false;
    }
    if (filter.trustTier) {
      const tier = deriveTrustTier(
        c.frontmatter.verified,
        c.frontmatter.generated
      );
      if (tier !== filter.trustTier) return false;
    }
    if (filter.stale !== undefined) {
      const fresh = isFresh(c.frontmatter.stale_after);
      if (filter.stale === true && fresh) return false;
      if (filter.stale === false && !fresh) return false;
    }
    return true;
  });
}
