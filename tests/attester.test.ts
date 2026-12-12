import { describe, it, expect } from 'vitest';
import {
  evaluateAttestedComputation,
  extractInlineComputation,
} from '../src/attester.js';
import { Concept } from '../src/schema.js';

describe('OKF v0.3 Attested Computation Evaluator (§10)', () => {
  describe('extractInlineComputation', () => {
    it('extracts the first fenced code block under an ATX Computation heading at any level', () => {
      const body = `
# Overview

Some text.

## Computation

\`\`\`sql
SELECT SUM(amount) AS revenue
FROM finance.recognized_revenue
WHERE fiscal_year = @year
\`\`\`

## Notes

\`\`\`sql
SELECT 1
\`\`\`
`;
      expect(extractInlineComputation(body)).toBe(
        'SELECT SUM(amount) AS revenue\nFROM finance.recognized_revenue\nWHERE fiscal_year = @year'
      );
    });

    it('returns undefined when Computation section has no fenced code block', () => {
      const body = `
# Computation

No code block here.

# Next Section

\`\`\`sql
SELECT 1
\`\`\`
`;
      expect(extractInlineComputation(body)).toBeUndefined();
    });

    it('ignores # Computation headings inside earlier code fences and inline backtick spans', () => {
      const body = `
# Examples

\`\`\`\`markdown
# Computation

\`\`\`sql
SELECT 'fake'
\`\`\`
\`\`\`\`

# Computation

Inline code \`\`\`SELECT 0\`\`\` is not a fence.

\`\`\`sql
SELECT 'real'
\`\`\`
`;
      expect(extractInlineComputation(body)).toBe("SELECT 'real'");
    });

    it('rejects empty fenced code blocks in evaluateAttestedComputation', () => {
      const concept: Concept = {
        id: 'computations/empty',
        filepath: 'computations/empty.md',
        frontmatter: {
          type: 'Attested Computation',
          runtime: 'bigquery',
          attester: { resource: '/references/attesters/check.py' },
        },
        body: '# Computation\n\n```sql\n   \n```',
      };
      expect(evaluateAttestedComputation(concept).passed).toBe(false);
    });
  });

  describe('evaluateAttestedComputation', () => {
    const fixedNow = new Date('2026-07-01T00:00:00.000Z');

    it('passes for a fresh inline Attested Computation (Appendix A revenue.md)', () => {
      const concept: Concept = {
        id: 'computations/revenue',
        filepath: 'computations/revenue.md',
        frontmatter: {
          type: 'Attested Computation',
          title: 'Revenue for fiscal year',
          status: 'stable',
          runtime: 'bigquery',
          parameters: [{ name: 'year', type: 'integer', required: true }],
          executor: {
            resource: '/references/skills/run-on-bq.md',
            receipt: ['job_id', 'executed_sql', 'result'],
          },
          attester: {
            resource: '/references/attesters/sql-equality.py',
          },
          stale_after: '2026-12-31T00:00:00Z',
        },
        body: '# Computation\n\n```sql\nSELECT SUM(amount) FROM finance.revenue\n```',
      };

      const res = evaluateAttestedComputation(concept, { now: fixedNow });
      expect(res.passed).toBe(true);
      expect(res.runtime).toBe('bigquery');
      expect(res.computationSource).toBe('inline');
      expect(res.computationCode).toBe(
        'SELECT SUM(amount) FROM finance.revenue'
      );
      expect(res.attesterResource).toBe(
        '/references/attesters/sql-equality.py'
      );
      expect(res.stale).toBe(false);
      expect(res.warnings).toBeUndefined();
    });

    it('passes with staleness warning for a stale file-based Attested Computation', () => {
      const concept: Concept = {
        id: 'computations/profit',
        filepath: 'computations/profit.md',
        frontmatter: {
          type: 'Attested Computation',
          runtime: 'dbt',
          computation: '/references/computations/profit.sql',
          attester: {
            resource: '/references/attesters/dbt-binding.py',
          },
          stale_after: '2026-06-15T00:00:00Z',
        },
        body: 'Gross profit computation.',
      };

      const res = evaluateAttestedComputation(concept, { now: fixedNow });
      expect(res.passed).toBe(true);
      expect(res.computationSource).toBe('file');
      expect(res.computationPath).toBe('/references/computations/profit.sql');
      expect(res.stale).toBe(true);
      expect(res.warnings?.length).toBe(1);
    });

    it('fails when runtime, attester.resource, or computation is missing', () => {
      const base: Concept = {
        id: 'computations/incomplete',
        filepath: 'computations/incomplete.md',
        frontmatter: {
          type: 'Attested Computation',
        },
        body: 'No computation.',
      };

      expect(evaluateAttestedComputation(base).passed).toBe(false);

      const withRuntime: Concept = {
        ...base,
        frontmatter: { ...base.frontmatter, runtime: 'bigquery' },
      };
      expect(evaluateAttestedComputation(withRuntime).passed).toBe(false);

      const withAttester: Concept = {
        ...withRuntime,
        frontmatter: {
          ...withRuntime.frontmatter,
          attester: { resource: '/references/attesters/check.py' },
        },
      };
      expect(evaluateAttestedComputation(withAttester).passed).toBe(false);
    });
  });
});
