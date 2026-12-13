/**
 * @fileoverview Universal knowledge graph construction, traversal, and dependency resolution (OKF v0.3).
 *
 * Implements directed graph modeling of OKF concepts, extracting cross-document Markdown links
 * (inline and reference-style, §6.1) and frontmatter path fields (§6.2, §6.4), determining
 * upstream/downstream dependencies, and executing multi-hop neighborhood queries.
 *
 * @packageDocumentation
 */

import type { Concept } from './schema.js';
import type { ConceptFilter } from './filter.js';
import { filterConcepts } from './filter.js';

export type { ConceptFilter };
export { filterConcepts };

/**
 * Directed edge connecting two concepts within a {@link KnowledgeGraph}.
 */
export interface GraphEdge {
  /** Unique edge identifier formatted as `<sourceId>-><targetId>`. */
  id: string;
  /** Concept ID of the originating document. */
  source: string;
  /** Concept ID of the targeted referenced document. */
  target: string;
  /** Optional link text or field descriptor label. */
  label?: string;
  /** Origin of the edge: a Markdown body link (§6.1) or a frontmatter path field (§6.4). */
  kind?: 'link' | 'path-field';
  /** Frontmatter field name when `kind === 'path-field'` (e.g. `'superseded_by'`, `'sources'`). */
  field?: string;
}

/**
 * OKF v0.3 Knowledge Graph containing indexed concept nodes and directed connection edges.
 */
export interface KnowledgeGraph {
  /** Specification version indicator. */
  version: '0.3';
  /** Array of concept nodes in the graph. */
  nodes: Concept[];
  /** Array of directed edges representing references between concepts. */
  edges: GraphEdge[];
}

/**
 * Options controlling graph construction and path-field resolution (§6.2, §12.1).
 */
export interface BuildGraphOptions {
  /**
   * Declared bundle `okf_version` (from bundle-root `index.md`).
   * When absent or `< '0.3'`, bare path fields fall back to bundle-root resolution (§12.1).
   */
  okfVersion?: string;
}

/**
 * Resolves a relative or root-relative link target against a source document's filepath using POSIX semantics (§6).
 *
 * Decodes percent-encoded URI references and strips trailing `.md` extensions for canonical concept IDs.
 *
 * @param fromFile - Source document path (e.g. `'concepts/network/tcp.md'`).
 * @param targetLink - Relative or root-relative target link (e.g. `'../protocols/ip.md'`, `'/tables/orders.md'`).
 * @returns Resolved canonical concept ID (e.g. `'concepts/protocols/ip'`).
 */
export function resolveRelativePosix(
  fromFile: string,
  targetLink: string
): string {
  const cleanFrom = fromFile.replace(/\\/g, '/').replace(/^\.\//, '');
  const fromDirParts = cleanFrom.split('/');
  fromDirParts.pop(); // remove file name

  const cleanTarget = targetLink.replace(/\\/g, '/');
  let targetPathOnly = cleanTarget.split(/[?#]/)[0];
  try {
    targetPathOnly = decodeURIComponent(targetPathOnly);
  } catch {
    // Keep raw target if percent-encoding is malformed
  }
  const targetParts = targetPathOnly.split('/');

  if (targetPathOnly.startsWith('/')) {
    fromDirParts.length = 0;
  }

  for (const part of targetParts) {
    if (part === '.' || part === '') continue;
    if (part === '..') {
      if (
        fromDirParts.length > 0 &&
        fromDirParts[fromDirParts.length - 1] !== '..'
      ) {
        fromDirParts.pop();
      } else {
        fromDirParts.push('..');
      }
    } else {
      fromDirParts.push(part);
    }
  }

  const resolved = fromDirParts.join('/');
  return resolved.endsWith('.md') ? resolved.slice(0, -3) : resolved;
}

/**
 * Checks whether a target string has an external URI scheme (e.g. `https:`, `mailto:`) or protocol-relative prefix.
 */
function isExternalUri(target: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target.trim());
}

/**
 * Strips CommonMark fenced code blocks and inline code spans so example links inside code
 * do not produce phantom graph edges (§6.1).
 */
function stripCodeFromMarkdown(body: string): string {
  const lines = body.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    if (inFence) {
      const closeMatch = line.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);
      if (
        closeMatch &&
        closeMatch[1][0] === fenceChar &&
        closeMatch[1].length >= fenceLen
      ) {
        inFence = false;
      }
      continue;
    }

    const backtickOpen = line.match(/^ {0,3}(`{3,})[^`]*$/);
    const tildeOpen = !backtickOpen ? line.match(/^ {0,3}(~{3,})/) : null;
    const openFence = backtickOpen?.[1] ?? tildeOpen?.[1];
    if (openFence) {
      inFence = true;
      fenceChar = openFence[0];
      fenceLen = openFence.length;
      continue;
    }

    // Strip inline code spans (`...`) on non-fenced lines
    out.push(line.replace(/`[^`\n]+`/g, ''));
  }

  return out.join('\n');
}

/**
 * Extracts all in-bundle Markdown links (inline `[label](path.md)`, full/collapsed reference links
 * `[label][ref]` / `[label][]`, and shortcut reference links `[ref]`) from a document body (§6.1).
 *
 * Ignores code blocks, inline code, images (`![]()`), footnote definitions (`[^id]:`),
 * external URLs (`http://`, `https:`, `mailto:`), and non-`.md` targets.
 *
 * @param body - The markdown body text.
 * @returns Array of extracted `{ link, label }` records.
 */
export function extractMarkdownLinks(
  body: string
): { link: string; label: string }[] {
  const cleanedBody = stripCodeFromMarkdown(body);
  const matches: { link: string; label: string }[] = [];

  const pushIfValid = (rawLabel: string, rawTarget: string): void => {
    const trimmed = rawTarget.trim();
    const unbracketed =
      trimmed.startsWith('<') && trimmed.includes('>')
        ? trimmed.slice(1, trimmed.indexOf('>')).trim()
        : trimmed;
    const targetUrl = unbracketed.split(/\s+/)[0];

    if (!targetUrl || isExternalUri(targetUrl)) {
      return;
    }

    const pathOnly = targetUrl.split(/[?#]/)[0];
    if (!pathOnly.endsWith('.md')) {
      return;
    }

    matches.push({ label: rawLabel.trim(), link: targetUrl });
  };

  // 1. Inline links: [label](target)
  const inlineRegex = /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = inlineRegex.exec(cleanedBody)) !== null) {
    pushIfValid(m[1], m[2]);
  }

  // 2. Reference link definitions: [ref]: <target> or [ref]: target (excluding GFM footnotes [^id]:)
  const refDefs = new Map<string, string>();
  const refDefRegex = /^ {0,3}\[(?!\^)([^\]]+)\]:[ \t]+(<[^>]+>|\S+)/gm;
  while ((m = refDefRegex.exec(cleanedBody)) !== null) {
    refDefs.set(m[1].trim().toLowerCase(), m[2]);
  }

  if (refDefs.size > 0) {
    // 2a. Full / collapsed reference links: [label][ref] or [label][]
    const refLinkRegex = /(?<!!)\[([^\]]+)\]\[([^\]]*)\]/g;
    while ((m = refLinkRegex.exec(cleanedBody)) !== null) {
      const label = m[1];
      const refKey = (m[2] || label).trim().toLowerCase();
      const target = refDefs.get(refKey);
      if (target) {
        pushIfValid(label, target);
      }
    }

    // 2b. Shortcut reference links: [ref] not followed by (, [, or :
    const bodyWithoutDefLines = cleanedBody.replace(
      /^ {0,3}\[(?!\^)([^\]]+)\]:[ \t]+(?:<[^>]+>|\S+).*$/gm,
      ''
    );
    const shortcutRegex = /(?<![![\]])\[([^\]^][^\]]*)\](?![([:])/g;
    while ((m = shortcutRegex.exec(bodyWithoutDefLines)) !== null) {
      const label = m[1];
      const target = refDefs.get(label.trim().toLowerCase());
      if (target) {
        pushIfValid(label, target);
      }
    }
  }

  return matches;
}

/**
 * Extracts all frontmatter path fields (§6.2) from a concept for bundle graph edge construction (§6.4).
 */
function extractPathFields(
  concept: Concept
): { field: string; value: string }[] {
  const fm = concept.frontmatter;
  const fields: { field: string; value: string }[] = [];

  const add = (field: string, val?: string): void => {
    if (typeof val === 'string' && val.trim() !== '') {
      fields.push({ field, value: val.trim() });
    }
  };

  add('resource', fm.resource);
  // §5.4: superseded_by is only meaningful for deprecated concepts
  if (fm.status === 'deprecated') {
    add('superseded_by', fm.superseded_by);
  }
  add('computation', fm.computation);
  add('executor.resource', fm.executor?.resource);
  add('attester.resource', fm.attester?.resource);

  if (Array.isArray(fm.sources)) {
    for (const src of fm.sources) {
      add('sources', src.resource);
    }
  }

  return fields;
}

/**
 * Parses `<major>.<minor>` from `okfVersion` and enables v0.2 bare-path fallback
 * when the version is absent or `< 0.3` (§12.1).
 */
function shouldAllowV2Fallback(okfVersion?: string): boolean {
  if (!okfVersion || okfVersion.trim() === '') return true;
  const match = okfVersion.trim().match(/^v?(\d+)\.(\d+)(?:[.-].*)?$/i);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major === 0 && minor < 3;
}

/**
 * Constructs a {@link KnowledgeGraph} (OKF v0.3) from an array of concept documents by parsing
 * both inter-document Markdown links (§6.1) and frontmatter path fields (§6.2, §6.4).
 *
 * @param concepts - Array of concept documents to index into the graph.
 * @param options - Optional graph construction settings (e.g. `okfVersion` for v0.2 fallback).
 * @returns A fully constructed {@link KnowledgeGraph}.
 */
export function buildGraph(
  concepts: Concept[],
  options?: BuildGraphOptions
): KnowledgeGraph {
  const nodeMap = new Map<string, Concept>();
  for (const c of concepts) {
    nodeMap.set(c.id, c);
    nodeMap.set(c.filepath, c);
    if (c.filepath.endsWith('.md')) {
      nodeMap.set(c.filepath.slice(0, -3), c);
    }
  }

  const allowV2Fallback = shouldAllowV2Fallback(options?.okfVersion);

  const edges: GraphEdge[] = [];
  const edgeSet = new Set<string>();

  const addEdge = (
    sourceConcept: Concept,
    targetConcept: Concept,
    edgeMeta: { label?: string; kind: 'link' | 'path-field'; field?: string }
  ): void => {
    if (targetConcept.id === sourceConcept.id) return;
    const dedupKey = `${sourceConcept.id}->${targetConcept.id}::${edgeMeta.kind}::${edgeMeta.field ?? ''}`;
    if (edgeSet.has(dedupKey)) return;
    edgeSet.add(dedupKey);
    edges.push({
      id: `${sourceConcept.id}->${targetConcept.id}`,
      source: sourceConcept.id,
      target: targetConcept.id,
      label: edgeMeta.label,
      kind: edgeMeta.kind,
      field: edgeMeta.field,
    });
  };

  for (const concept of concepts) {
    // 1. Markdown body links (§6.1)
    const links = extractMarkdownLinks(concept.body);
    for (const link of links) {
      const resolved = resolveRelativePosix(concept.filepath, link.link);
      if (resolved === '..' || resolved.startsWith('../')) continue; // Outside bundle root (§6)
      const targetConcept = nodeMap.get(resolved);
      if (targetConcept) {
        addEdge(concept, targetConcept, { label: link.label, kind: 'link' });
      }
    }

    // 2. Frontmatter path fields (§6.2, §6.4)
    const pathFields = extractPathFields(concept);
    for (const pf of pathFields) {
      if (isExternalUri(pf.value)) continue;
      // Only .md targets can resolve to a concept (§6.1, §6.4); avoids matching directories or scope descriptors (§5.1)
      const pathOnly = pf.value.split(/[?#]/)[0];
      if (!pathOnly.endsWith('.md')) continue;

      let resolved = resolveRelativePosix(concept.filepath, pf.value);
      let targetConcept =
        resolved === '..' || resolved.startsWith('../')
          ? undefined
          : nodeMap.get(resolved);

      // §12.1 fallback: bare path fields in v0.2 or unversioned bundles may resolve from bundle root
      if (!targetConcept && allowV2Fallback && !pf.value.startsWith('/')) {
        const rootResolved = resolveRelativePosix('index.md', `/${pf.value}`);
        if (rootResolved !== '..' && !rootResolved.startsWith('../')) {
          resolved = rootResolved;
          targetConcept = nodeMap.get(resolved);
        }
      }

      if (targetConcept) {
        addEdge(concept, targetConcept, {
          label: pf.field,
          kind: 'path-field',
          field: pf.field,
        });
      }
    }
  }

  return {
    version: '0.3',
    nodes: concepts,
    edges,
  };
}

/**
 * Retrieves all concepts that the given concept directly references (outward dependencies).
 *
 * @param graph - The knowledge graph.
 * @param conceptId - Originating concept ID.
 * @returns Deduplicated array of target {@link Concept} objects.
 */
export function getDependencies(
  graph: KnowledgeGraph,
  conceptId: string
): Concept[] {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const depIds = Array.from(
    new Set(
      graph.edges.filter((e) => e.source === conceptId).map((e) => e.target)
    )
  );
  return depIds.map((id) => nodeMap.get(id)!).filter(Boolean);
}

/**
 * Retrieves all concepts that reference the given concept directly (inward dependents / consumers).
 *
 * @param graph - The knowledge graph.
 * @param conceptId - Target concept ID.
 * @returns Deduplicated array of source {@link Concept} objects.
 */
export function getDependents(
  graph: KnowledgeGraph,
  conceptId: string
): Concept[] {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const dependentIds = Array.from(
    new Set(
      graph.edges.filter((e) => e.target === conceptId).map((e) => e.source)
    )
  );
  return dependentIds.map((id) => nodeMap.get(id)!).filter(Boolean);
}

/**
 * Retrieves neighboring concepts reachable from `conceptId` within a specified hop depth and direction.
 *
 * @param graph - The knowledge graph to traverse.
 * @param conceptId - Starting root concept ID.
 * @param options - Traversal options controlling search depth and direction (`both`, `outgoing`, `incoming`).
 * @returns Array of reached neighbor {@link Concept} objects.
 */
export function getNeighbors(
  graph: KnowledgeGraph,
  conceptId: string,
  options: { depth?: number; direction?: 'both' | 'outgoing' | 'incoming' } = {}
): Concept[] {
  const depth = options.depth ?? 1;
  const direction = options.direction ?? 'both';
  const visited = new Set<string>([conceptId]);
  let currentLevel = new Set<string>([conceptId]);

  for (let d = 0; d < depth; d++) {
    const nextLevel = new Set<string>();
    for (const id of currentLevel) {
      for (const edge of graph.edges) {
        if (
          (direction === 'both' || direction === 'outgoing') &&
          edge.source === id
        ) {
          if (!visited.has(edge.target)) {
            visited.add(edge.target);
            nextLevel.add(edge.target);
          }
        }
        if (
          (direction === 'both' || direction === 'incoming') &&
          edge.target === id
        ) {
          if (!visited.has(edge.source)) {
            visited.add(edge.source);
            nextLevel.add(edge.source);
          }
        }
      }
    }
    currentLevel = nextLevel;
  }

  visited.delete(conceptId);
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  return Array.from(visited)
    .map((id) => nodeMap.get(id)!)
    .filter(Boolean);
}
