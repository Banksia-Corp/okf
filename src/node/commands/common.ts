/**
 * @fileoverview Shared utilities and helpers for OKF CLI commands.
 *
 * @packageDocumentation
 */

import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { Repository } from '../../repository.js';
import type { FileSystemRepository } from '../fs-repository.js';
import { ResolvedOKFConfig } from '../config-loader.js';

/**
 * Type guard checking whether a {@link Repository} is a {@link FileSystemRepository}.
 */
export function isFileSystemRepository(
  repo: Repository
): repo is FileSystemRepository {
  return (
    'baseDir' in repo &&
    typeof (repo as { baseDir?: unknown }).baseDir === 'string'
  );
}

/**
 * Resolves the bundle root directory for a concept file path (§2).
 *
 * Order of precedence:
 * 1. Configured root in `resolvedConfig.roots` containing `filePath`.
 * 2. Nearest ancestor directory (within `cwd` if applicable) containing an `index.md` with YAML frontmatter (§2, §8.1).
 * 3. `process.cwd()` if `filePath` is inside `cwd`, otherwise `path.dirname(filePath)`.
 */
export function resolveBundleRoot(
  filePath: string,
  resolvedConfig: ResolvedOKFConfig
): string {
  const absFile = path.resolve(filePath);
  const fileDir = path.dirname(absFile);

  // 1. Matching configured root
  for (const root of resolvedConfig.roots) {
    const rel = path.relative(root.resolvedPath, absFile);
    if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
      return root.resolvedPath;
    }
  }

  // 2. Nearest ancestor with a bundle-root index.md containing frontmatter (§2)
  const cwd = process.cwd();
  const relToCwd = path.relative(cwd, absFile);
  const insideCwd = !relToCwd.startsWith('..') && !path.isAbsolute(relToCwd);
  const stopDir = insideCwd ? cwd : path.parse(fileDir).root;

  let current = fileDir;
  while (true) {
    const indexCandidate = path.join(current, 'index.md');
    if (fsSync.existsSync(indexCandidate)) {
      try {
        const raw = fsSync.readFileSync(indexCandidate, 'utf8');
        if (/^---[ \t]*\r?\n/.test(raw)) {
          return current;
        }
      } catch {
        // Ignore unreadable index.md
      }
    }
    if (current === stopDir || current === path.dirname(current)) {
      break;
    }
    current = path.dirname(current);
  }

  return insideCwd ? cwd : fileDir;
}

/**
 * Resolves target path fallback by traversing upwards to monorepo root if needed.
 */
export function resolvePathFallback(targetPath: string): string {
  if (fsSync.existsSync(targetPath)) {
    return targetPath;
  }
  let current = process.cwd();
  while (current !== path.dirname(current)) {
    const candidate = path.resolve(current, targetPath);
    if (fsSync.existsSync(candidate)) {
      return candidate;
    }
    if (
      fsSync.existsSync(path.join(current, '.git')) ||
      fsSync.existsSync(path.join(current, 'pnpm-workspace.yaml'))
    ) {
      break;
    }
    current = path.dirname(current);
  }
  return targetPath;
}

/**
 * Resolves default actor string based on system environment.
 */
export function resolveDefaultActor(): string {
  try {
    const raw =
      process.env.USER ||
      process.env.USERNAME ||
      os.userInfo().username ||
      'unknown';
    const sanitized = raw.replace(/[^a-zA-Z0-9_-]/g, '_') || 'anonymous';
    return `human:${sanitized}`;
  } catch {
    return 'human:anonymous';
  }
}

/**
 * Resolves targets based on positional path or config roots.
 */
export function resolveTargets(
  positionalPath: string | undefined,
  resolvedConfig: ResolvedOKFConfig
): string[] {
  if (positionalPath) {
    return [resolvePathFallback(positionalPath)];
  } else if (resolvedConfig.roots.length > 0) {
    return resolvedConfig.roots.map((r) => r.resolvedPath);
  } else {
    return [resolvePathFallback('.')];
  }
}

let currentExitCode = 0;

export function resetCliExitCode(): void {
  currentExitCode = 0;
}

export function setCliExitCode(code: number): void {
  if (code !== 0) {
    currentExitCode = code;
  }
}

export function getCliExitCode(): number {
  return currentExitCode;
}
