/**
 * @fileoverview `okf attest` command implementation (OKF v0.3 §10).
 *
 * @packageDocumentation
 */

import { defineCommand } from 'citty';
import fs from 'node:fs/promises';
import path from 'node:path';
import { evaluateAttestedComputation } from '../../attester.js';
import { FileSystemRepository } from '../fs-repository.js';
import { loadConfig } from '../config-loader.js';
import {
  isFileSystemRepository,
  resolveBundleRoot,
  resolvePathFallback,
  resolveTargets,
  setCliExitCode,
} from './common.js';

/**
 * Decodes a percent-encoded URI path reference safely (§6).
 */
function decodeUriPath(rawPath: string): string {
  const pathOnly = rawPath.split(/[?#]/)[0];
  try {
    return decodeURIComponent(pathOnly);
  } catch {
    return pathOnly;
  }
}

export const attestCommand = defineCommand({
  meta: {
    name: 'attest',
    description: 'Evaluate Attested Computation concept (OKF v0.3 §10)',
  },
  args: {
    file: {
      type: 'positional',
      description: 'Path to concept file',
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
      typeof args.file === 'string' && args.file
        ? args.file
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
        command: 'attest',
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
          command: 'attest',
          targetPath,
        });
      }

      const isFs = isFileSystemRepository(targetConfig.repository);

      let content: string;
      try {
        if (isFs) {
          content = await fs.readFile(targetPath, 'utf8');
        } else {
          content = await targetConfig.repository.readConcept(targetPath);
        }
      } catch {
        console.error(`Error: File does not exist: ${targetPath}`);
        overallExitCode = 1;
        continue;
      }

      const parseRes = targetConfig.parser.parse(content, targetPath);
      if (!parseRes.valid || !parseRes.concept) {
        console.error(
          `Error: Invalid OKF document: ${parseRes.errors?.join(', ') || 'Unknown parsing error'}`
        );
        overallExitCode = 1;
        continue;
      }

      const attestRes = evaluateAttestedComputation(parseRes.concept);

      // §10.3 Rule 3: if computation is an external path field, verify containment & existence
      if (
        attestRes.passed &&
        attestRes.computationSource === 'file' &&
        attestRes.computationPath &&
        !/^[a-z][a-z0-9+.-]*:/i.test(attestRes.computationPath)
      ) {
        const decoded = decodeUriPath(attestRes.computationPath);
        if (isFs) {
          const bundleRoot = resolveBundleRoot(targetPath, targetConfig);
          const bundleRepo = new FileSystemRepository(bundleRoot);
          const absTarget = path.resolve(targetPath);
          const resolvedAbs = decoded.startsWith('/')
            ? path.resolve(bundleRoot, decoded.slice(1))
            : path.resolve(path.dirname(absTarget), decoded);
          const relFromRoot = path
            .relative(bundleRoot, resolvedAbs)
            .replace(/\\/g, '/');

          if (relFromRoot.startsWith('..') || path.isAbsolute(relFromRoot)) {
            console.error(
              `[ATTESTATION FAILED] Computation path resolves outside bundle root: ${attestRes.computationPath}`
            );
            overallExitCode = 1;
            continue;
          }

          try {
            // FileSystemRepository.exists enforces realpath symlink containment (§3.2 rule 5)
            const exists = await bundleRepo.exists(relFromRoot);
            if (!exists) {
              console.error(
                `[ATTESTATION FAILED] Referenced computation file does not exist: ${attestRes.computationPath}`
              );
              overallExitCode = 1;
              continue;
            }
          } catch (err: unknown) {
            console.error(
              `[ATTESTATION FAILED] ${err instanceof Error ? err.message : String(err)}`
            );
            overallExitCode = 1;
            continue;
          }
        } else {
          const targetDir = targetPath.includes('/')
            ? targetPath.slice(0, targetPath.lastIndexOf('/'))
            : '';
          const repoRel = decoded.startsWith('/')
            ? decoded.slice(1)
            : targetDir
              ? `${targetDir}/${decoded}`
              : decoded;
          const exists = await targetConfig.repository.exists(repoRel);
          if (!exists) {
            console.error(
              `[ATTESTATION FAILED] Referenced computation file does not exist: ${attestRes.computationPath}`
            );
            overallExitCode = 1;
            continue;
          }
        }
      }

      if (attestRes.passed) {
        console.log(`[ATTESTATION READY] ${attestRes.message}`);
        for (const w of attestRes.warnings ?? []) {
          console.warn(`[WARN] ${w}`);
        }
      } else {
        console.error(`[ATTESTATION FAILED] ${attestRes.message}`);
        overallExitCode = 1;
      }
    }

    setCliExitCode(overallExitCode);
    return overallExitCode;
  },
});
