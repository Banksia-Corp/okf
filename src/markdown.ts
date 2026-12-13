/**
 * @fileoverview Universal Markdown sanitization and formatting utilities for OKF v0.3 (§6, §8, §9).
 *
 * Provides safe escaping and RFC 3986 percent-encoding helpers for Markdown links,
 * list items, table cells, and inline code spans.
 *
 * @packageDocumentation
 */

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
 * Sanitizes a Markdown link label (`[label]`), escaping brackets, pipes, and collapsing newlines.
 *
 * @param text - The raw link label text.
 * @returns Escaped single-line label safe for `[label](url)` syntax.
 */
export function sanitizeMarkdownLabel(text: string): string {
  return sanitizeMarkdownCell(text).replace(/\[/g, '\\[').replace(/\]/g, '\\]');
}

/**
 * Percent-encodes a relative Markdown link URL path per RFC 3986 (§6), preserving `/` separators
 * and encoding parentheses so link destinations cannot break CommonMark syntax.
 *
 * @param rawPath - Raw relative path or target string.
 * @returns Percent-encoded URL path safe for Markdown link destinations.
 */
export function encodeMarkdownUrlPath(rawPath: string): string {
  const singleLine = rawPath.replace(/[\r\n]+/g, ' ').trim();
  return singleLine
    .split('/')
    .map((seg) =>
      encodeURIComponent(seg).replace(/\(/g, '%28').replace(/\)/g, '%29')
    )
    .join('/');
}

/**
 * Formats text as a CommonMark inline code span, using a backtick fence longer than any
 * consecutive backtick run in `text` so embedded backticks cannot break out of the span.
 *
 * @param text - Raw inline code content (e.g. an actor identifier).
 * @returns Safely fenced CommonMark inline code span.
 */
export function formatMarkdownCodeSpan(text: string): string {
  const sanitized = sanitizeMarkdownCell(text);
  const runs = sanitized.match(/`+/g);
  if (!runs) return `\`${sanitized}\``;
  const maxRun = Math.max(...runs.map((r) => r.length));
  const fence = '`'.repeat(maxRun + 1);
  const needsPadding =
    sanitized.startsWith('`') ||
    sanitized.endsWith('`') ||
    (sanitized.startsWith(' ') && sanitized.endsWith(' '));
  return needsPadding
    ? `${fence} ${sanitized} ${fence}`
    : `${fence}${sanitized}${fence}`;
}
