import { describe, it, expect } from 'vitest';
import {
  ActorSchema,
  DateOnlySchema,
  IsoDateTimeSchema,
  OkfTimestampSchema,
  FrontmatterSchema,
  BundleMetadataSchema,
  ParameterSchema,
  normalizeVerified,
  deriveTrustTier,
  isFresh,
  parseOkfTimestampMs,
} from '../src/schema.js';
import {
  isFresh as isFreshDirect,
  parseOkfTimestampMs as parseOkfTimestampMsDirect,
} from '../src/timestamp.js';
import { deriveTrustTier as deriveTrustTierDirect } from '../src/trust.js';
import {
  formatMarkdownCodeSpan,
  sanitizeMarkdownCell,
} from '../src/markdown.js';

describe('OKF v0.3 Schema Rules', () => {
  describe('ActorSchema', () => {
    it('accepts valid <producer>/<version> actors (§7)', () => {
      expect(ActorSchema.safeParse('agent/v1.0.0').success).toBe(true);
      expect(ActorSchema.safeParse('reviewer/v2').success).toBe(true);
      expect(ActorSchema.safeParse('compiler-bot/v0.1').success).toBe(true);
      expect(
        ActorSchema.safeParse('reference_agent/gemini-2.5-pro').success
      ).toBe(true);
      expect(ActorSchema.safeParse('agent/1.0').success).toBe(true);
    });

    it('accepts valid <scheme>:<id> actors including human, team, process, and custom schemes (§7)', () => {
      expect(ActorSchema.safeParse('human:luis').success).toBe(true);
      expect(ActorSchema.safeParse('human:alice_smith').success).toBe(true);
      expect(ActorSchema.safeParse('team:finance-fpa').success).toBe(true);
      expect(ActorSchema.safeParse('process:ci-build').success).toBe(true);
      expect(ActorSchema.safeParse('service:dataplex-prod').success).toBe(true);
    });

    it('rejects invalid actor strings', () => {
      expect(ActorSchema.safeParse('invalid_actor').success).toBe(false);
      expect(ActorSchema.safeParse('human:').success).toBe(false);
      expect(ActorSchema.safeParse('agent/').success).toBe(false);
      expect(ActorSchema.safeParse('human:user name').success).toBe(false);
      expect(ActorSchema.safeParse('malicious|actor').success).toBe(false);
      expect(ActorSchema.safeParse('').success).toBe(false);
    });
  });

  describe('DateOnlySchema & IsoDateTimeSchema & OkfTimestampSchema', () => {
    it('accepts YYYY-MM-DD formatted calendar dates', () => {
      expect(DateOnlySchema.safeParse('2026-09-26').success).toBe(true);
      expect(DateOnlySchema.safeParse('2024-02-29').success).toBe(true);
      expect(DateOnlySchema.safeParse('2030-12-31').success).toBe(true);
    });

    it('rejects non-date or malformed date strings', () => {
      expect(DateOnlySchema.safeParse('2026/09/26').success).toBe(false);
      expect(DateOnlySchema.safeParse('26-09-2026').success).toBe(false);
      expect(DateOnlySchema.safeParse('2026-9-26').success).toBe(false);
      expect(DateOnlySchema.safeParse('invalid-date').success).toBe(false);
      expect(DateOnlySchema.safeParse('').success).toBe(false);
    });

    it('accepts standard RFC 3339 UTC and offset timestamps and Date objects', () => {
      expect(IsoDateTimeSchema.safeParse('2026-09-26T07:00:00Z').success).toBe(
        true
      );
      expect(
        IsoDateTimeSchema.safeParse('2026-09-26T17:00:00+10:00').success
      ).toBe(true);
      expect(
        IsoDateTimeSchema.safeParse('2026-09-26T00:00:00.123Z').success
      ).toBe(true);
      expect(IsoDateTimeSchema.safeParse(new Date()).success).toBe(true);
    });

    it('rejects date-time without offset in IsoDateTimeSchema and OkfTimestampSchema', () => {
      expect(IsoDateTimeSchema.safeParse('2026-09-26').success).toBe(false);
      expect(IsoDateTimeSchema.safeParse('2026-09-26T12:00:00').success).toBe(
        false
      );
      expect(OkfTimestampSchema.safeParse('2026-09-26T12:00:00').success).toBe(
        false
      );
      expect(OkfTimestampSchema.safeParse('2026-09-26').success).toBe(true);
      expect(OkfTimestampSchema.safeParse('2026-09-26T12:00:00Z').success).toBe(
        true
      );
      // Rejects impossible calendar dates, clock bounds, and invalid offsets (no JS rollover)
      expect(IsoDateTimeSchema.safeParse('2026-02-31T00:00:00Z').success).toBe(
        false
      );
      expect(IsoDateTimeSchema.safeParse('2026-99-99T99:99:99Z').success).toBe(
        false
      );
      expect(
        IsoDateTimeSchema.safeParse('2026-06-30T14:00:00+99:99').success
      ).toBe(false);
      expect(Number.isNaN(parseOkfTimestampMs('2026-02-31T00:00:00Z'))).toBe(
        true
      );
    });
  });

  describe('ParameterSchema (§10.2)', () => {
    it('defaults required to false when omitted', () => {
      const parsed = ParameterSchema.parse({ name: 'year', type: 'integer' });
      expect(parsed.required).toBe(false);
    });
  });

  describe('FrontmatterSchema', () => {
    it('validates minimal valid frontmatter and defaults status to stable (§5.4)', () => {
      const result = FrontmatterSchema.safeParse({
        type: 'concept',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.status).toBe('stable');
      }
    });

    it('validates comprehensive OKF v0.3 frontmatter including Attested Computation contract', () => {
      const result = FrontmatterSchema.safeParse({
        type: 'Attested Computation',
        title: 'Revenue for fiscal year',
        description: 'Recognized revenue for a fiscal year.',
        resource: 'https://console.cloud.google.com/bigquery?p=acme',
        tags: ['finance', 'revenue'],
        status: 'stable',
        runtime: 'bigquery',
        parameters: [{ name: 'year', type: 'integer', required: true }],
        computation: '/references/computations/revenue.sql',
        executor: {
          resource: '/references/skills/run-on-bq.md',
          receipt: ['job_id', 'executed_sql', 'result'],
          'x-acme-timeout': 30,
        },
        attester: {
          resource: '/references/attesters/sql-equality.py',
          'x-acme-strict': true,
        },
        sources: [
          {
            id: 'exec-rev-dash',
            resource: 'https://bi.acme.example/dashboards/exec-revenue',
            title: 'Executive revenue dashboard',
            author: 'team:finance-fpa',
            usage_count: 5000,
            last_modified: '2026-06-18T00:00:00Z',
            'x-acme-source-tier': 1,
          },
        ],
        usage_window: {
          from: '2026-06-01T00:00:00Z',
          to: '2026-06-30T00:00:00Z',
        },
        generated: {
          by: 'reference_agent/gemini-2.5-pro',
          at: '2026-06-20T14:00:00Z',
        },
        verified: [
          {
            by: 'human:ahormati',
            at: '2026-06-25T09:00:00Z',
          },
        ],
        stale_after: '2026-12-31T00:00:00Z',
        'x-acme-owner': 'finance',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.executor?.['x-acme-timeout']).toBe(30);
        expect(result.data.attester?.['x-acme-strict']).toBe(true);
        expect(result.data.sources?.[0]['x-acme-source-tier']).toBe(1);
        expect(result.data['x-acme-owner']).toBe('finance');
      }
    });

    it('supports deprecated status with superseded_by (§5.4)', () => {
      const result = FrontmatterSchema.safeParse({
        type: 'Metric',
        status: 'deprecated',
        superseded_by: '/metrics/gross-margin.md',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.superseded_by).toBe('/metrics/gross-margin.md');
      }
    });

    it('preserves unknown status values per §5.4 and §11.2', () => {
      const result = FrontmatterSchema.safeParse({
        type: 'concept',
        status: 'experimental',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.status).toBe('experimental');
      }
    });

    it('rejects invalid stale_after formats', () => {
      const result = FrontmatterSchema.safeParse({
        type: 'concept',
        stale_after: '31-12-2026',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('BundleMetadataSchema (§8.1)', () => {
    it('validates bundle-root index.md frontmatter and preserves extension keys', () => {
      const result = BundleMetadataSchema.safeParse({
        okf_version: '0.3',
        title: 'Acme finance',
        description: 'Income-statement metrics and sanctioned computations.',
        license: 'CC-BY-4.0',
        'x-acme-domain': 'finance',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.okf_version).toBe('0.3');
        expect(result.data['x-acme-domain']).toBe('finance');
      }
    });
  });

  describe('normalizeVerified', () => {
    it('returns empty array when undefined', () => {
      expect(normalizeVerified(undefined)).toEqual([]);
    });

    it('wraps a single verified object in an array', () => {
      const entry = {
        by: 'process:ci',
        at: '2026-09-26T00:00:00Z',
      };
      expect(normalizeVerified(entry)).toEqual([entry]);
    });
  });

  describe('deriveTrustTier (§5.3)', () => {
    it('returns unverified when verified is missing or empty', () => {
      expect(deriveTrustTier(undefined)).toBe('unverified');
      expect(deriveTrustTier([])).toBe('unverified');
    });

    it('derives human-reviewed only for current human: events', () => {
      expect(
        deriveTrustTier(
          { by: 'human:luis', at: '2026-06-25T09:00:00Z' },
          { by: 'reference_agent/gemini-2.5-pro', at: '2026-06-20T14:00:00Z' }
        )
      ).toBe('human-reviewed');
    });

    it('ignores verification events older than generated.at (§5.3 breaking change)', () => {
      expect(
        deriveTrustTier(
          { by: 'human:luis', at: '2026-06-19T09:00:00Z' },
          { by: 'reference_agent/gemini-2.5-pro', at: '2026-06-20T14:00:00Z' }
        )
      ).toBe('unverified');

      // Outdated human review + current process check => machine-confirmed
      expect(
        deriveTrustTier(
          [
            { by: 'human:luis', at: '2026-06-19T09:00:00Z' },
            { by: 'process:nightly', at: '2026-06-21T00:00:00Z' },
          ],
          { by: 'reference_agent/gemini-2.5-pro', at: '2026-06-20T14:00:00Z' }
        )
      ).toBe('machine-confirmed');
    });

    it('treats team: and process: actors as machine-confirmed, never human-reviewed (§7)', () => {
      expect(
        deriveTrustTier({ by: 'team:finance-fpa', at: '2026-06-25T09:00:00Z' })
      ).toBe('machine-confirmed');
      expect(
        deriveTrustTier({ by: 'process:ci-build', at: '2026-06-25T09:00:00Z' })
      ).toBe('machine-confirmed');
      expect(
        deriveTrustTier({ by: 'agent/v1.0.0', at: '2026-06-25T09:00:00Z' })
      ).toBe('machine-confirmed');
    });
  });

  describe('isFresh (§5, §5.5)', () => {
    const fixedNow = new Date('2026-09-26T12:00:00.000Z');

    it('returns true when stale_after is undefined, null, or empty', () => {
      expect(isFresh(undefined, fixedNow)).toBe(true);
      expect(isFresh(null, fixedNow)).toBe(true);
      expect(isFresh('', fixedNow)).toBe(true);
    });

    it('treats date-only stale_after as start of day in UTC (T00:00:00Z) and stale when now >= stale_after', () => {
      expect(isFresh('2026-09-26', fixedNow)).toBe(false);
      expect(isFresh('2026-09-27', fixedNow)).toBe(true);
      expect(isFresh('2026-09-26', new Date('2026-09-26T00:00:00.000Z'))).toBe(
        false
      );
      expect(isFresh('2026-09-26', new Date('2026-09-25T23:59:59.999Z'))).toBe(
        true
      );
    });

    it('handles RFC 3339 date-time timestamps correctly', () => {
      expect(isFresh('2026-09-26T15:00:00.000Z', fixedNow)).toBe(true);
      expect(isFresh('2026-09-26T12:00:00.000Z', fixedNow)).toBe(false);
      expect(isFresh('2026-09-26T10:00:00.000Z', fixedNow)).toBe(false);
    });

    it('never treats malformed stale_after values as fresh (§5.5)', () => {
      expect(isFresh('invalid-date', fixedNow)).toBe(false);
      expect(isFresh('2026-02-31', fixedNow)).toBe(false);
    });
  });

  describe('SRP module re-exports & Markdown helpers', () => {
    it('exports timestamp and trust helpers directly and via schema.ts', () => {
      expect(parseOkfTimestampMsDirect).toBe(parseOkfTimestampMs);
      expect(isFreshDirect).toBe(isFresh);
      expect(deriveTrustTierDirect).toBe(deriveTrustTier);
    });

    it('formats inline code spans safely when backticks are present', () => {
      expect(formatMarkdownCodeSpan('human:luis')).toBe('`human:luis`');
      expect(formatMarkdownCodeSpan('human:a`b')).toBe('``human:a`b``');
      expect(formatMarkdownCodeSpan('`edge`')).toBe('`` `edge` ``');
      expect(sanitizeMarkdownCell('a|b')).toBe('a\\|b');
    });
  });
});
