/**
 * @fileoverview Node.js audit logger writing operational records to OKF v0.3 `log.md` files (§9).
 *
 * Implements {@link AuditLogger} using Node filesystem APIs, grouping prose bullet entries
 * under ISO 8601 `## YYYY-MM-DD` date headings with the newest date first and no frontmatter.
 *
 * @packageDocumentation
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { AuditLogger, LogEntry } from '../logger.js';
import {
  encodeMarkdownUrlPath,
  formatMarkdownCodeSpan,
  sanitizeMarkdownCell,
  sanitizeMarkdownLabel,
} from '../markdown.js';

/**
 * Maps an action verb into a conventional bold label prefix (§9).
 */
function formatActionLabel(action: string): string {
  const lower = action.toLowerCase();
  if (lower === 'create') return 'Creation';
  if (lower === 'update') return 'Update';
  if (lower === 'deprecate') return 'Deprecation';
  if (lower === 'verify') return 'Verification';
  if (lower === 'init' || lower === 'initialize') return 'Initialization';
  return action.charAt(0).toUpperCase() + action.slice(1);
}

/**
 * Extracts an ISO 8601 `YYYY-MM-DD` date heading from a timestamp string (or defaults to today UTC).
 */
function extractDateHeading(timestamp?: string): string {
  if (timestamp) {
    const match = timestamp.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Audit logger writing OKF v0.3 §9 chronological entries to `log.md` within a base directory.
 */
export class NodeFileAuditLogger implements AuditLogger {
  /** Directory containing or destined to contain the `log.md` file. */
  readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
  }

  /**
   * Inserts a formatted bullet entry under its `## YYYY-MM-DD` date heading,
   * preserving newest-date-first ordering and CRLF/LF line endings (§9).
   */
  async append(entry: LogEntry): Promise<string> {
    const logPath = path.join(this.baseDir, 'log.md');
    await fs.mkdir(this.baseDir, { recursive: true });

    const dateStr = extractDateHeading(entry.timestamp);
    const actorCode = formatMarkdownCodeSpan(entry.actor);
    const actionLabel = sanitizeMarkdownCell(formatActionLabel(entry.action));
    const targetLabel = sanitizeMarkdownLabel(entry.target);
    const targetUrl = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(entry.target.trim())
      ? entry.target
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .replace(/ /g, '%20')
          .replace(/\(/g, '%28')
          .replace(/\)/g, '%29')
      : encodeMarkdownUrlPath(entry.target);
    const summary = sanitizeMarkdownCell(entry.summary);

    const bullet = `* **${actionLabel}**: ${summary} ([${targetLabel}](${targetUrl})) by ${actorCode}.`;

    let existing = '';
    try {
      existing = await fs.readFile(logPath, 'utf8');
    } catch (err: unknown) {
      if ((err as { code?: string })?.code !== 'ENOENT') {
        throw err;
      }
    }

    const eol = existing.includes('\r\n') ? '\r\n' : '\n';
    const heading = `## ${dateStr}`;
    let updated: string;

    if (!existing.trim()) {
      updated = `# Directory Update Log${eol}${eol}${heading}${eol}${bullet}${eol}`;
    } else {
      const dateHeadingRegex = /^## (\d{4}-\d{2}-\d{2})[ \t]*\r?$/gm;
      let exactMatchEnd: number | undefined;
      let insertBeforeOlderIdx: number | undefined;
      let match: RegExpExecArray | null;

      while ((match = dateHeadingRegex.exec(existing)) !== null) {
        const foundDate = match[1];
        if (foundDate === dateStr) {
          // Insert directly after this heading line
          const lineEnd = match.index + match[0].length;
          exactMatchEnd = existing.startsWith('\r\n', lineEnd)
            ? lineEnd + 2
            : existing.startsWith('\n', lineEnd)
              ? lineEnd + 1
              : lineEnd;
          break;
        }
        if (insertBeforeOlderIdx === undefined && foundDate < dateStr) {
          insertBeforeOlderIdx = match.index;
        }
      }

      if (exactMatchEnd !== undefined) {
        const needsLeadingEol =
          exactMatchEnd === existing.length && !existing.endsWith('\n');
        updated = `${existing.slice(0, exactMatchEnd)}${needsLeadingEol ? eol : ''}${bullet}${eol}${existing.slice(exactMatchEnd)}`;
      } else if (insertBeforeOlderIdx !== undefined) {
        updated = `${existing.slice(0, insertBeforeOlderIdx)}${heading}${eol}${bullet}${eol}${eol}${existing.slice(insertBeforeOlderIdx)}`;
      } else {
        const sep = existing.endsWith(`${eol}${eol}`)
          ? ''
          : existing.endsWith('\n')
            ? eol
            : `${eol}${eol}`;
        updated = `${existing}${sep}${heading}${eol}${bullet}${eol}`;
      }
    }

    await fs.writeFile(logPath, updated, 'utf8');
    return logPath.replace(/\\/g, '/');
  }
}

/**
 * Convenient helper to append an audit log entry to a knowledge bundle directory.
 */
export function appendAuditLog(
  bundleDir: string,
  entry: LogEntry
): Promise<string> {
  const logger = new NodeFileAuditLogger(bundleDir);
  return logger.append(entry);
}
