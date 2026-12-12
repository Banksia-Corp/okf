/**
 * @fileoverview `okf validate` command implementation (OKF v0.3 §11).
 *
 * @packageDocumentation
 */

import { defineCommand } from 'citty';
import fs from 'node:fs/promises';
import path from 'node:path';
import matter from '@11ty/gray-matter';
import { Client } from '../../client.js';
import { BundleMetadataSchema } from '../../schema.js';
import { loadConfig } from '../config-loader.js';
import {
  isFileSystemRepository,
  resolvePathFallback,
  resolveTargets,
  setCliExitCode,
} from './common.js';

/**
 * Validates a single `index.md` file per OKF v0.3 §8 & §8.1.
 *
 * @param raw - Raw UTF-8 file content.
 * @param isBundleRoot - `true` for the bundle root (frontmatter allowed), `false` for subdirectories (no frontmatter).
 * @returns Array of conformance error messages (empty if valid).
 */
function validateIndexContent(raw: string, isBundleRoot: boolean): string[] {
  const hasFrontmatter = /^---[ \t]*\r?\n/.test(raw);
  if (!hasFrontmatter) return [];

  if (!isBundleRoot) {
    return ['Subdirectory index.md MUST NOT contain YAML frontmatter (§8)'];
  }

  try {
    const parsed = matter(raw);
    if (
      parsed.data === null ||
      typeof parsed.data !== 'object' ||
      Array.isArray(parsed.data)
    ) {
      return [
        'Bundle-root index.md frontmatter must be a YAML mapping (§4, §8.1)',
      ];
    }
    const res = BundleMetadataSchema.safeParse(parsed.data);
    if (!res.success) {
      return res.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    }
    return [];
  } catch (err: unknown) {
    return [
      `Malformed YAML frontmatter in index.md: ${err instanceof Error ? err.message : String(err)}`,
    ];
  }
}

/**
 * Validates a single `log.md` file per OKF v0.3 §9.
 * Enforces no frontmatter and ISO 8601 `## YYYY-MM-DD` date headings.
 */
function validateLogContent(raw: string): string[] {
  const errors: string[] = [];
  if (/^---[ \t]*\r?\n/.test(raw)) {
    errors.push('log.md MUST NOT contain YAML frontmatter (§9)');
  }

  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const h2 = line.match(/^##[ \t]+(.+?)[ \t]*$/);
    if (h2 && !/^\d{4}-\d{2}-\d{2}$/.test(h2[1])) {
      errors.push(
        `Invalid log.md date heading '## ${h2[1]}' (MUST use ISO 8601 YYYY-MM-DD, §9)`
      );
    }
  }

  return errors;
}

/**
 * Recursively validates reserved files (`index.md`, `log.md`) across a bundle directory (§8, §9, §11.1).
 */
async function validateReservedFilesRecursive(
  rootDir: string,
  relDir: string = ''
): Promise<{ path: string; message: string }[]> {
  const errors: { path: string; message: string }[] = [];
  const currentDir = relDir ? path.join(rootDir, relDir) : rootDir;
  const isRoot = relDir === '';

  const readIfExists = async (
    filePath: string
  ): Promise<string | undefined> => {
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === 'ENOENT') {
        return undefined;
      }
      throw err;
    }
  };

  // Validate index.md if present
  const indexRel = relDir ? `${relDir}/index.md` : 'index.md';
  const indexRaw = await readIfExists(path.join(currentDir, 'index.md'));
  if (indexRaw !== undefined) {
    for (const msg of validateIndexContent(indexRaw, isRoot)) {
      errors.push({ path: indexRel, message: msg });
    }
  }

  // Validate log.md if present
  const logRel = relDir ? `${relDir}/log.md` : 'log.md';
  const logRaw = await readIfExists(path.join(currentDir, 'log.md'));
  if (logRaw !== undefined) {
    for (const msg of validateLogContent(logRaw)) {
      errors.push({ path: logRel, message: msg });
    }
  }

  // Recurse into non-hidden subdirectories
  try {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        const subRel = relDir ? `${relDir}/${entry.name}` : entry.name;
        const subErrors = await validateReservedFilesRecursive(rootDir, subRel);
        errors.push(...subErrors);
      }
    }
  } catch {
    // Ignore unreadable directories
  }

  return errors;
}

export const validateCommand = defineCommand({
  meta: {
    name: 'validate',
    description: 'Validate OKF v0.3 conformance in a file or directory',
  },
  args: {
    path: {
      type: 'positional',
      description: 'Path to concept file or directory',
      required: false,
    },
    config: {
      type: 'string',
      alias: 'c',
      description: 'Path to configuration file',
    },
  },
  async run({ args }) {
    const positionalPath =
      typeof args.path === 'string' && args.path
        ? args.path
        : typeof args._?.[0] === 'string' && args._[0]
          ? args._[0]
          : undefined;

    const configPath =
      typeof args.config === 'string' ? args.config : undefined;

    let resolvedConfig;
    try {
      resolvedConfig = await loadConfig({
        configPath,
        cwd: process.cwd(),
        command: 'validate',
        targetPath: positionalPath
          ? resolvePathFallback(positionalPath)
          : undefined,
      });
    } catch (err: unknown) {
      console.error(
        `Error loading configuration: ${err instanceof Error ? err.message : String(err)}`
      );
      setCliExitCode(1);
      return 1;
    }

    const targets = resolveTargets(positionalPath, resolvedConfig);
    let overallExitCode = 0;

    for (const targetPath of targets) {
      let targetConfig = resolvedConfig;
      if (
        targets.length > 1 &&
        isFileSystemRepository(resolvedConfig.repository)
      ) {
        targetConfig = await loadConfig({
          configPath,
          cwd: process.cwd(),
          command: 'validate',
          targetPath,
        });
      }

      const repo = targetConfig.repository;
      const parser = targetConfig.parser;
      const isFs = isFileSystemRepository(repo);

      if (isFs) {
        let stat;
        try {
          stat = await fs.stat(targetPath);
        } catch {
          console.error(`Error: Path does not exist: ${targetPath}`);
          overallExitCode = 1;
          continue;
        }

        if (stat.isFile()) {
          const content = await fs.readFile(targetPath, 'utf8');
          const base = path.basename(targetPath);

          // §3.1: Route reserved files to reserved-file validators
          if (base === 'index.md') {
            const idxErrors = validateIndexContent(content, true);
            if (idxErrors.length === 0) {
              console.log(`[VALID] ${targetPath}`);
            } else {
              console.error(`[INVALID] ${targetPath}: ${idxErrors.join(', ')}`);
              overallExitCode = 1;
            }
            continue;
          }
          if (base === 'log.md') {
            const logErrors = validateLogContent(content);
            if (logErrors.length === 0) {
              console.log(`[VALID] ${targetPath}`);
            } else {
              console.error(`[INVALID] ${targetPath}: ${logErrors.join(', ')}`);
              overallExitCode = 1;
            }
            continue;
          }

          const res = parser.parse(content, targetPath);
          if (res.valid) {
            console.log(`[VALID] ${targetPath}`);
            for (const w of res.warnings ?? []) {
              console.warn(`[WARN] ${targetPath}: ${w}`);
            }
          } else if (res.isConcept === false) {
            // §3.2 Rule 2: .md file without frontmatter or type is not a concept; warn without failing conformance
            console.warn(
              `[WARN] ${targetPath}: Skipped non-concept file (${res.errors?.join(', ') || 'missing type'})`
            );
          } else {
            console.error(
              `[INVALID] ${targetPath}: ${res.errors?.join(', ') || 'Unknown validation error'}`
            );
            overallExitCode = 1;
          }
          continue;
        }
      }

      const errors: { path: string; error: unknown }[] = [];
      const skipped: { path: string; reason: string }[] = [];

      const client = new Client({
        repository: repo,
        parser,
        onError: (filePath, error) => {
          targetConfig.onError?.(filePath, error);
          errors.push({ path: filePath, error });
        },
        onSkip: (filePath, reason) => {
          skipped.push({ path: filePath, reason });
        },
      });

      const concepts = await client.listAllConcepts();

      if (isFs) {
        const reservedErrors = await validateReservedFilesRecursive(targetPath);
        for (const re of reservedErrors) {
          errors.push({ path: re.path, error: new Error(re.message) });
        }
      }

      for (const c of concepts) {
        console.log(`[VALID] ${c.filepath}`);
      }
      for (const s of skipped) {
        console.warn(
          `[WARN] ${s.path}: Skipped non-concept file (${s.reason})`
        );
      }
      for (const e of errors) {
        const msg =
          e.error instanceof Error ? e.error.message : String(e.error);
        console.error(`[INVALID] ${e.path}: ${msg}`);
      }

      console.log(
        `\nValidation complete: ${concepts.length} valid, ${errors.length} invalid${skipped.length > 0 ? `, ${skipped.length} skipped` : ''}.`
      );
      if (errors.length > 0) {
        overallExitCode = 1;
      }
    }

    setCliExitCode(overallExitCode);
    return overallExitCode;
  },
});
