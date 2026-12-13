import { describe, it, expect } from 'vitest';
import {
  GrayMatterParser,
  parseConceptContent,
  stringifyConcept,
} from '../src/parser.js';
import { Concept, Verified } from '../src/schema.js';

describe('OKF v0.3 Markdown Parser', () => {
  const parser = new GrayMatterParser();

  it('parses valid frontmatter and body into a Concept', () => {
    const raw = `---
type: architecture
title: Universal Decoupled Architecture
status: stable
tags:
  - architecture
  - core
---

# Universal Architecture

Body content here.
`;

    const res = parser.parse(raw, 'concepts/architecture.md');
    expect(res.valid).toBe(true);
    expect(res.isConcept).toBe(true);
    expect(res.errors).toBeUndefined();
    expect(res.concept).toBeDefined();

    const concept = res.concept!;
    expect(concept.id).toBe('concepts/architecture');
    expect(concept.filepath).toBe('concepts/architecture.md');
    expect(concept.frontmatter.type).toBe('architecture');
    expect(concept.frontmatter.title).toBe('Universal Decoupled Architecture');
    expect(concept.frontmatter.status).toBe('stable');
    expect(concept.frontmatter.tags).toEqual(['architecture', 'core']);
    expect(concept.body).toBe('# Universal Architecture\n\nBody content here.');
  });

  it('identifies non-concept markdown files (no frontmatter or missing type) with isConcept: false (§3.2)', () => {
    const readme = '# Project README\n\nJust regular documentation.';
    const resReadme = parser.parse(readme, 'README.md');
    expect(resReadme.valid).toBe(false);
    expect(resReadme.isConcept).toBe(false);

    const noType = `---
title: Untitled Doc
---
No type key here.
`;
    const resNoType = parser.parse(noType, 'notes.md');
    expect(resNoType.valid).toBe(false);
    expect(resNoType.isConcept).toBe(false);
  });

  it('normalizes single-item list fields without splitting scalar tags on commas (§11.2)', () => {
    const raw = `---
type: concept
tags: "finance, revenue"
sources:
  id: src-1
  resource: https://example.com/spec
verified:
  by: human:luis
  at: "2026-09-26T00:00:00Z"
parameters:
  name: year
  type: integer
---
Normalized content.
`;
    const res = parser.parse(raw, 'normalized.md');
    expect(res.valid).toBe(true);
    expect(res.concept?.frontmatter.tags).toEqual(['finance, revenue']);
    expect(res.concept?.frontmatter.sources).toHaveLength(1);
    expect(Array.isArray(res.concept?.frontmatter.verified)).toBe(true);
    expect((res.concept?.frontmatter.verified as Verified[])[0].by).toBe(
      'human:luis'
    );
    expect(res.concept?.frontmatter.parameters).toHaveLength(1);
  });

  it('treats null, empty string, and empty list as absent and warns on incomplete entries (§11.2)', () => {
    const raw = `---
type: concept
status: custom-lifecycle
stale_after: ""
tags: []
verified:
  - by: human:luis
  - by: human:alice
    at: "2026-09-26T00:00:00Z"
---
Body.
`;
    const res = parser.parse(raw, 'lenient.md');
    expect(res.valid).toBe(true);
    expect(res.concept?.frontmatter.stale_after).toBeUndefined();
    expect(res.concept?.frontmatter.tags).toBeUndefined();
    expect(res.concept?.frontmatter.status).toBe('custom-lifecycle');
    expect(res.concept?.frontmatter.verified).toHaveLength(1);
    expect(res.warnings?.length).toBeGreaterThanOrEqual(2);
  });

  it('strips nested empty values, skips generated missing by, and warns on malformed stale_after (§5.5, §11.2)', () => {
    const raw = `---
type: concept
stale_after: "not-a-date"
generated:
  at: "2026-09-26T00:00:00Z"
sources:
  - resource: https://example.com/spec
    author: ""
    last_modified: null
verified:
  - by: "   "
    at: "2026-09-26T00:00:00Z"
  - by: human:alice
    at: "2026-09-26T00:00:00Z"
---
Body.
`;
    const res = parser.parse(raw, 'nested-lenient.md');
    expect(res.valid).toBe(true);
    expect(res.concept?.frontmatter.generated).toBeUndefined();
    expect(res.concept?.frontmatter.sources).toHaveLength(1);
    expect(res.concept?.frontmatter.sources?.[0].author).toBeUndefined();
    expect(res.concept?.frontmatter.verified).toHaveLength(1);
    expect(res.concept?.frontmatter.stale_after).toBe('not-a-date');
    expect(res.warnings?.some((w) => w.includes('Malformed stale_after'))).toBe(
      true
    );
  });

  it('reports non-mapping YAML frontmatter as invalid (not isConcept: false, §11.1)', () => {
    const raw = `---
- item1
- item2
---
Body.
`;
    const res = parser.parse(raw, 'array-frontmatter.md');
    expect(res.valid).toBe(false);
    expect(res.isConcept).toBe(true);
    expect(res.errors?.some((e) => e.includes('YAML mapping'))).toBe(true);
  });

  it('returns valid: false when frontmatter is malformed YAML', () => {
    const raw = `---
type: [unclosed list
---
Content
`;
    const res = parser.parse(raw, 'broken-yaml.md');
    expect(res.valid).toBe(false);
    expect(res.isConcept).toBe(true);
    expect(res.errors?.length).toBeGreaterThan(0);
  });

  it('non-destructively stringifies concept back to markdown with frontmatter', () => {
    const concept: Concept = {
      id: 'docs/test',
      filepath: 'docs/test.md',
      frontmatter: {
        type: 'test-concept',
        title: 'Round Trip Test',
        status: 'stable',
        tags: ['vitest', 'unit'],
      },
      body: '## Hello World\n\nThis is a non-destructive test.',
    };

    const serialized = parser.stringify(concept);
    expect(serialized).toContain('type: test-concept');
    expect(serialized).toContain('title: Round Trip Test');
    expect(serialized).toContain('## Hello World');

    const reparsed = parser.parse(serialized, 'docs/test.md');
    expect(reparsed.valid).toBe(true);
    expect(reparsed.concept?.frontmatter.type).toBe('test-concept');
    expect(reparsed.concept?.frontmatter.title).toBe('Round Trip Test');
    expect(reparsed.concept?.body).toBe(concept.body);
  });

  it('exports functional helpers parseConceptContent and stringifyConcept', () => {
    const raw = `---
type: concept
title: Helper Test
---
Helper body.
`;
    const parsed = parseConceptContent(raw, 'helper.md');
    expect(parsed.valid).toBe(true);
    expect(parsed.concept?.frontmatter.title).toBe('Helper Test');

    const stringified = stringifyConcept(parsed.concept!);
    expect(stringified).toContain('type: concept');
    expect(stringified).toContain('Helper body.');
  });

  it('preserves empty x-* extension keys on parse() -> stringify() while stripping known empty OKF keys (§4.1, §11.2)', () => {
    const raw = `---
type: concept
stale_after: ""
tags: []
x-empty-str: ""
x-empty-list: []
x-null-val: null
usage_window:
  from: ""
  x-window-note: ""
sources:
  - resource: https://example.com/spec
    author: ""
    usage_window:
      to: ""
      x-src-window: ""
    x-source-empty: ""
---
Extension preservation body.
`;
    const parsed = parser.parse(raw, 'extensions.md');
    expect(parsed.valid).toBe(true);
    const fm = parsed.concept!.frontmatter;

    // Known empty OKF keys are stripped per §11.2
    expect(fm.stale_after).toBeUndefined();
    expect(fm.tags).toBeUndefined();
    expect(fm.usage_window?.from).toBeUndefined();
    expect(fm.sources?.[0].author).toBeUndefined();
    expect(fm.sources?.[0].usage_window?.to).toBeUndefined();

    // Empty extension keys are preserved at top level and nested levels per §4.1
    expect(fm['x-empty-str']).toBe('');
    expect(fm['x-empty-list']).toEqual([]);
    expect(fm['x-null-val']).toBeNull();
    expect(fm.usage_window?.['x-window-note']).toBe('');
    expect(fm.sources?.[0]['x-source-empty']).toBe('');
    expect(fm.sources?.[0].usage_window?.['x-src-window']).toBe('');

    const roundTrip = parser.parse(
      parser.stringify(parsed.concept!),
      'extensions.md'
    );
    expect(roundTrip.valid).toBe(true);
    expect(roundTrip.concept?.frontmatter['x-empty-str']).toBe('');
    expect(roundTrip.concept?.frontmatter['x-empty-list']).toEqual([]);
    expect(roundTrip.concept?.frontmatter['x-null-val']).toBeNull();
    expect(roundTrip.concept?.frontmatter.usage_window?.['x-window-note']).toBe(
      ''
    );
    expect(roundTrip.concept?.frontmatter.sources?.[0]['x-source-empty']).toBe(
      ''
    );
    expect(
      roundTrip.concept?.frontmatter.sources?.[0].usage_window?.['x-src-window']
    ).toBe('');
  });
});
