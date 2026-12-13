# @banksia/okf

## 1.1.0

### Minor Changes

- [#50](https://github.com/Banksia-Corp/okf/pull/50) [`b39bb31`](https://github.com/Banksia-Corp/okf/commit/b39bb312b1a7c744e5b230519351d7ce7d32a101) Thanks [@luismiddleton](https://github.com/luismiddleton)! - OKF v0.3 post-release cleanups and hardening ([#47](https://github.com/Banksia-Corp/okf/issues/47)):

  - **SRP Refactor**: Split timestamp parsing/freshness (`src/timestamp.ts`), trust-tier derivation (`src/trust.ts`), and Markdown sanitization/formatting (`src/markdown.ts`) out of `src/schema.ts` while preserving backwards-compatible re-exports.
  - **Extension Round-Trip Preservation (§4.1)**: Restrict §11.2 empty-value stripping in `src/parser.ts` to known OKF keys so empty `x-*` extension keys survive `parse()` → `stringify()`.
  - **Client & Repository Path Hardening (§3.1, §3.2)**: Export shared `hasHiddenSegment` and `isReservedFilename` helpers across `InMemoryRepository`, `FileSystemRepository`, and `Client`, and reject reserved filenames (`index.md`, `log.md`) and dot-prefixed paths in `Client.getConcept()`, `Client.createConcept()`, and `Client.saveConcept()`.
  - **Graph Guards (§5.4, §12.1)**: Extract `superseded_by` edges in `src/graph.ts` only when `status === 'deprecated'`, and parse `<major>.<minor>` versions in `allowV2Fallback`.
  - **Indexer Cleanup**: Deprecate unused `IndexEntry` interface (`@deprecated`) in `src/indexer.ts`.
  - **CLI, Index, Logger & Skill Polish**: Warn on `okf create` when `--superseded-by` is used without `--status deprecated`, match empty `---\n---` frontmatter blocks in `extractRawFrontmatter`, percent-encode spaces/parentheses in `log.md` target links and safely fence backticks in `actor`, update stale v0.2 phrasing in `tests/skill-eval-queries.json`, and move contributor-only Universal Core Decoupling guidance out of `skills/okf/SKILL.md` into `CONTRIBUTING.md`.

## 1.0.0

### Major Changes

- [#46](https://github.com/Banksia-Corp/okf/pull/46) [`1082240`](https://github.com/Banksia-Corp/okf/commit/1082240d9cd0369fd13d665fcb0aff6be9ed4f16) Thanks [@luismiddleton](https://github.com/luismiddleton)! - Align `@banksia/okf` (Universal Core SDK, Node.js Adapter, CLI, JSON Schemas, and bundled Agent Skill) with the **Open Knowledge Format (OKF) v0.3 specification** ([#42](https://github.com/Banksia-Corp/okf/issues/42)).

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

## 0.3.0

### Minor Changes

- [#40](https://github.com/Banksia-Corp/okf/pull/40) [`fba49de`](https://github.com/Banksia-Corp/okf/commit/fba49de09d039eeb587b03b983d2a7050ad39d04) Thanks [@luismiddleton](https://github.com/luismiddleton)! - Optimize SDK and CLI bundle size, migrate to Pure ESM, and upgrade frontmatter parser to `@11ty/gray-matter`:

  - Transition to Pure ESM by dropping CommonJS build outputs (`dist/index.cjs`, `dist/node/index.cjs`).
  - Upgrade frontmatter parser to `@11ty/gray-matter` (resolving CVE-2020-7788/`GHSA-hp3w-g68c-fv3c` in upstream transitive dependency and using `Uint8Array` for Universal Core decoupling).
  - Add `"sideEffects": false` in `package.json` for enhanced downstream bundler tree-shaking.
  - Lazy-load `jiti` on demand via dynamic `await import('jiti')` during TypeScript/JavaScript configuration loading.
  - Lazy-load CLI subcommands on demand in `citty` runner.

## 0.2.1

### Patch Changes

- [#37](https://github.com/Banksia-Corp/okf/pull/37) [`6a18d2c`](https://github.com/Banksia-Corp/okf/commit/6a18d2c521776f70664c1799da32df2fd4b2c25a) Thanks [@luismiddleton](https://github.com/luismiddleton)! - Resolve Antigravity CLI skill installation paths (`.agents/skills/okf` in workspace scope, `~/.gemini/config/skills/okf` in global scope) and expand `AgentPlatform` type with `antigravity`.

## 0.2.0

### Minor Changes

- [#34](https://github.com/Banksia-Corp/okf/pull/34) [`6955f61`](https://github.com/Banksia-Corp/okf/commit/6955f61d6f18d6c1eab67d33535e7afeb2ba4d1a) Thanks [@luismiddleton](https://github.com/luismiddleton)! - Add official Open Knowledge Format (OKF v0.2) agent skill and CLI installation subcommand (`okf skill install`).

## 0.1.0

### Minor Changes

- [#32](https://github.com/Banksia-Corp/okf/pull/32) [`8ddc9a2`](https://github.com/Banksia-Corp/okf/commit/8ddc9a2fbe90e8cd425d9919886c53c24d7584eb) Thanks [@luismiddleton](https://github.com/luismiddleton)! - refactor(cli): migrate CLI parser and subcommands to citty

  - Migrate from monolithic `node:util.parseArgs` implementation to declarative, lightweight `citty@0.2.2`.
  - Modularize subcommands into `src/node/commands/` (`create`, `validate`, `index`, `attest`, `graph`).
  - Add subcommand aliasing (`okf create` / `okf new`).
  - Preserve 100% backward compatibility for all existing commands, options, and public exports (`runCli`, `printHelp`).

## 0.0.2

### Patch Changes

- [#23](https://github.com/Banksia-Corp/okf/pull/23) [`89eb8de`](https://github.com/Banksia-Corp/okf/commit/89eb8decff6796d488380be27496651210184b7b) Thanks [@luismiddleton](https://github.com/luismiddleton)! - Resolve JSR slow types / missing explicit type annotations and add comprehensive TSDoc ([#22](https://github.com/Banksia-Corp/okf/issues/22))
