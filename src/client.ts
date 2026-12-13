/**
 * @fileoverview High-level client API orchestrating OKF v0.3 concept lifecycle, querying, and graph traversal.
 *
 * The {@link Client} class integrates repositories, parsers, error handlers, and graph engines
 * into an ergonomic interface for reading, authoring, querying, and linking knowledge concepts.
 *
 * @packageDocumentation
 */

import matter from '@11ty/gray-matter';
import {
  BundleMetadataSchema,
  Concept,
  ConceptStatus,
  Frontmatter,
  FrontmatterSchema,
} from './schema.js';
import type { ConceptFilter } from './filter.js';
import { filterConcepts } from './filter.js';
import { Parser, GrayMatterParser } from './parser.js';
import {
  type Repository,
  hasHiddenSegment,
  isReservedFilename,
} from './repository.js';
import {
  BuildGraphOptions,
  KnowledgeGraph,
  buildGraph,
  getDependencies,
  getDependents,
  getNeighbors,
} from './graph.js';

/**
 * Options supplied when creating a new OKF v0.3 concept document via {@link Client.createConcept}.
 */
export interface CreateConceptOptions {
  /** Relative file path for the new concept markdown document (e.g. `'concepts/auth.md'`). */
  filepath: string;
  /** Human-readable title of the concept document. */
  title: string;
  /** OKF concept type (e.g. `'concept'`, `'Metric'`, `'Attested Computation'`). Defaults to `'concept'`. */
  type?: string;
  /** Optional summary description of the concept. */
  description?: string;
  /** Optional list of categorization tags. */
  tags?: string[];
  /** Lifecycle status of the concept (`'draft' | 'stable' | 'deprecated'`). Defaults to `'stable'`. */
  status?: ConceptStatus;
  /** Optional replacement concept path when `status: 'deprecated'` (§5.4). */
  superseded_by?: string;
  /** Optional stale expiration RFC 3339 date-time or `YYYY-MM-DD` date (§5.5). */
  stale_after?: string;
  /** Optional canonical resource URI or in-bundle path (§6.2). */
  resource?: string;
  /** Optional body content markdown. If omitted, a default `# <title>` heading is generated. */
  body?: string;
  /** When true, allows overwriting an existing document at `filepath`. */
  force?: boolean;
}

/**
 * Configuration options for initializing an OKF {@link Client} instance.
 */
export interface Config {
  /** The storage repository backend implementation. */
  repository: Repository;
  /** Optional frontmatter parser implementation. Defaults to {@link GrayMatterParser}. */
  parser?: Parser;
  /** Optional error callback invoked when malformed concepts fail parsing during batch traversal. */
  onError?: (path: string, error: unknown) => void;
  /** Optional callback invoked when non-concept `.md` files (missing frontmatter or `type`, §3.2) are skipped. */
  onSkip?: (path: string, reason: string) => void;
}

/**
 * Primary high-level interface for interacting with an OKF v0.3 knowledge repository.
 */
export class Client {
  readonly repository: Repository;
  readonly parser: Parser;
  readonly onError?: (path: string, error: unknown) => void;
  readonly onSkip?: (path: string, reason: string) => void;
  private readonly _hasCustomParser: boolean;
  private readonly _graphCache = new Map<string, KnowledgeGraph>();

  /**
   * Initializes a new OKF {@link Client}.
   *
   * @param config - Configuration settings and backend services.
   */
  constructor(config: Config) {
    this.repository = config.repository;
    this._hasCustomParser = config.parser !== undefined;
    this.parser = config.parser ?? new GrayMatterParser();
    this.onError = config.onError;
    this.onSkip = config.onSkip;
  }

  /** Clears the internal in-memory cache of constructed knowledge graphs. */
  clearCache(): void {
    this._graphCache.clear();
  }

  /**
   * Validates that a concept path does not target a reserved OKF filename (`index.md`, `log.md`, §3.1)
   * or traverse a dot-prefixed hidden path segment (§3.2).
   */
  private assertConceptPath(filepath: string): void {
    if (isReservedFilename(filepath)) {
      throw new Error(
        `Reserved OKF filename cannot be accessed as a concept: ${filepath} (§3.1)`
      );
    }
    if (hasHiddenSegment(filepath)) {
      throw new Error(
        `Dot-prefixed hidden path cannot be accessed as a concept: ${filepath} (§3.2)`
      );
    }
  }

  /**
   * Reads, parses, and validates a concept document from the repository.
   *
   * @param path - Relative file path to the concept document.
   * @returns A promise resolving to the validated {@link Concept}.
   * @throws Error if the path is reserved/hidden, cannot be found, or fails schema validation.
   */
  async getConcept(path: string): Promise<Concept> {
    this.assertConceptPath(path);
    const content = await this.repository.readConcept(path);
    const res = this.parser.parse(content, path);
    if (!res.valid || !res.concept) {
      throw new Error(
        `Invalid OKF concept at ${path}: ${res.errors?.join(', ') || 'Unknown parsing error'}`
      );
    }
    return res.concept;
  }

  /**
   * Serializes and writes an existing {@link Concept} back to the repository, invalidating graph cache.
   *
   * @param concept - The concept object to persist.
   */
  async saveConcept(concept: Concept): Promise<void> {
    this.assertConceptPath(concept.filepath);
    const raw = this.parser.stringify(concept);
    await this.repository.writeConcept(concept.filepath, raw);
    this.clearCache();
  }

  /**
   * Creates, validates, and persists a new concept document.
   *
   * @param options - Concept creation parameters.
   * @returns A promise resolving to the newly created {@link Concept}.
   * @throws Error if the path is reserved/hidden, the file exists (without `force`), or frontmatter validation fails.
   */
  async createConcept(options: CreateConceptOptions): Promise<Concept> {
    this.assertConceptPath(options.filepath);
    const exists = await this.repository.exists(options.filepath);
    if (exists && !options.force) {
      throw new Error(`Concept file already exists: ${options.filepath}`);
    }

    const rawFrontmatter: Record<string, unknown> = {
      type: options.type ?? 'concept',
      title: options.title,
    };

    if (options.description !== undefined) {
      rawFrontmatter.description = options.description;
    }
    if (options.tags !== undefined) {
      rawFrontmatter.tags = options.tags;
    }
    if (options.status !== undefined) {
      rawFrontmatter.status = options.status;
    }
    if (options.superseded_by !== undefined) {
      rawFrontmatter.superseded_by = options.superseded_by;
    }
    if (options.stale_after !== undefined) {
      rawFrontmatter.stale_after = options.stale_after;
    }
    if (options.resource !== undefined) {
      rawFrontmatter.resource = options.resource;
    }

    const validation = FrontmatterSchema.safeParse(rawFrontmatter);
    if (!validation.success) {
      const errMsgs = validation.error.issues.map(
        (i) => `${i.path.join('.')}: ${i.message}`
      );
      throw new Error(
        `Invalid OKF frontmatter for concept '${options.filepath}': ${errMsgs.join(', ')}`
      );
    }

    const frontmatter: Frontmatter = { ...validation.data };
    const body =
      options.body !== undefined
        ? options.body
        : `# ${options.title}\n\n${options.description || ''}`.trimEnd() + '\n';

    const conceptId = options.filepath.endsWith('.md')
      ? options.filepath.slice(0, -3)
      : options.filepath;

    const concept: Concept = {
      id: conceptId,
      filepath: options.filepath,
      frontmatter,
      body,
    };

    const raw = this.parser.stringify(concept);
    await this.repository.writeConcept(options.filepath, raw);
    this.clearCache();
    return concept;
  }

  /**
   * Recursively traverses and collects all valid OKF concept documents within an optional subpath.
   *
   * Per §3.2, `.md` files without frontmatter or without `type` are skipped via {@link onSkip}
   * without invoking {@link onError}. Malformed concept documents invoke {@link onError}.
   *
   * @param subpath - Optional directory subpath to scope traversal.
   * @returns Array of valid {@link Concept} objects.
   */
  async listAllConcepts(subpath?: string): Promise<Concept[]> {
    const visitedDirs = new Set<string>();
    const collect = async (dir?: string): Promise<string[]> => {
      const normDir = dir || '';
      if (visitedDirs.has(normDir)) return [];
      visitedDirs.add(normDir);

      const direct = await this.repository.listConcepts(dir);
      const subdirs = this.repository.listSubdirectories
        ? await this.repository.listSubdirectories(dir)
        : [];
      const allPaths = [...direct];
      for (const sub of subdirs) {
        const nestedDir = dir ? `${dir}/${sub}` : sub;
        const nestedPaths = await collect(nestedDir);
        for (const np of nestedPaths) {
          allPaths.push(np);
        }
      }
      return allPaths;
    };

    const paths = await collect(subpath);
    const concepts: Concept[] = [];
    for (const p of paths) {
      try {
        const content = await this.repository.readConcept(p);
        const res = this.parser.parse(content, p);
        if (res.valid && res.concept) {
          concepts.push(res.concept);
        } else if (res.isConcept === false) {
          this.onSkip?.(
            p,
            res.errors?.join(', ') || 'Not an OKF concept (missing type)'
          );
        } else {
          this.onError?.(
            p,
            new Error(
              `Invalid OKF concept at ${p}: ${res.errors?.join(', ') || 'Unknown parsing error'}`
            )
          );
        }
      } catch (err) {
        this.onError?.(p, err);
      }
    }
    return concepts;
  }

  /**
   * Queries concepts matching the provided {@link ConceptFilter}.
   * Delegates to `repository.queryConcepts` when no subpath or custom parser/callbacks are configured.
   *
   * @param filter - Concept criteria filter.
   * @param subpath - Optional directory subpath to scope search.
   * @returns Array of matching {@link Concept} objects.
   */
  async findConcepts(
    filter: ConceptFilter,
    subpath?: string
  ): Promise<Concept[]> {
    if (
      !subpath &&
      !this._hasCustomParser &&
      !this.onError &&
      !this.onSkip &&
      'queryConcepts' in this.repository &&
      typeof (this.repository as { queryConcepts?: unknown }).queryConcepts ===
        'function'
    ) {
      return await (
        this.repository as {
          queryConcepts: (f: ConceptFilter) => Promise<Concept[]>;
        }
      ).queryConcepts(filter);
    }
    const all = await this.listAllConcepts(subpath);
    return filterConcepts(all, filter);
  }

  /**
   * Reads `okf_version` from bundle-root `index.md` frontmatter if present (§8.1).
   */
  private async detectBundleOkfVersion(): Promise<string | undefined> {
    try {
      if (!(await this.repository.exists('index.md'))) return undefined;
      const raw = await this.repository.readConcept('index.md');
      if (!/^---[ \t]*\r?\n/.test(raw)) return undefined;
      const parsed = matter(raw);
      const res = BundleMetadataSchema.safeParse(parsed.data);
      return res.success ? res.data.okf_version : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * Constructs (or retrieves from cache) the directed {@link KnowledgeGraph} of all concepts in `subpath`.
   * Automatically reads `okf_version` from root `index.md` (§8.1, §12.1) when `options.okfVersion` is omitted.
   *
   * @param subpath - Optional directory path scope.
   * @param options - Options controlling cache reload and explicit `okfVersion`.
   * @returns A promise resolving to the {@link KnowledgeGraph}.
   */
  async buildGraph(
    subpath?: string,
    options?: { reload?: boolean } & BuildGraphOptions
  ): Promise<KnowledgeGraph> {
    const okfVersion =
      options?.okfVersion ?? (await this.detectBundleOkfVersion());
    const cacheKey = `${subpath ?? ''}::${okfVersion ?? ''}`;
    if (!options?.reload && this._graphCache.has(cacheKey)) {
      return this._graphCache.get(cacheKey)!;
    }
    const all = await this.listAllConcepts(subpath);
    const graph = buildGraph(all, { okfVersion });
    this._graphCache.set(cacheKey, graph);
    return graph;
  }

  /**
   * Finds all concept documents that the specified concept references directly.
   *
   * @param conceptId - Source concept ID.
   * @param subpath - Optional scope subpath.
   * @param graph - Optional precomputed knowledge graph.
   * @returns Array of target {@link Concept} dependencies.
   */
  async getDependencies(
    conceptId: string,
    subpath?: string,
    graph?: KnowledgeGraph
  ): Promise<Concept[]> {
    const g = graph ?? (await this.buildGraph(subpath));
    return getDependencies(g, conceptId);
  }

  /**
   * Finds all concept documents that reference the specified concept directly.
   *
   * @param conceptId - Target concept ID.
   * @param subpath - Optional scope subpath.
   * @param graph - Optional precomputed knowledge graph.
   * @returns Array of dependent {@link Concept} objects.
   */
  async getDependents(
    conceptId: string,
    subpath?: string,
    graph?: KnowledgeGraph
  ): Promise<Concept[]> {
    const g = graph ?? (await this.buildGraph(subpath));
    return getDependents(g, conceptId);
  }

  /**
   * Finds neighboring concepts reachable within a given hop depth and direction.
   *
   * @param conceptId - Root concept ID.
   * @param options - Depth, direction, and scoping options.
   * @returns Array of neighbor {@link Concept} objects.
   */
  async getNeighbors(
    conceptId: string,
    options?: {
      depth?: number;
      direction?: 'both' | 'outgoing' | 'incoming';
      subpath?: string;
      graph?: KnowledgeGraph;
    }
  ): Promise<Concept[]> {
    const g = options?.graph ?? (await this.buildGraph(options?.subpath));
    return getNeighbors(g, conceptId, options);
  }
}
