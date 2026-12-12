# OKF v0.3 CLI Command Suite Reference

This reference provides a complete catalog of commands, options, configuration discovery, and exit codes for the `okf` CLI.

---

## Global Options

- `--config, -c <path>`: Explicit path to configuration file (`okf.config.{ts,js,mjs,json}`).
- `--help, -h`: Display top-level or command-specific help message.

---

## Commands

### `okf create` (alias: `okf new`)

Scaffolds a new OKF v0.3 concept document with validated frontmatter headers.

```bash
okf create <filepath> [options]
```

**Options:**

- `--title, -t <title>`: Concept title (**required**).
- `--type <type>`: Document classifier (default: `'concept'`).
- `--desc, -d <description>`: Summary description.
- `--tags <tag1,tag2>`: Comma-delimited list of tags.
- `--status <status>`: `draft` | `stable` | `deprecated` (default: `'stable'`).
- `--superseded-by <path>`: Replacement concept path (used with `--status deprecated`).
- `--stale-after <timestamp>`: Stale expiration instant (`YYYY-MM-DD` or RFC 3339 date-time).
- `--resource <uri>`: Canonical URI or in-bundle path (§6.2).
- `--body <body>`: Initial markdown body content.
- `--force, -f`: Overwrite existing target file.
- `--actor <id>`: Actor identifier for `log.md` (default: `human:$USER`).
- `--no-log`: Skip appending audit record to `log.md`.

---

### `okf validate`

Validates OKF v0.3 conformance across a single markdown file or entire directory tree (§11).

```bash
okf validate [path]
```

**Behavior:**

- Single file: Validates that frontmatter parses and satisfies OKF v0.3 schema constraints.
- Directory: Recursively discovers concept documents, warns (exit code 0) on non-concept `.md` files (`README.md`, `AGENTS.md`, §3.2), and validates reserved files (`index.md` bundle metadata, `log.md` no-frontmatter rule).
- Exit code `0` on success; `1` if any concept or reserved file violates conformance rules.

---

### `okf index`

Generates or updates directory `index.md` using OKF v0.3 §8 bullet-list sections.

```bash
okf index [dir]
```

**Behavior:**

- Inspects subdirectories and concept markdown files.
- Preserves any existing bundle-root `index.md` YAML frontmatter verbatim (§8.1).
- Writes `# Subdirectories` and `# Concepts` bullet lists (`* [Title](file.md) - description`).

---

### `okf attest`

Evaluates Attested Computation concepts (§10).

```bash
okf attest <filepath>
```

**Behavior:**

- Confirms `frontmatter.type === 'Attested Computation'`.
- Verifies `runtime`, `attester.resource`, and either an inline fenced code block under an ATX "Computation" heading or an existing file referenced by `computation`.
- Emits a staleness warning if `now >= stale_after`.

---

### `okf graph`

Renders the concept knowledge graph (`version: "0.3"`) from both Markdown links and frontmatter path fields (§6.4).

```bash
okf graph [dir] [--json]
```

**Options:**

- `--json`: Outputs machine-readable graph topology containing `version`, `nodes`, and `edges` (`kind: 'link' | 'path-field'`).

---

### `okf skill install` (aliases: `okf skill init`, `okf skill add`)

Installs the official OKF Agent Skill into the project or global user directory.

```bash
okf skill install [targetDir] [options]
```

**Options:**

- `--dest, -d <path>`: Custom destination path.
- `--agent <platform>`: Platform target preset (`antigravity`, `gemini`, `claude`, `generic`).
- `--force, -f`: Overwrite existing skill files.
- `--global, -g`: Install into user global skills directory.
- `--dry-run`: Preview destination path and files without writing.

---

## Exit Codes

- `0`: Success / clean execution (including non-fatal warnings).
- `1`: Conformance errors, missing required parameters, or execution failure.
