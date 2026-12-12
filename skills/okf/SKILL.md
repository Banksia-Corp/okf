---
name: okf
description: >
  Use this skill when creating, editing, validating, indexing, or managing
  knowledge base documentation and concept graphs using the Open Knowledge
  Format (OKF v0.3) and the OKF CLI (`okf`). This includes scaffolding new
  concept documents (`okf create`), checking frontmatter metadata schema
  compliance (`okf validate`), generating or updating directory navigation
  indexes (`okf index`), verifying computational attestations (`okf attest`),
  and analyzing knowledge graph links and dependencies (`okf graph`). Also use
  when the user asks to structure project documentation with typed frontmatter,
  status lifecycles, and directed graph links, even if they do not
  explicitly mention "OKF" by name.
---

# Open Knowledge Format (OKF v0.3) Skill

The Open Knowledge Format (OKF v0.3) standardizes structured markdown documentation, typed frontmatter metadata, verification trust tiers, freshness, lifecycle, attestation, and graph relationships across human and AI-authored knowledge bases.

This skill equips agents with precise workflows, commands, gotchas, and verification loops when creating, validating, and maintaining OKF concepts.

---

## Quick Reference & Defaults

- **Default concept directory**: `docs/concepts/` (or project-configured root)
- **Default concept type**: `concept`
- **Default status**: `stable` (`draft | stable | deprecated`)
- **Default actor**: `human:$USER`, `<producer>/<version>` (e.g., `reference_agent/gemini-2.5-pro`), or `<scheme>:<id>` (`human:`, `team:`, `process:`)
- **CLI binary**: `okf` (aliases: `okf create` / `okf new`)

---

## When to Consult Reference Documentation

To conserve context, read reference documents only when deeper specification is needed:

- **Metadata Schema & Types**: Read [references/schema-spec.md](./references/schema-spec.md) for full frontmatter fields (`sources`, `usage_window`, `generated`, `verified`, `status`, `superseded_by`, `stale_after`, `x-*` extensions, and bundle-root `index.md` metadata).
- **Complete CLI Reference**: Read [references/cli-reference.md](./references/cli-reference.md) for advanced CLI flags, configuration discovery (`okf.config.{ts,js,mjs,json}`), and JSON outputs.
- **Computational Attestation**: Read [references/attestation.md](./references/attestation.md) when evaluating Attested Computation contracts (`runtime`, `parameters`, `computation`, `executor`, `attester`).

---

## Core Procedures & Checklists

### 1. Scaffolding a New Concept

Always use `okf create` (or template assets in `assets/templates/`) rather than writing raw frontmatter from scratch:

```bash
okf create docs/concepts/my-concept.md \
  --title "My Concept Title" \
  --type "concept" \
  --desc "Short summary of the concept" \
  --tags "architecture,core" \
  --status "stable"
```

**Checklist:**

1. Choose an appropriate kebab-case filename (e.g. `storage-engine.md`).
2. Provide a descriptive `--title`.
3. Set `--tags` for discoverability.
4. If the concept has a known review instant, specify `--stale-after` (`YYYY-MM-DD` or RFC 3339 date-time with offset).
5. Populate the markdown body with structured explanations, code snippets, or diagrams.

### 2. Mandatory Validation Loop

> [!IMPORTANT]
> **Mandatory Rule**: Whenever you create or modify a concept file, you MUST immediately validate it using `okf validate`.

```bash
okf validate docs/concepts/my-concept.md
```

If validation fails:

1. Examine the CLI diagnostic message (field path and expected format).
2. Fix the frontmatter or body issue.
3. Re-run `okf validate <path>` until it passes with exit code 0.

### 3. Maintaining Directory Navigation (`index.md`)

When adding, moving, or renaming concept files within a directory:

```bash
okf index docs/concepts
```

This updates or generates `docs/concepts/index.md` using OKF v0.3 §8 bullet lists while preserving any existing bundle-root frontmatter (`okf_version`, `title`, `description`, `license`).

### 4. Knowledge Graph Inspection & Link Auditing

To verify graph linkages (both Markdown links and frontmatter path fields) and uncover orphaned concepts:

```bash
# Text summary of node count and edges
okf graph docs/concepts

# JSON format for agent programmatic analysis
okf graph docs/concepts --json
```

---

## Gotchas & Failure Modes

1. **`status` Lifecycle Values (§5.4)**:
   - Standard values are `draft`, `stable` (default), and `deprecated` (with optional `superseded_by` path).
   - Unknown status values are kept by consumers but treated as non-`stable`.

2. **Actor Format Conventions (§7)**:
   - Actor IDs follow `<producer>/<version>` (e.g., `reference_agent/gemini-2.5-pro`, `agent/v1.0.0`) or `<scheme>:<id>` (`human:<id>`, `team:<id>`, `process:<id>`).
   - Only `human:` yields the `human-reviewed` trust tier (`team:` yields `machine-confirmed`).

3. **Current-Only Verification (§5.3)**:
   - A `verified` event only counts toward the trust tier if `verified[].at >= generated.at` (or `generated.at` is absent). Rewriting a concept without re-verifying drops it back to `unverified`.

4. **`stale_after` Format & Semantics (§5, §5.5)**:
   - Accepts RFC 3339 `date-time` with offset (e.g. `"2026-12-31T00:00:00Z"`) or `YYYY-MM-DD` (start of that day in UTC).
   - A concept is stale when `now >= stale_after`; unparseable values are never treated as fresh.

5. **Non-Concept `.md` Files (§3.2)**:
   - `.md` files without frontmatter or without `type` (such as `README.md`, `AGENTS.md`, `SKILL.md`) are not concepts. Consumers skip them and `okf validate` warns without failing bundle conformance.

6. **Universal Core Decoupling**:
   - Universal OKF core (`src/`) has zero Node.js dependencies (`node:fs`, `node:path`). All file I/O operations must use the repository abstraction or Node adapter (`@banksia/okf/node`).

---

## Step-by-Step Execution Checklist for Agents

- [ ] Determine concept target path (default `docs/concepts/<slug>.md`).
- [ ] Run `okf create <path> --title "<Title>" ...` or instantiate from `assets/templates/`.
- [ ] Fill in comprehensive markdown content.
- [ ] Run `okf validate <path>` to verify frontmatter conformance.
- [ ] Run `okf index <dir>` to register new file in `index.md` (preserving root metadata).
- [ ] Run `okf graph <dir>` to verify graph connectivity.
