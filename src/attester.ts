/**
 * @fileoverview Evaluator and verifier for OKF v0.3 "Attested Computation" concepts (§10).
 *
 * Inspects concept frontmatter and body to validate that runtime, attester, and sanctioned
 * computation (external file path or inline fenced code block under `# Computation`) are present.
 *
 * @packageDocumentation
 */

import type { Concept } from './schema.js';
import { isFresh } from './timestamp.js';

/**
 * Result of evaluating an Attested Computation concept (§10).
 */
export interface AttestationResult {
  /** Indicates whether the concept satisfies all Attested Computation requirements. */
  passed: boolean;
  /** Identifier of the concept evaluated. */
  conceptId: string;
  /** Declared runtime identifier (e.g. `'bigquery'`, `'dbt'`, `'python'`). */
  runtime?: string;
  /** Whether the computation was located via an external file path or inline fenced block. */
  computationSource?: 'file' | 'inline';
  /** Path field value when `frontmatter.computation` is used. */
  computationPath?: string;
  /** Extracted source code when an inline fenced code block under `Computation` is used. */
  computationCode?: string;
  /** Path or URI of the configured deterministic attester (`attester.resource`). */
  attesterResource?: string;
  /** Path or URI of the configured executor (`executor.resource`), if any. */
  executorResource?: string;
  /** Expected receipt fields declared in `executor.receipt`, if any. */
  receiptFields?: string[];
  /** `true` if `stale_after` has passed (`now >= stale_after`). */
  stale?: boolean;
  /** Non-fatal warnings (e.g. staleness warning per §10.5). */
  warnings?: string[];
  /** Human-readable status or diagnostic explanation message. */
  message: string;
}

/**
 * Extracts the first fenced code block within the section headed by an ATX `Computation` heading
 * at any level (`# Computation` through `###### Computation`), ending at the next heading of the
 * same or higher level (§10.3).
 *
 * @param body - Markdown body text of the concept.
 * @returns Extracted code block content, or `undefined` if no matching section/block exists.
 */
export function extractInlineComputation(body: string): string | undefined {
  const lines = body.split(/\r?\n/);
  let sectionLevel = 0;
  let inSection = false;
  let inFence = false;
  let capturing = false;
  let fenceChar = '';
  let fenceLen = 0;
  const codeLines: string[] = [];

  for (const line of lines) {
    if (inFence) {
      const closeMatch = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        inFence = false;
        if (capturing) {
          return codeLines.join('\n');
        }
        continue;
      }
      if (capturing) {
        codeLines.push(line);
      }
      continue;
    }

    // Track CommonMark fenced code blocks across the entire document so headings
    // inside earlier code blocks cannot falsely match `# Computation`.
    const backtickOpen = line.match(/^ {0,3}(`{3,})[^`]*$/);
    const tildeOpen = !backtickOpen ? line.match(/^ {0,3}(~{3,})/) : null;
    const openFence = backtickOpen?.[1] ?? tildeOpen?.[1];
    if (openFence) {
      inFence = true;
      fenceChar = openFence[0];
      fenceLen = openFence.length;
      capturing = inSection;
      codeLines.length = 0;
      continue;
    }

    const headingMatch = line.match(
      /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#*)?[ \t]*$/
    );
    if (headingMatch) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2].trim();
      if (!inSection && headingText === 'Computation') {
        inSection = true;
        sectionLevel = level;
        continue;
      }
      if (inSection && level <= sectionLevel) {
        return undefined;
      }
    }
  }

  return undefined;
}

/**
 * Evaluates whether an OKF concept qualifies as a conformant Attested Computation (§10.2, §10.3).
 *
 * Requirements:
 * - `frontmatter.type === 'Attested Computation'`
 * - Non-empty `frontmatter.runtime`
 * - Non-empty `frontmatter.attester.resource`
 * - Either `frontmatter.computation` (path field) OR an inline fenced code block under `# Computation`
 *
 * @param concept - Concept document to evaluate.
 * @param options - Optional evaluation context (`now` for freshness check).
 * @returns An {@link AttestationResult} recording success, extracted contract details, or failure reason.
 */
export function evaluateAttestedComputation(
  concept: Concept,
  options?: { now?: Date }
): AttestationResult {
  const fm = concept.frontmatter;

  if (fm.type !== 'Attested Computation') {
    return {
      passed: false,
      conceptId: concept.id,
      message: `Concept type '${fm.type}' is not an Attested Computation`,
    };
  }

  if (!fm.runtime || fm.runtime.trim() === '') {
    return {
      passed: false,
      conceptId: concept.id,
      message: 'Missing required frontmatter runtime field (§10.2)',
    };
  }

  if (!fm.attester?.resource || fm.attester.resource.trim() === '') {
    return {
      passed: false,
      conceptId: concept.id,
      runtime: fm.runtime,
      message: 'Missing required frontmatter attester.resource field (§10.2)',
    };
  }

  let computationSource: 'file' | 'inline';
  let computationPath: string | undefined;
  let computationCode: string | undefined;

  if (fm.computation && fm.computation.trim() !== '') {
    computationSource = 'file';
    computationPath = fm.computation;
  } else {
    const inlineCode = extractInlineComputation(concept.body);
    if (inlineCode === undefined || inlineCode.trim() === '') {
      return {
        passed: false,
        conceptId: concept.id,
        runtime: fm.runtime,
        attesterResource: fm.attester.resource,
        message:
          'Missing computation: provide frontmatter.computation path or a non-empty fenced code block under a "Computation" heading (§10.3)',
      };
    }
    computationSource = 'inline';
    computationCode = inlineCode;
  }

  const stale = !isFresh(fm.stale_after, options?.now);
  const warnings: string[] = [];
  if (stale) {
    warnings.push(
      `Concept is stale (stale_after: ${fm.stale_after}); verify definition before trusting attested values (§10.5)`
    );
  }

  return {
    passed: true,
    conceptId: concept.id,
    runtime: fm.runtime,
    computationSource,
    computationPath,
    computationCode,
    attesterResource: fm.attester.resource,
    executorResource: fm.executor?.resource,
    receiptFields: fm.executor?.receipt,
    stale,
    warnings: warnings.length > 0 ? warnings : undefined,
    message: `Attestation ready (runtime: ${fm.runtime}, source: ${computationSource}, attester: ${fm.attester.resource})`,
  };
}
