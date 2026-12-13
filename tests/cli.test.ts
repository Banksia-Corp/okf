import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { runCli } from '../src/node/cli.js';

describe('CLI Commands End-to-End Integration', () => {
  let tmpDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'okf-cli-test-suite-'));
    process.chdir(tmpDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  describe('help and option flags', () => {
    it('displays help when no command or --help is specified', async () => {
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code1 = await runCli([]);
      expect(code1).toBe(0);
      expect(logSpy).toHaveBeenCalledWith(
        expect.stringContaining('Open Knowledge Format (OKF v0.3) CLI')
      );

      const code2 = await runCli(['--help']);
      expect(code2).toBe(0);
      logSpy.mockRestore();
    });

    it('returns error code for unknown command', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      const code = await runCli(['unknown-command']);
      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Unknown command: unknown-command')
      );

      errorSpy.mockRestore();
      logSpy.mockRestore();
    });
  });

  describe('validate command', () => {
    it('validates a single valid OKF markdown file', async () => {
      const validDoc = `---
type: concept
title: Valid Concept
status: stable
---
# Content
Valid body.
`;
      await fs.writeFile(path.join(tmpDir, 'valid.md'), validDoc);

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['validate', 'valid.md']);
      logSpy.mockRestore();

      expect(code).toBe(0);
    });

    it('returns exit code 1 for invalid frontmatter', async () => {
      const invalidDoc = `---
type: concept
generated:
  by: not-a-valid-actor
---
Invalid actor in frontmatter.
`;
      await fs.writeFile(path.join(tmpDir, 'invalid.md'), invalidDoc);

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await runCli(['validate', 'invalid.md']);
      errorSpy.mockRestore();

      expect(code).toBe(1);
    });

    it('warns with exit code 0 for non-concept markdown files like README.md (§3.2, §11.1)', async () => {
      await fs.writeFile(
        path.join(tmpDir, 'README.md'),
        '# Readme\n\nPlain docs without frontmatter.\n'
      );

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const code = await runCli(['validate', 'README.md']);

      expect(code).toBe(0);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('Skipped non-concept file')
      );
      warnSpy.mockRestore();
    });

    it('fails validation on malformed index.md, subdirectory index.md frontmatter, and invalid log.md headings (§8, §9, §11.1)', async () => {
      await fs.writeFile(
        path.join(tmpDir, 'index.md'),
        '---\ntitle: [unclosed\n---\n# Root\n'
      );
      await fs.mkdir(path.join(tmpDir, 'sub'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'sub/index.md'),
        '---\ntitle: Forbidden\n---\n# Sub\n'
      );
      await fs.writeFile(
        path.join(tmpDir, 'log.md'),
        '# Directory Update Log\n\n## May 22 2026\n* Entry\n'
      );

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['validate', tmpDir]);

      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Malformed YAML frontmatter in index.md')
      );
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Subdirectory index.md MUST NOT contain YAML')
      );
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Invalid log.md date heading')
      );
      errorSpy.mockRestore();
      logSpy.mockRestore();
    });

    it('validates directory of concepts and summarizes count', async () => {
      await fs.writeFile(
        path.join(tmpDir, 'concept1.md'),
        '---\ntype: concept\ntitle: One\n---\nBody\n'
      );
      await fs.writeFile(
        path.join(tmpDir, 'concept2.md'),
        '---\ntype: concept\ntitle: Two\n---\nBody\n'
      );

      const logs: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
        logs.push(args.join(' '));
      });

      const code = await runCli(['validate', tmpDir]);
      logSpy.mockRestore();

      expect(code).toBe(0);
      expect(
        logs.some((l) => l.includes('Validation complete: 2 valid, 0 invalid.'))
      ).toBe(true);
    });
  });

  describe('index command', () => {
    it('generates index.md in target directory', async () => {
      await fs.writeFile(
        path.join(tmpDir, 'auth.md'),
        `---
type: security
title: Authentication
description: Authentication mechanics
---
# Auth
`
      );

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['index', tmpDir]);
      logSpy.mockRestore();

      expect(code).toBe(0);

      const indexPath = path.join(tmpDir, 'index.md');
      const content = await fs.readFile(indexPath, 'utf8');
      expect(content).toContain('# Concepts');
      expect(content).toContain(
        '* [Authentication](auth.md) - Authentication mechanics'
      );
    });

    it('preserves existing bundle-root index.md frontmatter on regeneration (§8.1)', async () => {
      const rootIndex = `---
okf_version: "0.3"
title: Acme finance
description: Income-statement metrics.
license: CC-BY-4.0
---

# Old Content
`;
      await fs.writeFile(path.join(tmpDir, 'index.md'), rootIndex);
      await fs.writeFile(
        path.join(tmpDir, 'revenue.md'),
        '---\ntype: Metric\ntitle: Revenue\ndescription: Annual revenue.\n---\nBody'
      );

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['index', tmpDir]);
      logSpy.mockRestore();

      expect(code).toBe(0);
      const updated = await fs.readFile(path.join(tmpDir, 'index.md'), 'utf8');
      expect(updated).toContain('okf_version: "0.3"');
      expect(updated).toContain('title: Acme finance');
      expect(updated).toContain('license: CC-BY-4.0');
      expect(updated).toContain('* [Revenue](revenue.md) - Annual revenue.');
    });

    it('preserves empty frontmatter blocks (---\\n---) in index.md on regeneration', async () => {
      await fs.writeFile(path.join(tmpDir, 'index.md'), '---\n---\n# Old\n');
      await fs.writeFile(
        path.join(tmpDir, 'doc.md'),
        '---\ntype: concept\ntitle: Doc\n---\nBody'
      );

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code = await runCli(['index', tmpDir]);
      logSpy.mockRestore();

      expect(code).toBe(0);
      const updated = await fs.readFile(path.join(tmpDir, 'index.md'), 'utf8');
      expect(updated.startsWith('---\n---\n\n')).toBe(true);
      expect(updated).toContain('* [Doc](doc.md)');

      // Re-index when body also contains a markdown horizontal rule (---)
      await fs.writeFile(
        path.join(tmpDir, 'index.md'),
        '---\n---\n\n# Old\n\n---\n'
      );
      const logSpy2 = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code2 = await runCli(['index', tmpDir]);
      logSpy2.mockRestore();

      expect(code2).toBe(0);
      const updated2 = await fs.readFile(path.join(tmpDir, 'index.md'), 'utf8');
      expect(updated2).toBe('---\n---\n\n# Concepts\n\n* [Doc](doc.md)\n');
    });

    it('fails when index is targeted on a non-directory file', async () => {
      const filePath = path.join(tmpDir, 'file.md');
      await fs.writeFile(filePath, 'plain file');

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await runCli(['index', filePath]);
      errorSpy.mockRestore();

      expect(code).toBe(1);
    });
  });

  describe('attest command', () => {
    it('attests a valid Attested Computation concept', async () => {
      const attestDoc = `---
type: Attested Computation
title: Run Build Verification
status: stable
runtime: bigquery
executor:
  resource: /references/skills/run-on-bq.md
  receipt: [job_id, executed_sql, result]
attester:
  resource: /references/attesters/sql-equality.py
---
# Computation

\`\`\`sql
SELECT 1
\`\`\`
`;
      await fs.writeFile(path.join(tmpDir, 'task.md'), attestDoc);

      const logs: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
        logs.push(args.join(' '));
      });

      const code = await runCli(['attest', 'task.md']);
      logSpy.mockRestore();

      expect(code).toBe(0);
      expect(
        logs.some((l) =>
          l.includes('[ATTESTATION READY] Attestation ready (runtime: bigquery')
        )
      ).toBe(true);
    });

    it('fails attestation when referenced external computation file does not exist (§10.3)', async () => {
      const missingCompDoc = `---
type: Attested Computation
runtime: bigquery
computation: /references/computations/missing.sql
attester:
  resource: /references/attesters/sql-equality.py
---
Uses external computation file.
`;
      await fs.writeFile(path.join(tmpDir, 'missing-comp.md'), missingCompDoc);

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await runCli(['attest', 'missing-comp.md']);
      errorSpy.mockRestore();

      expect(code).toBe(1);
    });

    it('passes attestation for existing root-relative and file-relative external computation files (§10.3)', async () => {
      await fs.writeFile(
        path.join(tmpDir, 'index.md'),
        '---\nokf_version: "0.3"\n---\n# Bundle\n'
      );
      await fs.mkdir(path.join(tmpDir, 'references/computations'), {
        recursive: true,
      });
      await fs.mkdir(path.join(tmpDir, 'computations'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'references/computations/revenue.sql'),
        'SELECT 1;\n'
      );
      await fs.writeFile(
        path.join(tmpDir, 'computations/local.sql'),
        'SELECT 2;\n'
      );
      await fs.writeFile(
        path.join(tmpDir, 'computations/root-ref.md'),
        `---
type: Attested Computation
runtime: bigquery
computation: /references/computations/revenue.sql
attester:
  resource: /references/attesters/sql-equality.py
---
Uses root-relative file.
`
      );
      await fs.writeFile(
        path.join(tmpDir, 'computations/rel-ref.md'),
        `---
type: Attested Computation
runtime: bigquery
computation: ./local.sql
attester:
  resource: /references/attesters/sql-equality.py
---
Uses file-relative file.
`
      );

      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
      const code1 = await runCli(['attest', 'computations/root-ref.md']);
      const code2 = await runCli(['attest', 'computations/rel-ref.md']);
      logSpy.mockRestore();

      expect(code1).toBe(0);
      expect(code2).toBe(0);
    });

    it('fails attestation if concept type is not Attested Computation', async () => {
      const plainDoc = `---
type: concept
title: Plain Concept
---
Not a computation.
`;
      await fs.writeFile(path.join(tmpDir, 'plain.md'), plainDoc);

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const code = await runCli(['attest', 'plain.md']);

      expect(code).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('is not an Attested Computation')
      );
      errorSpy.mockRestore();
    });
  });

  describe('graph command', () => {
    beforeEach(async () => {
      await fs.writeFile(
        path.join(tmpDir, 'node-a.md'),
        `---
type: service
title: Node A
---
Points to [Node B](./node-b.md)
`
      );

      await fs.writeFile(
        path.join(tmpDir, 'node-b.md'),
        `---
type: database
title: Node B
---
Leaf node
`
      );
    });

    it('outputs human-readable graph representation', async () => {
      const logs: string[] = [];
      const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
        logs.push(args.join(' '));
      });

      const code = await runCli(['graph', tmpDir]);
      logSpy.mockRestore();

      expect(code).toBe(0);
      expect(
        logs.some((l) => l.includes('Knowledge Graph (2 nodes, 1 edges)'))
      ).toBe(true);
      expect(logs.some((l) => l.includes('node-a -> node-b'))).toBe(true);
    });

    it('outputs valid JSON when --json flag is provided', async () => {
      let jsonOutput = '';
      const logSpy = vi.spyOn(console, 'log').mockImplementation((output) => {
        jsonOutput = String(output);
      });

      const code = await runCli(['graph', tmpDir, '--json']);
      logSpy.mockRestore();

      expect(code).toBe(0);
      const parsed = JSON.parse(jsonOutput);
      expect(parsed.version).toBe('0.3');
      expect(parsed.nodes).toHaveLength(2);
      expect(parsed.edges).toHaveLength(1);
      expect(parsed.edges[0].source).toBe('node-a');
      expect(parsed.edges[0].target).toBe('node-b');
    });
  });
});
