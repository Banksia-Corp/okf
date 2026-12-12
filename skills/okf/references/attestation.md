# OKF v0.3 Computational Attestation Specification (§10)

This reference describes the Attested Computation contract supported by OKF v0.3.

---

## Overview

An **Attested Computation** is a standalone concept (`type: Attested Computation`) that defines both what a value means and a sanctioned, deterministic way to compute and verify it. Other concepts (e.g., `Metric`, `BigQuery Table`) link to it with standard Markdown links.

---

## Frontmatter Contract (§10.2)

To qualify as attestable, an `Attested Computation` concept MUST provide:

1. `type: Attested Computation`
2. `runtime` (string, **required**): Execution runtime (e.g., `bigquery`, `postgres`, `dbt`, `python`, `Looker`).
3. `attester` (**required** for attestation): `{ resource: <path-or-uri> }` pointing to deterministic verification code (no LLM).
4. **Computation (§10.3)** via one of two mechanisms:
   - **Inline**: First fenced code block inside an ATX `Computation` heading section (e.g. `# Computation` or `## Computation`).
   - **File**: `computation: <path>` frontmatter path field (§6.2) pointing to an existing file within the bundle root.
5. Optional contract fields:
   - `parameters`: List of `{ name: string, type: string, required?: boolean }` (`required` defaults to `false`).
   - `executor`: `{ resource?: <path-or-uri>, receipt?: string[] }` declaring run instructions and expected receipt fields.

---

## Example Concept Document

````markdown
---
type: Attested Computation
title: Revenue for fiscal year
description: Recognized revenue for a fiscal year, per Finance's definition.
tags: [finance, revenue]
status: stable
runtime: bigquery
parameters:
  - { name: year, type: integer, required: true }
executor:
  resource: /references/skills/run-on-bq.md
  receipt: [job_id, executed_sql, result]
attester:
  resource: /references/attesters/sql-equality.py
generated: { by: reference_agent/gemini-2.5-pro, at: '2026-06-20T14:00:00Z' }
verified: { by: 'human:ahormati', at: '2026-06-25T09:00:00Z' }
stale_after: '2026-12-31T00:00:00Z'
---

# Computation

```sql
SELECT SUM(amount) AS revenue
FROM finance.recognized_revenue
WHERE fiscal_year = @year
```
````

---

## Verifying Attestation

Execute `okf attest`:

```bash
okf attest computations/revenue.md
```

The CLI verifies `runtime`, `attester.resource`, and the inline or file-backed computation, and surfaces a staleness warning if `now >= stale_after`.
