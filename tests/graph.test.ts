import { describe, it, expect } from 'vitest';
import {
  resolveRelativePosix,
  extractMarkdownLinks,
  buildGraph,
  getDependencies,
  getDependents,
  getNeighbors,
  filterConcepts,
} from '../src/graph.js';
import { Concept } from '../src/schema.js';

describe('OKF v0.3 Knowledge Graph & Traversal Engine', () => {
  describe('resolveRelativePosix', () => {
    it('resolves relative and root-relative links (§6)', () => {
      expect(resolveRelativePosix('concepts/auth.md', './session.md')).toBe(
        'concepts/session'
      );
      expect(resolveRelativePosix('concepts/auth.md', 'session.md')).toBe(
        'concepts/session'
      );
      expect(
        resolveRelativePosix('concepts/auth/token.md', '../crypto.md')
      ).toBe('concepts/crypto');
      expect(
        resolveRelativePosix('concepts/auth/token.md', '/tables/customers.md')
      ).toBe('tables/customers');
    });

    it('decodes percent-encoded URI references and strips hashes/queries (§6)', () => {
      expect(
        resolveRelativePosix('concepts/auth.md', './my%20concept.md#token-flow')
      ).toBe('concepts/my concept');
    });
  });

  describe('extractMarkdownLinks', () => {
    it('extracts inline, full/collapsed, and shortcut reference markdown links while ignoring code blocks and footnotes (§6.1)', () => {
      const markdown = `
# System Architecture
Refer to [Session Management](./session.md) and [Security Policy](../policy/security.md#rules).
Also check [Token Guide](<./tokens.md>) and [Root Table](/tables/orders.md).
See [Ref Target][ref-doc] and [short-ref] for details.[^src-note]

Inline \`[Fake Inline](./fake.md)\` must be ignored.

\`\`\`markdown
[Fake Block](./fake-block.md)
\`\`\`

[ref-doc]: ./referenced.md
[short-ref]: <./my%20shortcut.md>
[^src-note]: ./footnote-not-a-link.md
`;
      const links = extractMarkdownLinks(markdown);
      expect(links).toEqual([
        { label: 'Session Management', link: './session.md' },
        { label: 'Security Policy', link: '../policy/security.md#rules' },
        { label: 'Token Guide', link: './tokens.md' },
        { label: 'Root Table', link: '/tables/orders.md' },
        { label: 'Ref Target', link: './referenced.md' },
        { label: 'short-ref', link: './my%20shortcut.md' },
      ]);
    });

    it('ignores external URLs, images, mailto, and non-markdown links', () => {
      const markdown = `
![Architecture Diagram](./assets/diagram.png)
Read more at [Documentation](https://okf.banksia.io).
Contact us at [Support](mailto:support@banksia.io).
Reference [RFC](./rfc.txt).
`;
      const links = extractMarkdownLinks(markdown);
      expect(links).toEqual([]);
    });
  });

  describe('buildGraph & Edge Traversal', () => {
    const concepts: Concept[] = [
      {
        id: 'concepts/a',
        filepath: 'concepts/a.md',
        frontmatter: { type: 'core', title: 'Concept A', status: 'stable' },
        body: 'Depends on [Concept B](./b.md) and [Concept C](./c.md).',
      },
      {
        id: 'concepts/b',
        filepath: 'concepts/b.md',
        frontmatter: { type: 'service', title: 'Concept B', status: 'stable' },
        body: 'Depends on [Concept C](./c.md).',
      },
      {
        id: 'concepts/c',
        filepath: 'concepts/c.md',
        frontmatter: {
          type: 'database',
          title: 'Concept C',
          status: 'stable',
          tags: ['storage'],
        },
        body: 'Leaf node without dependencies.',
      },
      {
        id: 'concepts/d',
        filepath: 'concepts/d.md',
        frontmatter: {
          type: 'core',
          title: 'Concept D',
          status: 'deprecated',
          superseded_by: './a.md',
          tags: ['experimental'],
        },
        body: 'Deprecated concept superseded via frontmatter path field.',
      },
    ];

    it('builds OKF v0.3 directed knowledge graph from links and path fields (§6.4)', () => {
      const graph = buildGraph(concepts);
      expect(graph.version).toBe('0.3');
      expect(graph.nodes).toHaveLength(4);

      // Edges: A->B (link), A->C (link), B->C (link), D->A (path-field: superseded_by)
      expect(graph.edges).toHaveLength(4);
      const supersededEdge = graph.edges.find(
        (e) => e.source === 'concepts/d' && e.target === 'concepts/a'
      );
      expect(supersededEdge).toBeDefined();
      expect(supersededEdge?.kind).toBe('path-field');
      expect(supersededEdge?.field).toBe('superseded_by');
    });

    it('supports v0.2 bare path-field bundle-root fallback when okfVersion is 0.2 or absent (§12.1)', () => {
      const bundleConcepts: Concept[] = [
        {
          id: 'metrics/old',
          filepath: 'metrics/old.md',
          frontmatter: {
            type: 'Metric',
            status: 'deprecated',
            // Bare path written from bundle root (v0.2 style)
            superseded_by: 'tables/orders.md',
          },
          body: '',
        },
        {
          id: 'tables/orders',
          filepath: 'tables/orders.md',
          frontmatter: { type: 'Table', status: 'stable' },
          body: '',
        },
      ];

      // Without okfVersion (or with '0.2'), fallback resolves from bundle root
      const v2Graph = buildGraph(bundleConcepts, { okfVersion: '0.2' });
      expect(v2Graph.edges).toHaveLength(1);
      expect(v2Graph.edges[0].target).toBe('tables/orders');

      // With okfVersion: '0.3', bare path resolves file-relative only (no fallback)
      const v3Graph = buildGraph(bundleConcepts, { okfVersion: '0.3' });
      expect(v3Graph.edges).toHaveLength(0);

      // Parses <major>.<minor> versions (e.g. '0.2.1' enables fallback, '0.3.1' / '1.0' disables)
      expect(
        buildGraph(bundleConcepts, { okfVersion: '0.2.1' }).edges
      ).toHaveLength(1);
      expect(
        buildGraph(bundleConcepts, { okfVersion: '0.1.0' }).edges
      ).toHaveLength(1);
      expect(
        buildGraph(bundleConcepts, { okfVersion: '0.3.1' }).edges
      ).toHaveLength(0);
      expect(
        buildGraph(bundleConcepts, { okfVersion: '1.0' }).edges
      ).toHaveLength(0);
    });

    it('only extracts superseded_by graph edges when status === "deprecated" (§5.4)', () => {
      const nonDeprecated: Concept[] = [
        {
          id: 'concepts/active-ish',
          filepath: 'concepts/active-ish.md',
          frontmatter: {
            type: 'concept',
            status: 'stable',
            superseded_by: './target.md',
          },
          body: '',
        },
        {
          id: 'concepts/draft-doc',
          filepath: 'concepts/draft-doc.md',
          frontmatter: {
            type: 'concept',
            status: 'draft',
            superseded_by: './target.md',
          },
          body: '',
        },
        {
          id: 'concepts/target',
          filepath: 'concepts/target.md',
          frontmatter: { type: 'concept', status: 'stable' },
          body: '',
        },
      ];

      const graph = buildGraph(nonDeprecated, { okfVersion: '0.3' });
      expect(graph.edges).toHaveLength(0);
    });

    it('ignores non-.md path fields (directories and scope descriptors) and preserves dual link + path-field edges (§5.1, §6.4)', () => {
      const bundleConcepts: Concept[] = [
        {
          id: 'tables/old',
          filepath: 'tables/old.md',
          frontmatter: {
            type: 'Table',
            status: 'deprecated',
            superseded_by: './orders.md',
            sources: [
              { resource: 'orders' }, // scope descriptor, not a .md file
              { resource: '/tables/orders/' }, // directory, not a .md file
            ],
          },
          body: 'Replaced by [Orders](./orders.md).',
        },
        {
          id: 'tables/orders',
          filepath: 'tables/orders.md',
          frontmatter: { type: 'Table', status: 'stable' },
          body: '',
        },
      ];

      const graph = buildGraph(bundleConcepts, { okfVersion: '0.3' });
      // Both the body link AND the superseded_by path-field edge are preserved
      expect(graph.edges).toHaveLength(2);
      expect(graph.edges.some((e) => e.kind === 'link')).toBe(true);
      expect(
        graph.edges.some(
          (e) => e.kind === 'path-field' && e.field === 'superseded_by'
        )
      ).toBe(true);
      // Scope descriptor and directory did not create sources edges
      expect(graph.edges.some((e) => e.field === 'sources')).toBe(false);
    });

    it('retrieves direct dependencies and dependents', () => {
      const graph = buildGraph(concepts);
      expect(
        getDependencies(graph, 'concepts/a')
          .map((c) => c.id)
          .sort()
      ).toEqual(['concepts/b', 'concepts/c']);
      expect(getDependencies(graph, 'concepts/c')).toEqual([]);
      expect(
        getDependents(graph, 'concepts/c')
          .map((c) => c.id)
          .sort()
      ).toEqual(['concepts/a', 'concepts/b']);
      expect(getDependents(graph, 'concepts/d')).toEqual([]);
    });

    it('performs BFS neighborhood queries by depth and direction', () => {
      const graph = buildGraph(concepts);
      expect(
        getNeighbors(graph, 'concepts/d', {
          depth: 1,
          direction: 'outgoing',
        }).map((c) => c.id)
      ).toEqual(['concepts/a']);
      expect(
        getNeighbors(graph, 'concepts/d', {
          depth: 2,
          direction: 'outgoing',
        })
          .map((c) => c.id)
          .sort()
      ).toEqual(['concepts/a', 'concepts/b', 'concepts/c']);
      expect(
        getNeighbors(graph, 'concepts/c', { depth: 1, direction: 'incoming' })
          .map((c) => c.id)
          .sort()
      ).toEqual(['concepts/a', 'concepts/b']);
      expect(
        getNeighbors(graph, 'concepts/b', { depth: 1, direction: 'both' })
          .map((c) => c.id)
          .sort()
      ).toEqual(['concepts/a', 'concepts/c']);
    });
  });

  describe('filterConcepts', () => {
    const list: Concept[] = [
      {
        id: '1',
        filepath: '1.md',
        frontmatter: {
          type: 'guide',
          status: 'stable',
          tags: ['frontend', 'react'],
          generated: {
            by: 'agent/v1.0.0',
            at: '2026-09-25T00:00:00Z',
          },
          verified: {
            by: 'human:luis',
            at: '2026-09-26T00:00:00Z',
          },
          stale_after: '2030-01-01',
        },
        body: '',
      },
      {
        id: '2',
        filepath: '2.md',
        frontmatter: {
          type: 'architecture',
          status: 'draft',
          tags: ['backend'],
          generated: {
            by: 'agent/v1.0.0',
            at: '2026-09-27T00:00:00Z',
          },
          // Verified BEFORE generated.at => unverified (§5.3)
          verified: {
            by: 'human:luis',
            at: '2026-09-26T00:00:00Z',
          },
          stale_after: '2020-01-01',
        },
        body: '',
      },
    ];

    it('filters by type, status, tags, current trust tier, and freshness', () => {
      expect(filterConcepts(list, { type: 'guide' })).toHaveLength(1);
      expect(
        filterConcepts(list, { type: ['guide', 'architecture'] })
      ).toHaveLength(2);
      expect(filterConcepts(list, { type: 'unknown' })).toHaveLength(0);
      expect(filterConcepts(list, { status: 'stable' })).toHaveLength(1);
      expect(filterConcepts(list, { status: 'draft' })).toHaveLength(1);
      expect(filterConcepts(list, { status: 'deprecated' })).toHaveLength(0);
      expect(filterConcepts(list, { tags: ['react'] })).toHaveLength(1);
      expect(filterConcepts(list, { tags: ['non-existent'] })).toHaveLength(0);
      expect(
        filterConcepts(list, { trustTier: 'human-reviewed' })
      ).toHaveLength(1);
      expect(filterConcepts(list, { trustTier: 'unverified' })).toHaveLength(1);
      expect(
        filterConcepts(list, { trustTier: 'machine-confirmed' })
      ).toHaveLength(0);
      expect(filterConcepts(list, { stale: true })).toHaveLength(1);
      expect(filterConcepts(list, { stale: false })).toHaveLength(1);
    });
  });
});
