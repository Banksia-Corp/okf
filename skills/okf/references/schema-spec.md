# OKF v0.3 Frontmatter Metadata Specification

This reference document defines the schema specification for Open Knowledge Format (OKF v0.3) concept frontmatter and bundle-root metadata.

---

## Frontmatter Schema Overview

OKF concepts embed YAML 1.2 frontmatter delimited by `---` at the beginning of UTF-8 Markdown files.

```yaml
---
type: Metric
title: Revenue
description: Recognized revenue for a fiscal year.
resource: https://console.cloud.google.com/bigquery?p=acme&d=sales&t=orders
tags: [finance, revenue]
status: stable
stale_after: '2026-12-31T00:00:00Z'
sources:
  - id: rev-policy
    resource: https://wiki.acme/finance/revenue-recognition
    title: Revenue recognition policy
    author: 'team:finance-fpa'
    usage_count: 5000
    last_modified: '2026-06-18T00:00:00Z'
usage_window: { from: '2026-06-01T00:00:00Z', to: '2026-06-30T00:00:00Z' }
generated: { by: reference_agent/gemini-2.5-pro, at: '2026-06-20T14:00:00Z' }
verified:
  - { by: 'human:ahormati', at: '2026-06-25T09:00:00Z' }
x-acme-owner: finance
---
```

---

## Field Specifications

### 1. `type` (string, required)

The only key that is always required. Identifies the kind of concept (e.g. `BigQuery Table`, `Metric`, `Playbook`, `Attested Computation`). Consumers MUST accept unknown types.

### 2. `title`, `description`, `resource`, `tags` (optional)

- `title` (string): Human-readable display name.
- `description` (string): One-sentence summary used by `index.md` generators and previews.
- `resource` (string): Canonical URI or in-bundle path (§6.2) of the underlying asset.
- `tags` (string[]): Cross-cutting keywords. Consumers accept a scalar string as a 1-item list without splitting on commas.

### 3. `status` & `superseded_by` (§5.4)

- `status` (string, default `'stable'`): `draft | stable | deprecated`. Unknown values are preserved and treated as non-`stable`.
- `superseded_by` (string, optional): In-bundle path (§6.2) to the replacement concept when `status: deprecated`.

### 4. `stale_after` (§5.5)

RFC 3339 `date-time` with offset (e.g. `"2026-12-31T00:00:00Z"`) or `YYYY-MM-DD` (interpreted as start of that day in UTC, `T00:00:00Z`). A concept is stale when `now >= stale_after`.

### 5. `sources` & `usage_window` (§5.1)

- `sources`: List of `{ resource (required), id?, title?, author?: Actor, usage_count?: integer >= 0, last_modified?: Timestamp, usage_window? }`.
- `usage_window`: Sibling of `sources` with `{ from?, to? }` (RFC 3339 timestamps). Individual source entries may override it.
- Per-claim attribution in body uses Markdown footnotes matching `sources[].id` (`[^rev-policy]`).

### 6. `generated` & `verified` (§5.2, §5.3)

- `generated`: `{ by: Actor, at?: Timestamp }` — records the actor and instant of the last meaningful content change.
- `verified`: Single `{ by: Actor, at: Timestamp }` or array of entries.
- **Trust tiers (§5.3)**: Computed strictly from **current** events (`verified[].at >= generated.at` or `generated.at` absent):
  - No current events → `unverified`
  - Current non-`human:` events only (including `team:` and `process:`) → `machine-confirmed`
  - At least one current `human:<id>` event → `human-reviewed`

### 7. Actor Convention (§7)

Identity fields (`generated.by`, `verified[].by`, `sources[].author`) follow one of two forms:

- `<producer>/<version>` for agents and tools (e.g. `reference_agent/gemini-2.5-pro`, `agent/v1.0.0`).
- `<scheme>:<id>` for other actors: `human:<id>` (person), `team:<id>` (group), `process:<id>` (automated process), or custom producer schemes (accepted as non-human).

Only `human:` grants the `human-reviewed` trust tier (`team:` yields `machine-confirmed`).

### 8. Extension Keys (§4.1)

Extension keys are permitted at **all levels** (top-level and inside nested mappings). Producers SHOULD prefix custom keys with `x-<producer>-<name>`.

### 9. Bundle-Root `index.md` Metadata (§8.1)

A bundle-root `index.md` MAY include optional YAML frontmatter:

```yaml
---
okf_version: '0.3'
title: Acme finance
description: Income-statement metrics and sanctioned computations.
license: CC-BY-4.0
---
```
