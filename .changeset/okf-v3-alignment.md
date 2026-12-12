---
'@banksia/okf': major
---

Align `@banksia/okf` (Universal Core SDK, Node.js Adapter, CLI, JSON Schemas, and bundled Agent Skill) with the **Open Knowledge Format (OKF) v0.3 specification** (#42).

### Breaking Changes

- **Lifecycle `status` (§5.4)**: Standard vocabulary changed from `active | draft | deprecated | archived` (default `active`) to `draft | stable | deprecated` (default `stable`), with unknown values preserved and treated as non-`stable`.
- **Trust tiers (§5.3)**: `deriveTrustTier(verified, generated?)` now evaluates only **current** verification events (`verified.at >= generated.at`) and drops `Verified.tier`.
- **Freshness (`stale_after`, §5, §5.5)**: Date-only `YYYY-MM-DD` values represent start of day in UTC (`T00:00:00Z`), concepts are stale when `now >= stale_after`, and unparseable values are never treated as fresh.
- **Provenance `usage_window` (§5.1)**: Changed from `{ start?, end? }` (source-only) to `{ from?, to? }` top-level sibling of `sources` with optional per-source override.
- **Attested Computation (§10)**: Replaced legacy `executor: { type, run }`, top-level `receipt`, and `attester: { type, verify }` contracts with `runtime`, `parameters`, `computation`, `executor: { resource, receipt }`, and `attester: { resource }`. `evaluateAttestedComputation()` validates `runtime`, `attester.resource`, and either `computation` file or inline fenced code block under an ATX "Computation" heading.
- **Knowledge Graph (`version: '0.3'`, §6.2, §6.4)**: Path fields without a leading `/` resolve relative to their file (with §12.1 v0.2 fallback) and are included as graph edges alongside inline and reference-style Markdown links.
- **Index & Log formats (§8, §9)**: `generateIndexMarkdown()` now emits §8 bullet lists and `writeDirectoryIndex()` preserves bundle-root `index.md` frontmatter verbatim; `NodeFileAuditLogger` now emits §9 `## YYYY-MM-DD` newest-first prose bullet lists without frontmatter.

### Additions

- Added `superseded_by` lifecycle field (§5.4) and `--superseded-by` CLI option on `okf create`.
- Added `BundleMetadataSchema` and `dist/okf-bundle-metadata.schema.json` for bundle-root `index.md` metadata (§8.1).
- Enabled `.passthrough()` extension key preservation at all nested schema levels (§4.1) and OKF v0.3 §11.2 consumer leniency normalization.
- Updated `okf validate` to warn (exit 0) on non-concept `.md` files (`README.md`, `AGENTS.md`, §3.2) and validate reserved `index.md` / `log.md` files (§11.1).
