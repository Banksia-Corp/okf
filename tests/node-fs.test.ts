import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { FileSystemRepository } from '../src/node/fs-repository.js';
import { NodeFileAuditLogger } from '../src/node/file-logger.js';

describe('Node Adapter FileSystemRepository & NodeFileAuditLogger', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'okf-node-test-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('FileSystemRepository', () => {
    it('prevents directory traversal outside baseDir', async () => {
      const repo = new FileSystemRepository(tmpDir);

      await expect(repo.readConcept('../outside.md')).rejects.toThrow(
        /Access outside base directory is not permitted/
      );

      await expect(
        repo.writeConcept('../../escaped.md', 'malicious')
      ).rejects.toThrow(/Access outside base directory is not permitted/);

      await expect(repo.exists('../../../etc/passwd')).rejects.toThrow(
        /Access outside base directory is not permitted/
      );
    });

    it('writes and reads concepts creating nested directories automatically', async () => {
      const repo = new FileSystemRepository(tmpDir);
      await repo.writeConcept('deeply/nested/guide.md', '# Nested Guide\n');

      expect(await repo.exists('deeply/nested/guide.md')).toBe(true);
      const content = await repo.readConcept('deeply/nested/guide.md');
      expect(content).toBe('# Nested Guide\n');
    });

    it('lists concepts in directories while ignoring index.md, log.md, and dot-prefixed files (§3.1, §3.2)', async () => {
      const repo = new FileSystemRepository(tmpDir);
      await repo.writeConcept('alpha.md', 'Alpha');
      await repo.writeConcept('beta.md', 'Beta');
      await repo.writeConcept('.hidden.md', 'Hidden');
      await repo.writeConcept('index.md', 'Index');
      await repo.writeConcept('log.md', 'Log');
      await fs.writeFile(path.join(tmpDir, 'ignored.txt'), 'Not MD');

      const concepts = await repo.listConcepts();
      expect(concepts).toEqual(['alpha.md', 'beta.md']);
    });

    it('lists subdirectories and ignores hidden dot-directories', async () => {
      const repo = new FileSystemRepository(tmpDir);
      await repo.writeConcept('folder1/doc.md', 'Doc 1');
      await repo.writeConcept('folder2/doc.md', 'Doc 2');
      await fs.mkdir(path.join(tmpDir, '.git'), { recursive: true });

      const subdirs = await repo.listSubdirectories();
      expect(subdirs).toEqual(['folder1', 'folder2']);

      expect(await repo.listConcepts('.git')).toEqual([]);
      expect(await repo.listSubdirectories('.git')).toEqual([]);
    });

    it('deletes concepts safely', async () => {
      const repo = new FileSystemRepository(tmpDir);
      await repo.writeConcept('temp.md', 'Temporary');
      expect(await repo.exists('temp.md')).toBe(true);

      await repo.deleteConcept('temp.md');
      expect(await repo.exists('temp.md')).toBe(false);
    });
  });

  describe('NodeFileAuditLogger (OKF v0.3 §9)', () => {
    it('creates log.md with date heading and prose bullet entries (no frontmatter)', async () => {
      const logger = new NodeFileAuditLogger(tmpDir);
      const logFilePath = await logger.append({
        actor: 'human:luis',
        action: 'create',
        target: 'guide.md',
        summary: 'Created guide concept',
        timestamp: '2026-09-26T12:00:00.000Z',
      });

      expect(logFilePath).toBe(path.join(tmpDir, 'log.md').replace(/\\/g, '/'));
      const content = await fs.readFile(logFilePath, 'utf8');

      expect(content.startsWith('---')).toBe(false);
      expect(content).toContain('# Directory Update Log');
      expect(content).toContain('## 2026-09-26');
      expect(content).toContain(
        '* **Creation**: Created guide concept ([guide.md](guide.md)) by `human:luis`.'
      );
    });

    it('groups entries by date with newest date first (§9)', async () => {
      const logger = new NodeFileAuditLogger(tmpDir);
      await logger.append({
        actor: 'process:ci',
        action: 'verify',
        target: 'bundle',
        summary: 'Passed validation',
        timestamp: '2026-09-20T12:00:00Z',
      });

      await logger.append({
        actor: 'agent/v1.0.0',
        action: 'update',
        target: 'concept.md',
        summary: 'Updated concept tags',
        timestamp: '2026-09-26T13:00:00Z',
      });

      const logContent = await fs.readFile(path.join(tmpDir, 'log.md'), 'utf8');
      const idxNew = logContent.indexOf('## 2026-09-26');
      const idxOld = logContent.indexOf('## 2026-09-20');
      expect(idxNew).toBeGreaterThan(-1);
      expect(idxOld).toBeGreaterThan(idxNew);
      expect(logContent).toContain('process:ci');
      expect(logContent).toContain('agent/v1.0.0');
    });

    it('keeps newest-first order when appending an older date and preserves CRLF line endings (§9)', async () => {
      const logPath = path.join(tmpDir, 'log.md');
      await fs.writeFile(
        logPath,
        '# Directory Update Log\r\n\r\n## 2026-09-26\r\n* **Update**: Existing entry.\r\n',
        'utf8'
      );

      const logger = new NodeFileAuditLogger(tmpDir);
      // Append an older date after a newer date
      await logger.append({
        actor: 'human:alice',
        action: 'create',
        target: 'old.md',
        summary: 'Older backfill',
        timestamp: '2026-09-15T10:00:00Z',
      });
      // Append to the same existing CRLF date heading
      await logger.append({
        actor: 'human:bob',
        action: 'update',
        target: 'same.md',
        summary: 'Same day update',
        timestamp: '2026-09-26T15:00:00Z',
      });

      const content = await fs.readFile(logPath, 'utf8');
      expect(content.indexOf('## 2026-09-26')).toBeLessThan(
        content.indexOf('## 2026-09-15')
      );
      // Should NOT create duplicate ## 2026-09-26 headings on CRLF files
      expect(content.match(/^## 2026-09-26/gm)).toHaveLength(1);
      expect(content).toContain('Same day update');
      expect(content).toContain('Older backfill');
    });

    it('percent-encodes spaces and parentheses in target links and safely fences backticks in actor', async () => {
      const logger = new NodeFileAuditLogger(tmpDir);
      await logger.append({
        actor: 'human:a`b',
        action: 'create',
        target: 'docs/my concept (v2).md',
        summary: 'Created concept with spaces',
        timestamp: '2026-09-26T12:00:00Z',
      });

      const content = await fs.readFile(path.join(tmpDir, 'log.md'), 'utf8');
      expect(content).toContain(
        '([docs/my concept (v2).md](docs/my%20concept%20%28v2%29.md))'
      );
      expect(content).toContain('by ``human:a`b``.');

      await logger.append({
        actor: 'human:luis',
        action: 'update',
        target: 'https://example.com/my spec (v2)',
        summary: 'Linked external target',
        timestamp: '2026-09-26T12:05:00Z',
      });

      const updated = await fs.readFile(path.join(tmpDir, 'log.md'), 'utf8');
      expect(updated).toContain(
        '([https://example.com/my spec (v2)](https://example.com/my%20spec%20%28v2%29))'
      );
    });
  });
});
