import { describe, it, expect, vi } from 'vitest';
import { Client } from '../src/client.js';
import { InMemoryRepository } from '../src/repository.js';

describe('Universal OKF Client', () => {
  it('reads and parses valid concepts through repository abstraction', async () => {
    const repo = new InMemoryRepository({
      'concepts/overview.md': `---
type: concept
title: Overview Document
status: active
---
# Overview
This is an overview.
`,
    });

    const client = new Client({ repository: repo });
    const concept = await client.getConcept('concepts/overview.md');

    expect(concept.id).toBe('concepts/overview');
    expect(concept.frontmatter.title).toBe('Overview Document');
    expect(concept.body).toBe('# Overview\nThis is an overview.');
  });

  it('throws descriptive error on invalid concept frontmatter', async () => {
    const repo = new InMemoryRepository({
      'broken.md': `---
status: active
---
Missing type field.
`,
    });

    const client = new Client({ repository: repo });
    await expect(client.getConcept('broken.md')).rejects.toThrow(
      /Invalid OKF concept at broken\.md/
    );
  });

  it('creates and saves new concepts to repository', async () => {
    const repo = new InMemoryRepository();
    const client = new Client({ repository: repo });

    const created = await client.createConcept({
      filepath: 'new-doc.md',
      title: 'New Documentation',
      type: 'guide',
      tags: ['guide', 'getting-started'],
      body: 'Body content.',
    });

    expect(created.id).toBe('new-doc');
    expect(created.frontmatter.title).toBe('New Documentation');
    expect(await repo.exists('new-doc.md')).toBe(true);

    const savedRaw = await repo.readConcept('new-doc.md');
    expect(savedRaw).toContain('type: guide');
    expect(savedRaw).toContain('title: New Documentation');
  });

  it('prevents overwriting existing concept on create unless force option is true', async () => {
    const repo = new InMemoryRepository({
      'existing.md': `---
type: concept
title: Existing
---
Original.
`,
    });

    const client = new Client({ repository: repo });

    await expect(
      client.createConcept({
        filepath: 'existing.md',
        title: 'Collision',
      })
    ).rejects.toThrow(/already exists/);

    const overwritten = await client.createConcept({
      filepath: 'existing.md',
      title: 'Forced Overwrite',
      force: true,
    });
    expect(overwritten.frontmatter.title).toBe('Forced Overwrite');
  });

  it('lists all valid concepts recursively, skips non-concept .md files via onSkip, and calls onError for malformed concepts (§3.2)', async () => {
    const repo = new InMemoryRepository({
      'valid-root.md': `---
type: concept
title: Root Concept
---
Valid
`,
      'docs/valid-nested.md': `---
type: guide
title: Nested Concept
---
Valid
`,
      'docs/README.md': `# Readme
Not a concept (no frontmatter).
`,
      'docs/invalid.md': `---
type: [unclosed list
---
Malformed YAML
`,
    });

    const onErrorSpy = vi.fn();
    const onSkipSpy = vi.fn();
    const client = new Client({
      repository: repo,
      onError: onErrorSpy,
      onSkip: onSkipSpy,
    });

    const concepts = await client.listAllConcepts();
    expect(concepts).toHaveLength(2);
    expect(concepts.map((c) => c.id).sort()).toEqual([
      'docs/valid-nested',
      'valid-root',
    ]);

    expect(onSkipSpy).toHaveBeenCalledTimes(1);
    expect(onSkipSpy).toHaveBeenCalledWith(
      'docs/README.md',
      expect.any(String)
    );
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(onErrorSpy).toHaveBeenCalledWith(
      'docs/invalid.md',
      expect.any(Error)
    );
  });

  it('memoizes knowledge graph and clears cache on saveConcept / createConcept', async () => {
    const repo = new InMemoryRepository({
      'a.md': `---
type: concept
title: A
---
Link [B](./b.md)
`,
      'b.md': `---
type: concept
title: B
---
Leaf
`,
    });

    const client = new Client({ repository: repo });
    const graph1 = await client.buildGraph();
    const graph2 = await client.buildGraph();
    expect(graph1).toBe(graph2); // Same memoized reference

    // Creating a new concept clears graph cache
    await client.createConcept({
      filepath: 'c.md',
      title: 'C',
    });

    const graph3 = await client.buildGraph();
    expect(graph3).not.toBe(graph1); // Cache was cleared
    expect(graph3.nodes).toHaveLength(3);
  });

  it('delegates traversal queries to memoized graph', async () => {
    const repo = new InMemoryRepository({
      'a.md': `---
type: concept
title: A
---
Link [B](./b.md)
`,
      'b.md': `---
type: concept
title: B
---
Leaf
`,
    });

    const client = new Client({ repository: repo });
    const deps = await client.getDependencies('a');
    expect(deps).toHaveLength(1);
    expect(deps[0].id).toBe('b');

    const dependents = await client.getDependents('b');
    expect(dependents).toHaveLength(1);
    expect(dependents[0].id).toBe('a');

    const neighbors = await client.getNeighbors('a');
    expect(neighbors).toHaveLength(1);
    expect(neighbors[0].id).toBe('b');
  });

  it('finds concepts using ConceptFilter criteria', async () => {
    const repo = new InMemoryRepository({
      'a.md': `---
type: architecture
title: Arch A
status: stable
---
Content
`,
      'b.md': `---
type: guide
title: Guide B
status: draft
---
Content
`,
    });

    const client = new Client({ repository: repo });
    const stableArch = await client.findConcepts({
      type: 'architecture',
      status: 'stable',
    });
    expect(stableArch).toHaveLength(1);
    expect(stableArch[0].id).toBe('a');
  });

  it('auto-detects okf_version from bundle-root index.md in buildGraph (§8.1, §12.1)', async () => {
    const repo = new InMemoryRepository({
      'index.md': '---\nokf_version: "0.3"\n---\n# Bundle\n',
      'metrics/old.md':
        '---\ntype: Metric\nstatus: deprecated\nsuperseded_by: tables/orders.md\n---\nOld\n',
      'tables/orders.md': '---\ntype: Table\n---\nOrders\n',
    });

    const client = new Client({ repository: repo });
    const graph = await client.buildGraph();
    // okf_version: "0.3" disables v0.2 bare-path bundle-root fallback
    expect(graph.edges).toHaveLength(0);
  });

  it('rejects reserved filenames (index.md, log.md) and dot-prefixed paths in getConcept and createConcept (§3.1, §3.2)', async () => {
    const repo = new InMemoryRepository({
      'index.md': '---\ntype: concept\n---\nReserved',
      'sub/log.md': '---\ntype: concept\n---\nReserved',
      '.hidden.md': '---\ntype: concept\n---\nHidden',
      'docs/.secret/item.md': '---\ntype: concept\n---\nHidden nested',
      './concepts/valid.md': '---\ntype: concept\ntitle: Valid\n---\nBody',
    });
    const client = new Client({ repository: repo });

    for (const badPath of [
      'index.md',
      'log.md',
      'sub/index.md',
      'sub/log.md',
      'index.md/.',
      'sub/log.md/./',
    ]) {
      await expect(client.getConcept(badPath)).rejects.toThrow(
        /Reserved OKF filename/
      );
      await expect(
        client.createConcept({ filepath: badPath, title: 'Bad' })
      ).rejects.toThrow(/Reserved OKF filename/);
    }

    for (const hiddenPath of ['.hidden.md', 'docs/.secret/item.md']) {
      await expect(client.getConcept(hiddenPath)).rejects.toThrow(
        /Dot-prefixed hidden path/
      );
      await expect(
        client.createConcept({ filepath: hiddenPath, title: 'Hidden' })
      ).rejects.toThrow(/Dot-prefixed hidden path/);
    }

    // Relative ./ prefix is permitted
    const valid = await client.getConcept('./concepts/valid.md');
    expect(valid.frontmatter.title).toBe('Valid');
  });
});
