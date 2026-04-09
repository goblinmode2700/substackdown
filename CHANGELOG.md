# Changelog

## 1.0.0 (2026-04-09)

Initial public release.

### Core Pipeline

- Hand-rolled parser for the `.sub` DSL (Markdown superset with `@-block` extensions)
- ProseMirror JSON emitter matching Substack's `draft_body` format
- Decompiler for converting ProseMirror JSON back to `.sub` source
- Idempotent round-trip: `parse -> emit -> decompile -> render` reproduces the original source
- HTML emitter with Substack-styled preview output

### .sub Format

- Full Markdown support: headings, bold, italic, code, strikethrough, links, blockquotes, lists, code blocks, horizontal rules
- Subscript (`~text~`), superscript (`^text^`), inline LaTeX (`@latex(...)`)
- Frontmatter with title, subtitle, audience, section, schedule, and post_id
- @-blocks: paywall, button, share, youtube, tweet, bluesky, spotify, vimeo, embed-post, embed-pub
- Content @-blocks: pullquote, callout, subscribe, image, gallery, footnote, latex
- Escape characters for special syntax

### CLI

- `compile`, `decompile`, `roundtrip`, `preview` — local file operations
- `auth add/list/use` — multi-publication auth management with auto-migration from legacy format
- `pull`, `push`, `list`, `publish`, `schedule`, `unschedule` — full cloud sync workflow
- `batch push`, `batch publish` — operate on multiple files with glob patterns
- `init`, `status`, `diff`, `logs` — project-level deployment tracking with manifest
- `doctor` — diagnostic command checking auth, connectivity, and config
- `export` — convert Substack posts to standard Markdown
- `--verbose` flag for HTTP request/response logging
- `--json` flag for machine-readable output on `list` and `status`
- Frontmatter validation (audience values, missing title, schedule dates)
- Exponential backoff retry (1s/2s/4s) for 429 and 5xx responses
- Offline detection with clear error messages
- Structured error messages with status, method, endpoint, and response body

### VS Code Extension

- Syntax highlighting via TextMate grammar
- Bidirectional WYSIWYG preview powered by TipTap/ProseMirror
- Live sync between source editor and preview
- Scroll sync between panels

### Project Infrastructure

- `.substackdown/manifest.json` tracks article lifecycle: new -> draft -> scheduled -> published -> changed
- Operation log for audit trail
- Auto-generated `.gitignore` during `init` (excludes auth config)
- 267 tests covering parser, emitter, decompiler, CLI, sync, manifest, validation, and export
