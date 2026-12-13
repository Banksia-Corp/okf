/**
 * @fileoverview Node.js automated directory index generator for OKF v0.3 knowledge hierarchies (§8).
 *
 * Scans directories on disk using {@link FileSystemRepository}, discovers concept documents and subdirectories,
 * preserves any existing bundle-root `index.md` frontmatter verbatim (§8.1), and writes a formatted `index.md`.
 *
 * @packageDocumentation
 */

import path from 'node:path';
import { FileSystemRepository } from './fs-repository.js';
import { Client } from '../client.js';
import { Concept } from '../schema.js';
import { generateIndexMarkdown } from '../indexer.js';

/**
 * Extracts a leading YAML frontmatter block (`---\n...\n---` or empty `---\n---`) verbatim from raw markdown, if present.
 */
function extractRawFrontmatter(raw: string): string | undefined {
  const match = raw.match(
    /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)??---(?=[ \t]*(?:\r?\n|$))/
  );
  return match ? match[0] : undefined;
}

/**
 * Generates and writes an `index.md` navigation file for the specified directory path.
 * Preserves existing YAML frontmatter on `index.md` when present (§8.1).
 *
 * @param dirPath - Filesystem path to the directory to index.
 * @returns A promise resolving to the normalized path of the generated `index.md`.
 */
export async function writeDirectoryIndex(dirPath: string): Promise<string> {
  const repo = new FileSystemRepository(dirPath);
  const client = new Client({ repository: repo });
  const conceptFiles = await repo.listConcepts();

  let existingFrontmatter: string | undefined;
  if (await repo.exists('index.md')) {
    try {
      const existing = await repo.readConcept('index.md');
      existingFrontmatter = extractRawFrontmatter(existing);
    } catch {
      // Ignore unreadable existing index
    }
  }

  const concepts = (
    await Promise.all(
      conceptFiles.map(async (f) => {
        try {
          return await client.getConcept(f);
        } catch {
          return null;
        }
      })
    )
  ).filter((c): c is Concept => c !== null);

  const subdirs = await repo.listSubdirectories();
  const markdown = generateIndexMarkdown({
    subdirs,
    concepts,
    frontmatter: existingFrontmatter,
  });
  await repo.writeConcept('index.md', markdown);
  const resolvedDir = path.resolve(dirPath);
  const indexPath = path.join(resolvedDir, 'index.md');
  return indexPath.replace(/\\/g, '/');
}
