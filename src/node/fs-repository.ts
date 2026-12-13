/**
 * @fileoverview Node.js local filesystem implementation of QueryableRepository with path traversal guards.
 *
 * Implements {@link QueryableRepository} using `node:fs/promises`, providing directory traversal,
 * file reading/writing, and security controls preventing directory traversal and symlink escape.
 *
 * @packageDocumentation
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { Concept } from '../schema.js';
import { parseConceptContent } from '../parser.js';
import { filterConcepts } from '../graph.js';
import {
  type ConceptFilter,
  type QueryableRepository,
  hasHiddenSegment,
  isReservedFilename,
} from '../repository.js';

/**
 * Node.js filesystem repository backed by a designated root base directory.
 *
 * Enforces security boundaries:
 * - Prevents access outside `baseDir` via relative path segments (`..`).
 * - Resolves real filesystem paths to guard against symlink path traversal attacks.
 */
export class FileSystemRepository implements QueryableRepository {
  /** Fully resolved absolute path to the root directory for this repository. */
  readonly baseDir: string;

  /**
   * Initializes a new FileSystemRepository anchored at `baseDir`.
   *
   * @param baseDir - Directory path to root all operations in.
   *
   * @example
   * ```ts
   * const repo = new FileSystemRepository('./docs/knowledge');
   * const concepts = await repo.listConcepts();
   * ```
   */
  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  /**
   * Normalizes and validates a target subpath against the repository's base directory.
   *
   * @param subpath - Target subpath to resolve.
   * @returns Fully resolved filesystem path.
   * @throws Error if subpath escapes `baseDir` or traverses a symlink outside `baseDir`.
   */
  private normalizeSubpath(subpath: string): string {
    return subpath
      ? subpath
          .replace(/\\/g, '/')
          .replace(/^(\.\/|\.$)/, '')
          .replace(/^\/+/, '')
          .replace(/\/+$/, '')
      : '';
  }

  private resolvePath(subpath: string): string {
    const normalized = this.normalizeSubpath(subpath);
    const full = path.resolve(this.baseDir, normalized);
    const rel = path.relative(this.baseDir, full);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(
        `Access outside base directory is not permitted: ${subpath}`
      );
    }

    // Verify realpath to guard against symlink path traversal
    let check = full;
    while (!fsSync.existsSync(check) && check !== path.dirname(check)) {
      check = path.dirname(check);
    }
    if (fsSync.existsSync(check) && fsSync.existsSync(this.baseDir)) {
      const realCheck = fsSync.realpathSync(check);
      const realBase = fsSync.realpathSync(this.baseDir);
      const realRel = path.relative(realBase, realCheck);
      if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw new Error(
          `Access outside base directory via symlink is not permitted: ${subpath}`
        );
      }
    }

    return full;
  }

  /**
   * Reads raw UTF-8 string content of a concept file on disk.
   *
   * @param p - Relative path to the concept document.
   * @returns Raw string contents.
   */
  async readConcept(p: string): Promise<string> {
    const full = this.resolvePath(p);
    return await fs.readFile(full, 'utf8');
  }

  /**
   * Writes raw UTF-8 string content to disk, automatically creating parent directories.
   *
   * @param p - Relative path to write to.
   * @param content - Document content string.
   */
  async writeConcept(p: string, content: string): Promise<void> {
    const full = this.resolvePath(p);
    const dir = path.dirname(full);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }

  /**
   * Checks whether a file exists on disk.
   *
   * @param p - Relative path to check.
   * @returns `true` if accessible, `false` otherwise.
   */
  async exists(p: string): Promise<boolean> {
    const full = this.resolvePath(p);
    try {
      await fs.access(full);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Lists relative paths to concept documents within an optional subdirectory.
   * Excludes `index.md` and `log.md`.
   *
   * @param subpath - Directory path to list within. Defaults to repository root.
   * @returns Sorted array of relative concept file paths.
   */
  async listConcepts(subpath: string = ''): Promise<string[]> {
    const targetDir = this.resolvePath(subpath);
    try {
      const cleanSubpath = this.normalizeSubpath(subpath);
      if (hasHiddenSegment(cleanSubpath)) {
        return [];
      }

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const results: string[] = [];

      for (const entry of entries) {
        if (
          entry.isFile() &&
          !hasHiddenSegment(entry.name) &&
          entry.name.endsWith('.md') &&
          !isReservedFilename(entry.name)
        ) {
          const rel = cleanSubpath
            ? `${cleanSubpath}/${entry.name}`
            : entry.name;
          results.push(rel);
        }
      }

      return results.sort();
    } catch {
      return [];
    }
  }

  /**
   * Lists child subdirectory names directly within `subpath`.
   * Ignores hidden directories starting with `.`.
   *
   * @param subpath - Directory path to inspect.
   * @returns Sorted array of child directory names.
   */
  async listSubdirectories(subpath: string = ''): Promise<string[]> {
    const targetDir = this.resolvePath(subpath);
    try {
      const cleanSubpath = this.normalizeSubpath(subpath);
      if (hasHiddenSegment(cleanSubpath)) {
        return [];
      }

      const entries = await fs.readdir(targetDir, { withFileTypes: true });
      const subdirs: string[] = [];

      for (const entry of entries) {
        if (entry.isDirectory() && !hasHiddenSegment(entry.name)) {
          subdirs.push(entry.name);
        }
      }

      return subdirs.sort();
    } catch {
      return [];
    }
  }

  /**
   * Unlinks / deletes a concept file from disk if it exists.
   *
   * @param p - Relative path to delete.
   */
  async deleteConcept(p: string): Promise<void> {
    const full = this.resolvePath(p);
    try {
      await fs.unlink(full);
    } catch {
      // Ignored if file does not exist
    }
  }

  /**
   * Recursively reads all markdown concepts on disk and filters them against {@link ConceptFilter}.
   *
   * @param filter - Concept criteria filter.
   * @returns Filtered array of concepts.
   */
  async queryConcepts(filter: ConceptFilter): Promise<Concept[]> {
    const collect = async (dir: string = ''): Promise<string[]> => {
      const direct = await this.listConcepts(dir);
      const subdirs = await this.listSubdirectories(dir);
      const all = [...direct];
      for (const sub of subdirs) {
        const nestedDir = dir ? `${dir}/${sub}` : sub;
        const nested = await collect(nestedDir);
        all.push(...nested);
      }
      return all;
    };

    const files = await collect('');
    const concepts: Concept[] = [];
    for (const f of files) {
      try {
        const content = await this.readConcept(f);
        const res = parseConceptContent(content, f);
        if (res.valid && res.concept) {
          concepts.push(res.concept);
        }
      } catch {
        // Skip unreadable files
      }
    }
    return filterConcepts(concepts, filter);
  }
}
