/**
 * @fileoverview Universal decoupled repository abstraction and in-memory implementation for OKF v0.3 concepts.
 *
 * Provides storage-agnostic I/O contracts ({@link Repository} and {@link QueryableRepository})
 * ensuring core business logic remains independent from physical filesystems or cloud backends.
 *
 * @packageDocumentation
 */

import type { Concept } from './schema.js';
import type { ConceptFilter } from './filter.js';
import { filterConcepts } from './filter.js';
import { parseConceptContent } from './parser.js';

export type { ConceptFilter };

/**
 * Core I/O interface abstracting document storage and directory listing.
 */
export interface Repository {
  /** Reads raw UTF-8 content of a file at the specified relative path. */
  readConcept(path: string): Promise<string>;
  /** Writes raw UTF-8 content to a file at the specified relative path. */
  writeConcept(path: string, content: string): Promise<void>;
  /** Checks whether a file exists at the given relative path. */
  exists(path: string): Promise<boolean>;
  /** Lists relative paths to `.md` files directly within `subpath`, excluding reserved and hidden files. */
  listConcepts(subpath?: string): Promise<string[]>;
  /** Lists immediate non-hidden child subdirectory names within `subpath`. */
  listSubdirectories(subpath?: string): Promise<string[]>;
  /** Deletes a file at the specified path if supported. */
  deleteConcept?(path: string): Promise<void>;
}

/**
 * Extended repository abstraction supporting direct concept querying and filtering.
 */
export interface QueryableRepository extends Repository {
  /** Queries and returns parsed concepts matching the provided {@link ConceptFilter}. */
  queryConcepts(filter: ConceptFilter): Promise<Concept[]>;
}

/**
 * Checks whether a bundle-relative path contains any dot-prefixed hidden segment (§3.2 rule 4).
 * Ignores current-directory (`.`) and parent-directory (`..`) navigation tokens.
 *
 * @param filepath - Bundle-relative path to inspect.
 * @returns `true` if any path segment starts with `.` (other than `.` or `..`).
 */
export function hasHiddenSegment(filepath: string): boolean {
  const normalized = filepath.replace(/\\/g, '/');
  return normalized
    .split('/')
    .some((seg) => seg.startsWith('.') && seg !== '.' && seg !== '..');
}

/**
 * Checks whether a filename is reserved by OKF (`index.md` or `log.md`, §3.1).
 *
 * @param filepath - Bundle-relative path or filename to inspect.
 * @returns `true` if the basename is `'index.md'` or `'log.md'`.
 */
export function isReservedFilename(filepath: string): boolean {
  const parts = filepath
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.');
  const base = parts[parts.length - 1] ?? '';
  return base === 'index.md' || base === 'log.md';
}

/**
 * Ephemeral in-memory implementation of {@link QueryableRepository} suitable for unit tests,
 * Edge environments, and browser runtimes.
 */
export class InMemoryRepository implements QueryableRepository {
  private files: Map<string, string> = new Map();

  /**
   * Creates a new `InMemoryRepository` optionally pre-populated with files.
   *
   * @param initialFiles - Map of relative file paths to raw file contents.
   */
  constructor(initialFiles?: Record<string, string>) {
    if (initialFiles) {
      for (const [k, v] of Object.entries(initialFiles)) {
        this.files.set(this.normalizePath(k), v);
      }
    }
  }

  private normalizePath(p: string): string {
    const clean = p
      .replace(/\\/g, '/')
      .replace(/^(\.\/)+/, '')
      .replace(/\/+/g, '/')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '');
    const parts = clean.split('/');
    const safe: string[] = [];
    for (const part of parts) {
      if (part === '.' || part === '') continue;
      if (part === '..') {
        if (safe.length > 0 && safe[safe.length - 1] !== '..') {
          safe.pop();
        }
      } else {
        safe.push(part);
      }
    }
    return safe.join('/');
  }

  /** Reads raw content of a stored file. Throws if not found. */
  async readConcept(path: string): Promise<string> {
    const normalized = this.normalizePath(path);
    const content = this.files.get(normalized);
    if (content === undefined) {
      throw new Error(`Concept not found: ${path}`);
    }
    return content;
  }

  /** Stores raw content at the given path. */
  async writeConcept(path: string, content: string): Promise<void> {
    this.files.set(this.normalizePath(path), content);
  }

  /** Checks whether a file is stored at the given path. */
  async exists(path: string): Promise<boolean> {
    return this.files.has(this.normalizePath(path));
  }

  /** Lists non-reserved, non-hidden `.md` files directly within `subpath`. */
  async listConcepts(subpath: string = ''): Promise<string[]> {
    const normSubpath = subpath ? this.normalizePath(subpath) : '';
    const prefix = normSubpath ? `${normSubpath}/` : '';
    const results: string[] = [];

    for (const key of this.files.keys()) {
      if (hasHiddenSegment(key)) continue;
      if (prefix && !key.startsWith(prefix)) continue;
      const relative = prefix ? key.slice(prefix.length) : key;
      if (
        !relative.includes('/') &&
        relative.endsWith('.md') &&
        !isReservedFilename(relative)
      ) {
        results.push(key);
      }
    }

    return results.sort();
  }

  /** Lists immediate non-hidden child subdirectory names within `subpath`. */
  async listSubdirectories(subpath: string = ''): Promise<string[]> {
    const normSubpath = subpath ? this.normalizePath(subpath) : '';
    const prefix = normSubpath ? `${normSubpath}/` : '';
    const subdirs = new Set<string>();

    for (const key of this.files.keys()) {
      if (hasHiddenSegment(key)) continue;
      if (prefix && !key.startsWith(prefix)) continue;
      const relative = prefix ? key.slice(prefix.length) : key;
      const parts = relative.split('/');
      if (parts.length > 1 && parts[0]) {
        subdirs.add(parts[0]);
      }
    }

    return Array.from(subdirs).sort();
  }

  /** Deletes a stored file by path. */
  async deleteConcept(path: string): Promise<void> {
    this.files.delete(this.normalizePath(path));
  }

  /** Parses all in-memory concept files and filters them using {@link filterConcepts}. */
  async queryConcepts(filter: ConceptFilter): Promise<Concept[]> {
    const concepts: Concept[] = [];
    for (const [key, content] of this.files.entries()) {
      if (
        !key.endsWith('.md') ||
        isReservedFilename(key) ||
        hasHiddenSegment(key)
      ) {
        continue;
      }
      const res = parseConceptContent(content, key);
      if (res.valid && res.concept) {
        concepts.push(res.concept);
      }
    }
    return filterConcepts(concepts, filter);
  }
}
