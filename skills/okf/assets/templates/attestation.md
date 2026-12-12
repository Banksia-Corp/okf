---
type: Attested Computation
title: Attested Computation Title
description: Sanctioned computation and deterministic attestation contract.
tags:
  - attestation
  - verification
status: stable
runtime: bigquery
parameters:
  - { name: year, type: integer, required: true }
executor:
  resource: /references/skills/run-computation.md
  receipt: [job_id, executed_sql, result]
attester:
  resource: /references/attesters/verify-computation.py
---

# Computation

```sql
SELECT 1 AS result
```

Describe the computational claim or invariant attested by this document.
