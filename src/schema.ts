/**
 * @fileoverview Universal Open Knowledge Format (OKF v0.3) schema definitions and validators.
 *
 * This module defines the core Zod validation schemas, TypeScript interfaces, and normalization
 * utilities for OKF concept frontmatter, bundle metadata, provenance, trust tiers, lifecycle,
 * and Attested Computation contracts. It is completely runtime-agnostic and free of Node imports.
 *
 * @packageDocumentation
 */

import { z } from 'zod';

/**
 * Known lifecycle status values defined by OKF v0.3 (§5.4).
 */
export type KnownStatus = 'draft' | 'stable' | 'deprecated';

/**
 * Lifecycle status of an OKF concept.
 *
 * OKF v0.3 defines `'draft'`, `'stable'` (default), and `'deprecated'`.
 * Unknown values MUST be preserved by consumers and treated as non-`stable` (§5.4, §11.2).
 */
export type ConceptStatus = KnownStatus | (string & {});

/**
 * Temporal window bounding the active usage period of attributed sources (§5.1).
 */
export interface UsageWindow {
  /** RFC 3339 date-time or date-only start of the usage window. */
  from?: string;
  /** RFC 3339 date-time or date-only end of the usage window. */
  to?: string;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Attributed external or in-bundle resource referenced by an OKF concept (§5.1).
 */
export interface Source {
  /** Absolute URL, in-bundle path (§6.2), or scope descriptor. */
  resource: string;
  /** Optional stable citation key for Markdown footnote attribution (`[^id]`). */
  id?: string;
  /** Human-readable label for the cited resource. */
  title?: string;
  /** Actor who created the source (§7). */
  author?: string;
  /** Coarse adoption/liveness count during `usage_window`. */
  usage_count?: number;
  /** RFC 3339 date-time or date-only when the source last changed. */
  last_modified?: string;
  /** Optional per-source override of the top-level `usage_window`. */
  usage_window?: UsageWindow;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Provenance metadata detailing the actor and time of the last meaningful content change (§5.2).
 */
export interface Generated {
  /** Actor identifier (§7), e.g. `reference_agent/gemini-2.5-pro` or `human:alice`. */
  by: string;
  /** RFC 3339 date-time or date-only timestamp of the last meaningful change. */
  at?: string;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Verification trust tier derived from current `verified` events (§5.3).
 * - `unverified`: No current verification event (`verified.at >= generated.at`).
 * - `machine-confirmed`: Current events exist from non-`human:` actors only.
 * - `human-reviewed`: At least one current event is from a `human:<id>` actor.
 */
export type TrustTier = 'unverified' | 'machine-confirmed' | 'human-reviewed';

/**
 * An individual verification event recording an actor confirming the concept (§5.2).
 */
export interface Verified {
  /** Actor identifier (§7) of the verifying actor. */
  by: string;
  /** RFC 3339 date-time or date-only timestamp of verification. */
  at: string;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Typed parameter hole declared by an Attested Computation concept (§10.2).
 */
export interface Parameter {
  /** Parameter name bound according to `runtime`. */
  name: string;
  /** Parameter type (e.g. `string`, `integer`, `number`, `boolean`, `date`, `timestamp`). */
  type: string;
  /** Whether the parameter must be supplied by the caller (defaults to `false`). */
  required?: boolean;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Executor contract specifying how to run an Attested Computation and what receipt fields to return (§10.2).
 */
export interface Executor {
  /** Path (§6.2) or URI to run instructions, Skill, or code. */
  resource?: string;
  /** List of field names the execution receipt must contain. */
  receipt?: string[];
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Deterministic attester contract verifying an execution receipt (§10.2).
 */
export interface Attester {
  /** Path (§6.2) or URI to deterministic verification code (no LLM). */
  resource?: string;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Frontmatter metadata schema for OKF v0.3 concept markdown documents (§4.1, §5, §10).
 */
export interface Frontmatter {
  /** Required non-empty OKF concept type descriptor (e.g. `Metric`, `Attested Computation`). */
  type: string;
  /** Optional human-readable display name. */
  title?: string;
  /** Optional one-sentence summary of the concept. */
  description?: string;
  /** Optional canonical URI or in-bundle path (§6.2) of the underlying asset. */
  resource?: string;
  /** Optional list of classification tags. */
  tags?: string[];
  /** Optional list of provenance sources (§5.1). */
  sources?: Source[];
  /** Optional top-level usage window sibling of `sources` (§5.1). */
  usage_window?: UsageWindow;
  /** Optional generation provenance metadata (§5.2). */
  generated?: Generated;
  /** Optional verification attestations (single entry or array of entries, §5.2). */
  verified?: Verified | Verified[];
  /** Lifecycle status (`draft | stable | deprecated`, or custom string). Defaults to `'stable'`. */
  status?: ConceptStatus;
  /** Optional path (§6.2) to the replacement concept when `status: deprecated` (§5.4). */
  superseded_by?: string;
  /** Optional RFC 3339 date-time or date-only instant on or after which the concept is stale (§5.5). */
  stale_after?: string;
  /** Runtime identifier for Attested Computation concepts (§10.2). */
  runtime?: string;
  /** Typed parameter declarations for Attested Computation concepts (§10.2). */
  parameters?: Parameter[];
  /** Optional path (§6.2) to an external computation file (§10.3). */
  computation?: string;
  /** Optional executor contract (§10.2). */
  executor?: Executor;
  /** Optional deterministic attester contract (§10.2). */
  attester?: Attester;
  /** Arbitrary extension keys permitted at all levels (§4.1). */
  [key: string]: unknown;
}

/**
 * Bundle metadata frontmatter permitted on a bundle-root `index.md` (§8.1).
 */
export interface BundleMetadata {
  /** OKF specification version used by the bundle (e.g. `"0.3"`). */
  okf_version?: string;
  /** Display name for the bundle. */
  title?: string;
  /** One-sentence description of bundle scope and when to use it. */
  description?: string;
  /** SPDX license expression or path (§6.2) to a license file in the bundle. */
  license?: string;
  /** Arbitrary extension keys permitted at all levels (§4.1, §8.1). */
  [key: string]: unknown;
}

/**
 * In-memory representation of an Open Knowledge Format (OKF v0.3) concept document.
 */
export interface Concept {
  /** Unique concept identifier (bundle-relative path without `.md` suffix, §2). */
  id: string;
  /** Bundle-relative file path where the concept markdown file is located. */
  filepath: string;
  /** Validated frontmatter metadata. */
  frontmatter: Frontmatter;
  /** Markdown body content without frontmatter delimiters. */
  body: string;
}

/**
 * Validates an actor identifier following OKF v0.3 conventions (§7).
 *
 * Supported forms:
 * - `<producer>/<version>` (e.g. `reference_agent/gemini-2.5-pro`, `agent/v1.0.0`)
 * - `<scheme>:<id>` (e.g. `human:alice`, `team:finance-fpa`, `process:ci-build`, or custom schemes)
 */
export const ActorSchema: z.ZodType<string> = z
  .string()
  .regex(
    /^(?:[a-zA-Z0-9._-]+\/[a-zA-Z0-9._+-]+|[a-zA-Z][a-zA-Z0-9+.-]*:[^\s|]+)$/,
    'Actor must follow <producer>/<version> or <scheme>:<id>'
  );

/**
 * Validates calendar date components (year, month, day) without JS Date rollover.
 */
function isValidCalendarDate(
  year: number,
  month: number,
  day: number
): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Parses an OKF v0.3 timestamp (`YYYY-MM-DD` or RFC 3339 `date-time`) into UTC epoch milliseconds.
 * Per §5, date-only values represent the start of that day in UTC (`T00:00:00.000Z`).
 * Strictly rejects out-of-range calendar dates, clock times, and timezone offsets (no JS rollover).
 *
 * @param value - Timestamp string to parse.
 * @returns Epoch milliseconds, or `NaN` if the value is not a valid OKF timestamp.
 */
export function parseOkfTimestampMs(value?: string): number {
  if (!value || typeof value !== 'string') return NaN;
  const trimmed = value.trim();

  const dateOnly = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    if (!isValidCalendarDate(year, month, day)) return NaN;
    return Date.UTC(year, month - 1, day);
  }

  const dt = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/
  );
  if (!dt) return NaN;

  const year = Number(dt[1]);
  const month = Number(dt[2]);
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = Number(dt[6]);

  if (!isValidCalendarDate(year, month, day)) return NaN;
  if (hour > 23 || minute > 59 || second > 60) return NaN;

  if (!dt[8]) {
    const offHour = Number(dt[10]);
    const offMin = Number(dt[11]);
    if (offHour > 23 || offMin > 59) return NaN;
  }

  const normalized = trimmed.replace(' ', 'T');
  return Date.parse(normalized);
}

/**
 * Validates an RFC 3339 date-time string (with required offset) or converts a `Date` to ISO-8601.
 */
export const IsoDateTimeSchema: z.ZodType<string> = z.union([
  z.string().datetime({ offset: true }),
  z
    .string()
    .regex(
      /^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/,
      'Invalid RFC 3339 date-time timestamp'
    )
    .refine(
      (s) => !Number.isNaN(parseOkfTimestampMs(s)),
      'Invalid RFC 3339 date-time timestamp'
    ),
  z.date().transform((d) => d.toISOString()),
]);

/**
 * Validates calendar date strings in strict RFC 3339 `full-date` (`YYYY-MM-DD`) format.
 */
export const DateOnlySchema: z.ZodType<string> = z
  .string()
  .date('Date must follow YYYY-MM-DD format');

/**
 * Validates any OKF v0.3 timestamp (§5): RFC 3339 `date-time` with offset,
 * RFC 3339 `full-date` (`YYYY-MM-DD`), or a YAML-native `Date` instance.
 */
export const OkfTimestampSchema: z.ZodType<string> = z.union([
  DateOnlySchema,
  IsoDateTimeSchema,
]);

/**
 * Validates an optional temporal usage window (`{ from, to }`, §5.1).
 */
export const UsageWindowSchema: z.ZodType<UsageWindow> = z
  .object({
    from: OkfTimestampSchema.optional(),
    to: OkfTimestampSchema.optional(),
  })
  .passthrough();

/**
 * Validates source citations and provenance attribution entries (§5.1).
 */
export const SourceSchema: z.ZodType<Source> = z
  .object({
    resource: z.string().min(1),
    id: z.string().optional(),
    title: z.string().optional(),
    author: ActorSchema.optional(),
    usage_count: z.number().int().nonnegative().optional(),
    last_modified: OkfTimestampSchema.optional(),
    usage_window: UsageWindowSchema.optional(),
  })
  .passthrough();

/**
 * Validates generation metadata recording the synthesizing actor and timestamp (§5.2).
 */
export const GeneratedSchema: z.ZodType<Generated> = z
  .object({
    by: ActorSchema,
    at: OkfTimestampSchema.optional(),
  })
  .passthrough();

/**
 * Validates derived trust tier enumeration values (§5.3).
 */
export const TrustTierSchema: z.ZodType<TrustTier> = z.enum([
  'unverified',
  'machine-confirmed',
  'human-reviewed',
]);

/**
 * Validates an individual concept verification event (§5.2).
 */
export const VerifiedEntrySchema: z.ZodType<Verified> = z
  .object({
    by: ActorSchema,
    at: OkfTimestampSchema,
  })
  .passthrough();

/**
 * Validates verification attestations formatted as either a single entry or an array of entries (§5.2).
 */
export const NormalizedVerifiedSchema: z.ZodType<Verified | Verified[]> =
  z.union([VerifiedEntrySchema, z.array(VerifiedEntrySchema)]);

/**
 * Validates a typed parameter declaration on an Attested Computation (§10.2).
 */
export const ParameterSchema: z.ZodType<Parameter> = z
  .object({
    name: z.string().min(1),
    type: z.string().min(1),
    required: z.boolean().optional().default(false),
  })
  .passthrough();

/**
 * Validates an executor contract on an Attested Computation (§10.2).
 */
export const ExecutorSchema: z.ZodType<Executor> = z
  .object({
    resource: z.string().min(1).optional(),
    receipt: z.array(z.string()).optional(),
  })
  .passthrough();

/**
 * Validates a deterministic attester contract on an Attested Computation (§10.2).
 */
export const AttesterSchema: z.ZodType<Attester> = z
  .object({
    resource: z.string().min(1).optional(),
  })
  .passthrough();

/**
 * Validates bundle metadata frontmatter on a bundle-root `index.md` (§8.1).
 */
export const BundleMetadataSchema: z.ZodType<BundleMetadata> = z
  .object({
    okf_version: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    license: z.string().optional(),
  })
  .passthrough();

/**
 * Known lifecycle status values defined by OKF v0.3 (§5.4).
 */
export const KNOWN_STATUSES: readonly KnownStatus[] = [
  'draft',
  'stable',
  'deprecated',
] as const;

/**
 * Comprehensive Zod schema validating OKF v0.3 frontmatter metadata.
 *
 * Passthrough validation is enabled at all levels so extension keys (`x-*`) are preserved (§4.1).
 * Unknown `status` strings are preserved without rejection (§5.4, §11.2).
 */
export const FrontmatterSchema: z.ZodType<Frontmatter> = z
  .object({
    type: z.string().min(1, 'type must be a non-empty string'),
    title: z.string().optional(),
    description: z.string().optional(),
    resource: z.string().optional(),
    tags: z.array(z.string()).optional(),
    sources: z.array(SourceSchema).optional(),
    usage_window: UsageWindowSchema.optional(),
    generated: GeneratedSchema.optional(),
    verified: NormalizedVerifiedSchema.optional(),
    status: z.string().min(1).default('stable'),
    superseded_by: z.string().optional(),
    stale_after: OkfTimestampSchema.optional(),
    runtime: z.string().optional(),
    parameters: z.array(ParameterSchema).optional(),
    computation: z.string().optional(),
    executor: ExecutorSchema.optional(),
    attester: AttesterSchema.optional(),
  })
  .passthrough();

/**
 * Sanitizes text for safe interpolation inside Markdown links, list items, and log entries.
 * Escapes pipe characters (`|`) and collapses carriage returns / newlines to single spaces.
 *
 * @param text - The raw text string to sanitize.
 * @returns Sanitized single-line string safe for Markdown rendering.
 */
export function sanitizeMarkdownCell(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * Normalizes verification metadata into an array of {@link Verified} entries.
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

/**
 * Determines whether a concept document is fresh according to its `stale_after` instant (§5.5).
 *
 * - Absent, empty, or null `stale_after` → `true` (fresh).
 * - Date-only `YYYY-MM-DD` → start of that day in UTC (`T00:00:00.000Z`, §5).
 * - Unparseable `stale_after` → `false` (MUST NOT be treated as fresh, §5.5).
 * - Concept is stale when `now >= stale_after` (fresh iff `now < stale_after`).
 *
 * @param stale_after - RFC 3339 date-time or `YYYY-MM-DD` string.
 * @param now - Reference instant (defaults to current time).
 * @returns `true` if fresh, `false` if stale or malformed.
 */
export function isFresh(
  stale_after?: string | null,
  now: Date = new Date()
): boolean {
  if (stale_after === undefined || stale_after === null || stale_after === '') {
    return true;
  }
  const expirationMs = parseOkfTimestampMs(stale_after);
  if (isNaN(expirationMs)) return false;
  return now.getTime() < expirationMs;
}

/** Backward compatibility alias for {@link SourceSchema}. */
export const OKFSourceSchema: z.ZodType<Source> = SourceSchema;

/** Backward compatibility alias for {@link GeneratedSchema}. */
export const OKFGeneratedSchema: z.ZodType<Generated> = GeneratedSchema;

/** Backward compatibility alias for {@link VerifiedEntrySchema}. */
export const OKFVerifiedSchema: z.ZodType<Verified> = VerifiedEntrySchema;

/** Backward compatibility alias for {@link ExecutorSchema}. */
export const OKFExecutorSchema: z.ZodType<Executor> = ExecutorSchema;

/** Backward compatibility alias for {@link AttesterSchema}. */
export const OKFAttesterSchema: z.ZodType<Attester> = AttesterSchema;

/** Backward compatibility alias for {@link FrontmatterSchema}. */
export const OKFFrontmatterSchema: z.ZodType<Frontmatter> = FrontmatterSchema;

/** Backward compatibility alias for {@link Source}. */
export type OKFSource = Source;

/** Backward compatibility alias for {@link Generated}. */
export type OKFGenerated = Generated;

/** Backward compatibility alias for {@link Verified}. */
export type OKFVerified = Verified;

/** Backward compatibility alias for {@link Frontmatter}. */
export type OKFFrontmatter = Frontmatter;

/** Backward compatibility alias for {@link Concept}. */
export type OKFConcept = Concept;
