---
'@banksia/okf': minor
---

OKF v0.3 post-release cleanups and hardening ([#47](https://github.com/Banksia-Corp/okf/issues/47)):

- **SRP Refactor**: Split timestamp parsing/freshness (`src/timestamp.ts`), trust-tier derivation (`src/trust.ts`), and Markdown sanitization/formatting (`src/markdown.ts`) out of `src/schema.ts` while preserving backwards-compatible re-exports.
- **Extension Round-Trip Preservation (§4.1)**: Restrict §11.2 empty-value stripping in `src/parser.ts` to known OKF keys so empty `x-*` extension keys survive `parse()` → `stringify()`.
- **Client & Repository Path Hardening (§3.1, §3.2)**: Export shared `hasHiddenSegment` and `isReservedFilename` helpers across `InMemoryRepository`, `FileSystemRepository`, and `Client`, and reject reserved filenames (`index.md`, `log.md`) and dot-prefixed paths in `Client.getConcept()`, `Client.createConcept()`, and `Client.saveConcept()`.
- **Graph Guards (§5.4, §12.1)**: Extract `superseded_by` edges in `src/graph.ts` only when `status === 'deprecated'`, and parse `<major>.<minor>` versions in `allowV2Fallback`.
- **Indexer Cleanup**: Deprecate unused `IndexEntry` interface (`@deprecated`) in `src/indexer.ts`.
- **CLI, Index, Logger & Skill Polish**: Warn on `okf create` when `--superseded-by` is used without `--status deprecated`, match empty `---\n---` frontmatter blocks in `extractRawFrontmatter`, percent-encode spaces/parentheses in `log.md` target links and safely fence backticks in `actor`, update stale v0.2 phrasing in `tests/skill-eval-queries.json`, and move contributor-only Universal Core Decoupling guidance out of `skills/okf/SKILL.md` into `CONTRIBUTING.md`.
