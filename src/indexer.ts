/**
 * @fileoverview Directory index generator for OKF v0.3 knowledge roots and concept hierarchies (§8).
 *
 * Synthesizes bullet-list `index.md` files displaying subdirectory and concept navigation links
 * with descriptions, while optionally preserving bundle-root frontmatter metadata (§8.1).
 *
 * @packageDocumentation
 */

import { Concept, sanitizeMarkdownCell } from './schema.js';

/**
 * Representation of an individual concept entry rendered within a generated directory index.
 */
export interface IndexEntry {
  /** Relative filename of the concept markdown file. */
  filename: string;
  /** Concept type (e.g. `'Metric'`, `'Attested Computation'`). */
  type: string;
  /** Title of the concept. */
  title: string;
  /** Summary description of the concept. */
  description: string;
}

/**
 * Percent-encodes a relative Markdown link URL path per RFC 3986 (§6), preserving `/` separators
 * and encoding parentheses so link destinations cannot break CommonMark syntax.
 */
function encodeMarkdownUrlPath(rawPath: string): string {
  const singleLine = rawPath.replace(/[\r\n]+/g, ' ').trim();
  return singleLine
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(/\(/g, '%28').replace(/\)/g, '%29')
    )
    .join('/');
}

/**
 * Sanitizes a Markdown link label (`[label]`), escaping brackets, pipes, and collapsing newlines.
 */
function sanitizeMarkdownLabel(text: string): string {
  return sanitizeMarkdownCell(text).replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

/**
 * Generates formatted `index.md` Markdown content conforming to OKF v0.3 §8.
 *
 * Uses `# Subdirectories` and `# Concepts` sections with `* [Title](url) - description` bullet lists.
 * Link targets are RFC 3986 percent-encoded (§6). When `frontmatter` is provided (e.g. raw YAML
 * frontmatter block from an existing bundle-root `index.md`), it is prepended verbatim (§8.1).
 *
 * @param options - Directory options containing subdirectories, concepts, and optional raw frontmatter block.
 * @returns Formatted Markdown string ready for writing to `index.md`.
 */
export function generateIndexMarkdown(options: {
  subdirs?: string[];
  concepts?: Concept[];
  frontmatter?: string;
}): string {
  const subdirs = options.subdirs || [];
  const concepts = options.concepts || [];

  let markdown = '';

  if (options.frontmatter && options.frontmatter.trim() !== '') {
    markdown += `${options.frontmatter.trimEnd()}\n\n`;
  }

  if (subdirs.length > 0) {
    markdown += '# Subdirectories\n\n';
    for (const sub of subdirs) {
      const label = sanitizeMarkdownLabel(sub);
      const url = encodeMarkdownUrlPath(sub);
      markdown += `* [${label}](${url}/)\n`;
    }
    markdown += '\n';
  }

  if (concepts.length > 0) {
    markdown += '# Concepts\n\n';
    for (const c of concepts) {
      const rawFilename = c.filepath.includes('/')
        ? c.filepath.split('/').pop()!
        : c.filepath;
      const rawTitle = c.frontmatter.title || rawFilename.replace(/\.md$/, '');
      const rawDesc = c.frontmatter.description;

      const title = sanitizeMarkdownLabel(rawTitle);
      const url = encodeMarkdownUrlPath(rawFilename);
      const desc = rawDesc ? sanitizeMarkdownCell(rawDesc) : '';

      markdown += desc
        ? `* [${title}](${url}) - ${desc}\n`
        : `* [${title}](${url})\n`;
    }
  }

  if (subdirs.length === 0 && concepts.length === 0) {
    markdown += '# Directory Index\n';
  }

  return markdown;
}
