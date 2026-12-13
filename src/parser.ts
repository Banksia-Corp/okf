/**
 * @fileoverview Universal Markdown frontmatter parser and serializer for OKF v0.3 concept documents.
 *
 * Implements parsing and serialization between raw markdown files (with YAML frontmatter)
 * and typed {@link Concept} objects using `@11ty/gray-matter`, applying OKF v0.3 consumer
 * leniency rules (§3.2, §5.5, §11.1, §11.2).
 *
 * @packageDocumentation
 */

import matter from '@11ty/gray-matter';
import { Concept, FrontmatterSchema, KNOWN_STATUSES } from './schema.js';
import { parseOkfTimestampMs } from './timestamp.js';

/**
 * Outcome of parsing a markdown document for OKF frontmatter and body.
 */
export interface ParseResult {
  /** Indicates whether the document was successfully parsed and conformed to OKF schemas. */
  valid: boolean;
  /**
   * Whether the markdown file qualifies as an OKF concept (§3.2).
   * `false` when the file has no frontmatter or no non-empty `type` (e.g. `README.md`, `AGENTS.md`).
   */
  isConcept?: boolean;
  /** The resulting {@link Concept} object if parsing was successful. */
  concept?: Concept;
  /** List of validation or syntax error messages if parsing failed. */
  errors?: string[];
  /** Non-fatal consumer warnings (e.g. unknown status values, skipped incomplete entries, §11.2). */
  warnings?: string[];
}

/**
 * Interface defining contract for parsing raw markdown into concepts and serializing concepts back to markdown.
 */
export interface Parser {
  /**
   * Parses raw markdown string into a validated {@link ParseResult}.
   *
   * @param content - The raw markdown file text including YAML frontmatter.
   * @param filepath - Optional file path used for deriving the concept ID.
   * @returns The parsing outcome and concept object if valid.
   */
  parse(content: string, filepath?: string): ParseResult;

  /**
   * Serializes an OKF concept document back to a markdown string with YAML frontmatter.
   *
   * @param concept - The concept document to stringify.
   * @returns Formatted markdown string with YAML frontmatter delimiter block.
   */
  stringify(concept: Concept): string;
}

/**
 * Checks if a value is a plain key-value object (YAML mapping).
 */
function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    val !== null &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    !(val instanceof Date)
  );
}

/**
 * Checks if a value should be treated as absent per OKF v0.3 §11.2
 * (`null`, `undefined`, empty string `""`, or empty array `[]`).
 */
function isEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined || val === '') return true;
  if (Array.isArray(val) && val.length === 0) return true;
  return false;
}

const KNOWN_FRONTMATTER_KEYS: ReadonlySet<string> = new Set([
  'type',
  'title',
  'description',
  'resource',
  'tags',
  'sources',
  'usage_window',
  'generated',
  'verified',
  'status',
  'superseded_by',
  'stale_after',
  'runtime',
  'parameters',
  'computation',
  'executor',
  'attester',
]);

const KNOWN_USAGE_WINDOW_KEYS: ReadonlySet<string> = new Set(['from', 'to']);
const KNOWN_SOURCE_KEYS: ReadonlySet<string> = new Set([
  'resource',
  'id',
  'title',
  'author',
  'usage_count',
  'last_modified',
  'usage_window',
]);
const KNOWN_GENERATED_KEYS: ReadonlySet<string> = new Set(['by', 'at']);
const KNOWN_VERIFIED_KEYS: ReadonlySet<string> = new Set(['by', 'at']);
const KNOWN_PARAMETER_KEYS: ReadonlySet<string> = new Set([
  'name',
  'type',
  'required',
]);
const KNOWN_EXECUTOR_KEYS: ReadonlySet<string> = new Set([
  'resource',
  'receipt',
]);
const KNOWN_ATTESTER_KEYS: ReadonlySet<string> = new Set(['resource']);

/**
 * Strips `null`, `""`, and `[]` from known OKF keys inside a family mapping (§11.2 Rule 1)
 * while preserving arbitrary extension keys (`x-*`, §4.1).
 */
function stripEmptyFields(
  obj: Record<string, unknown>,
  knownKeys: ReadonlySet<string>,
  nestedKnownKeys?: Readonly<Record<string, ReadonlySet<string>>>
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!knownKeys.has(k)) {
      cleaned[k] = v;
      continue;
    }
    if (isEmptyValue(v)) continue;
    const childKeys = nestedKnownKeys?.[k];
    if (childKeys && isPlainObject(v)) {
      const nested = stripEmptyFields(v, childKeys);
      if (Object.keys(nested).length > 0) {
        cleaned[k] = nested;
      }
    } else {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

/**
 * Wraps a single item or array into a filtered list, emitting a warning for entries
 * that fail `isValid` (§11.2 Rules 2–3).
 */
function normalizeFamilyList(
  value: unknown,
  knownKeys: ReadonlySet<string>,
  isValid: (item: Record<string, unknown>) => boolean,
  warningMessage: string,
  warnings: string[],
  nestedKnownKeys?: Readonly<Record<string, ReadonlySet<string>>>
): Record<string, unknown>[] | undefined {
  const rawItems = Array.isArray(value) ? value : [value];
  const validItems: Record<string, unknown>[] = [];

  for (const rawItem of rawItems) {
    if (isPlainObject(rawItem)) {
      const cleaned = stripEmptyFields(rawItem, knownKeys, nestedKnownKeys);
      if (isValid(cleaned)) {
        validItems.push(cleaned);
        continue;
      }
    }
    warnings.push(warningMessage);
  }

  return validItems.length > 0 ? validItems : undefined;
}

/**
 * Normalizes raw parsed frontmatter according to OKF v0.3 §11.2 consumer rules:
 * - Null, empty string, and empty list values are treated as absent for known OKF keys
 *   (including inside nested families), while extension keys (`x-*`, §4.1) are preserved.
 * - Single-item values for list fields (`tags`, `sources`, `verified`, `parameters`, `executor.receipt`)
 *   are wrapped as 1-item lists (without splitting scalar `tags` on commas).
 * - Entries in `generated`, `sources`, `verified`, and `parameters` missing required keys are skipped with warnings.
 */
function normalizeRawFrontmatter(
  raw: Record<string, unknown>,
  warnings: string[]
): { data: Record<string, unknown>; malformedStaleAfter?: string } {
  const data: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (
      key !== 'type' &&
      KNOWN_FRONTMATTER_KEYS.has(key) &&
      isEmptyValue(value)
    ) {
      continue;
    }
    data[key] = value;
  }

  // Single-item normalization for scalar tags (§11.2 Rule 2; do not split on commas)
  if (data.tags !== undefined && !Array.isArray(data.tags)) {
    data.tags = [String(data.tags)];
  }

  // Nested empty-value stripping for known object families (§11.2 Rule 1)
  if (isPlainObject(data.usage_window)) {
    const cleaned = stripEmptyFields(
      data.usage_window,
      KNOWN_USAGE_WINDOW_KEYS
    );
    if (Object.keys(cleaned).length > 0) {
      data.usage_window = cleaned;
    } else {
      delete data.usage_window;
    }
  }

  if (isPlainObject(data.attester)) {
    const cleaned = stripEmptyFields(data.attester, KNOWN_ATTESTER_KEYS);
    if (Object.keys(cleaned).length > 0) {
      data.attester = cleaned;
    } else {
      delete data.attester;
    }
  }

  if (data.generated !== undefined) {
    if (isPlainObject(data.generated)) {
      const cleaned = stripEmptyFields(data.generated, KNOWN_GENERATED_KEYS);
      if (typeof cleaned.by === 'string' && cleaned.by.trim() !== '') {
        data.generated = cleaned;
      } else {
        warnings.push(
          'Ignored generated entry missing required "by" key (§5.2, §11.2)'
        );
        delete data.generated;
      }
    } else {
      warnings.push(
        'Ignored generated entry missing required "by" key (§5.2, §11.2)'
      );
      delete data.generated;
    }
  }

  if (data.sources !== undefined) {
    const normalized = normalizeFamilyList(
      data.sources,
      KNOWN_SOURCE_KEYS,
      (item) =>
        typeof item.resource === 'string' && item.resource.trim() !== '',
      'Ignored sources entry missing required "resource" key (§5.1, §11.2)',
      warnings,
      { usage_window: KNOWN_USAGE_WINDOW_KEYS }
    );
    if (normalized) {
      data.sources = normalized;
    } else {
      delete data.sources;
    }
  }

  if (data.verified !== undefined) {
    const normalized = normalizeFamilyList(
      data.verified,
      KNOWN_VERIFIED_KEYS,
      (item) =>
        typeof item.by === 'string' &&
        item.by.trim() !== '' &&
        item.at !== undefined,
      'Ignored verified entry missing required "by" or "at" key (§5.2, §11.2)',
      warnings
    );
    if (normalized) {
      data.verified = normalized;
    } else {
      delete data.verified;
    }
  }

  if (data.parameters !== undefined) {
    const normalized = normalizeFamilyList(
      data.parameters,
      KNOWN_PARAMETER_KEYS,
      (item) =>
        typeof item.name === 'string' &&
        item.name.trim() !== '' &&
        typeof item.type === 'string' &&
        item.type.trim() !== '',
      'Ignored parameters entry missing required "name" or "type" key (§10.2, §11.2)',
      warnings
    );
    if (normalized) {
      data.parameters = normalized;
    } else {
      delete data.parameters;
    }
  }

  if (isPlainObject(data.executor)) {
    const exec = stripEmptyFields(data.executor, KNOWN_EXECUTOR_KEYS);
    if (exec.receipt !== undefined && !Array.isArray(exec.receipt)) {
      exec.receipt = [String(exec.receipt)];
    }
    if (Object.keys(exec).length > 0) {
      data.executor = exec;
    } else {
      delete data.executor;
    }
  }

  // §5.5: A consumer MUST NOT treat an unparseable stale_after as fresh and SHOULD show it as malformed
  let malformedStaleAfter: string | undefined;
  if (
    typeof data.stale_after === 'string' &&
    Number.isNaN(parseOkfTimestampMs(data.stale_after))
  ) {
    malformedStaleAfter = data.stale_after;
    warnings.push(
      `Malformed stale_after value '${data.stale_after}'; treated as stale (§5.5)`
    );
    delete data.stale_after;
  }

  return { data, malformedStaleAfter };
}

/**
 * Default implementation of {@link Parser} utilizing `@11ty/gray-matter` for edge-compatible YAML parsing and serialization.
 */
export class GrayMatterParser implements Parser {
  /**
   * Parses raw markdown document content, validates frontmatter against {@link FrontmatterSchema},
   * and applies OKF v0.3 consumer normalization rules.
   *
   * @param content - Raw markdown text with YAML frontmatter.
   * @param filepath - Document path (defaults to `'inline.md'`).
   * @returns {@link ParseResult} containing the concept if valid, or error diagnostics.
   */
  parse(content: string, filepath: string = 'inline.md'): ParseResult {
    try {
      const fmMatch = content.match(
        /^---[ \t]*\r?\n([\s\S]*?)\r?\n---(?=[ \t]*(?:\r?\n|$))/
      );
      const hasFrontmatter = Boolean(fmMatch);
      const parsed = matter(content);

      // §11.1 Rule 1: If a frontmatter block is present, it MUST parse as a YAML mapping (§4).
      if (fmMatch && fmMatch[1].trim() !== '') {
        if (!isPlainObject(parsed.data)) {
          return {
            valid: false,
            isConcept: true,
            errors: ['Frontmatter must parse as a YAML mapping (§4, §11.1)'],
          };
        }
      }

      const rawData = isPlainObject(parsed.data) ? parsed.data : {};

      // §3.2: A .md file without frontmatter or without a non-empty `type` is not a concept.
      if (
        !hasFrontmatter ||
        typeof rawData.type !== 'string' ||
        rawData.type.trim() === ''
      ) {
        return {
          valid: false,
          isConcept: false,
          errors: ['type: Missing or empty required frontmatter "type" field'],
        };
      }

      const warnings: string[] = [];
      const { data: normalized, malformedStaleAfter } = normalizeRawFrontmatter(
        rawData,
        warnings
      );
      const validation = FrontmatterSchema.safeParse(normalized);

      if (!validation.success) {
        return {
          valid: false,
          isConcept: true,
          errors: validation.error.issues.map(
            (e) => `${e.path.join('.')}: ${e.message}`
          ),
          warnings: warnings.length > 0 ? warnings : undefined,
        };
      }

      const frontmatter = { ...validation.data };
      if (malformedStaleAfter !== undefined) {
        frontmatter.stale_after = malformedStaleAfter;
      }

      if (
        frontmatter.status &&
        !(KNOWN_STATUSES as readonly string[]).includes(frontmatter.status)
      ) {
        warnings.push(
          `Unknown status value '${frontmatter.status}' (not one of ${KNOWN_STATUSES.join(', ')}); treated as non-stable (§5.4)`
        );
      }

      const conceptId = filepath.endsWith('.md')
        ? filepath.slice(0, -3)
        : filepath;

      return {
        valid: true,
        isConcept: true,
        concept: {
          id: conceptId,
          filepath,
          frontmatter,
          body: parsed.content.trim(),
        },
        warnings: warnings.length > 0 ? warnings : undefined,
      };
    } catch (err: unknown) {
      return {
        valid: false,
        isConcept: true,
        errors: [
          (err as Error).message || 'Failed to parse markdown frontmatter',
        ],
      };
    }
  }

  /**
   * Serializes a {@link Concept} object into a markdown string containing YAML frontmatter.
   *
   * @param concept - Concept object to serialize.
   * @returns Raw markdown text with frontmatter header.
   */
  stringify(concept: Concept): string {
    return matter.stringify(concept.body, concept.frontmatter);
  }
}

const defaultParser = new GrayMatterParser();

/**
 * Convenient standalone function to parse raw concept markdown text using the default {@link GrayMatterParser}.
 */
export function parseConceptContent(
  content: string,
  filepath: string = 'inline.md'
): ParseResult {
  return defaultParser.parse(content, filepath);
}

/**
 * Convenient standalone function to serialize a {@link Concept} into a markdown string using the default parser.
 */
export function stringifyConcept(concept: Concept): string {
  return defaultParser.stringify(concept);
}

/** Backward compatibility alias for {@link ParseResult}. */
export type OKFParseResult = ParseResult;

/** Backward compatibility alias for {@link Parser}. */
export type OKFParser = Parser;
