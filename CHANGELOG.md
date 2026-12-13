# Changelog

All notable changes to `n8n-nodes-job-boards` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.3] - 2026-12-13

### Changed
- **Bounded `Get Many` defaults (`Return All` + `Limit`):** Added top-level **Return All** (`returnAll`, default `false`) and promoted **Limit** (`limit`, default `50`) to top-level parameters on `Ashby Jobs` and `Greenhouse Jobs` (`Job → Get Many`), with backward-compatible runtime fallback to `filters.limit`, preventing unbounded board dumps in workflows and AI Agent tool calls.
- **Opt-in description keyword search (`Search Descriptions`):** Added **Search Descriptions** (`searchDescriptions`, default `false`) to `Filters` on both action and trigger nodes. `Keywords` now matches job title, department, and location only by default to avoid description boilerplate false positives, while `Exclude Keywords` continues matching descriptions.
- **AI Agent (`$fromAI`) & 404 UX improvements:** Updated parameter descriptions on `Get Many` to instruct LLMs to batch multiple companies into a single comma-separated call, keep limits small, and avoid clearing all filters. Improved single-board HTTP 404 error messages on both providers to advise agents not to retry the same slug/token and to try the other ATS instead.
- **Safe `limit` coercion:** Coerced `filters.limit` numerically in `filterJobs()` so stringified numbers from expressions or LLM tool calls are handled reliably.

## [0.2.2] - 2026-12-13

### Fixed
- Renamed the Greenhouse node parameter internal key from `boardToken` to `boardSlug` (with backward-compatible runtime fallback to `boardToken`) and removed inline ESLint disable comments so `@n8n/scan-community-package` passes the `n8n-nodes-base/node-param-type-options-password-missing` security check cleanly without masking public board slugs.
- Moved optional boolean parameters (`includeContent` on `Greenhouse Jobs` and `includeCompensation` on `Ashby Jobs` and `Ashby Jobs Trigger`) into an **Additional Options** (`options`) collection (with backward-compatible runtime fallbacks) to resolve `@n8n/community-nodes/non-required-fields-in-collection` UX lint warnings.

## [0.2.1] - 2026-12-12

### Security & CI
- Hardened GitHub Actions workflows (`ci.yml`, `publish.yml`) with immutable commit-SHA action pinning, deny-by-default `permissions: {}`, `persist-credentials: false`, and job timeouts.
- Added automated npm OIDC Trusted Publishing (`publish.yml` with `--provenance`, zero long-lived `NPM_TOKEN` secrets) and Dependabot monitoring for GitHub Actions and npm devDependencies.
- Updated `engines.node` requirement to `>=24.0.0`.

## [0.2.0] - 2026-12-12

### Added
- **Multi-board querying (backward-compatible):**
  - `Greenhouse Jobs` (`Job → Get Many`) and `Greenhouse Jobs Trigger` now accept a single board token or a comma-separated list (deduplicated case-insensitively).
  - `Ashby Jobs` (`Job → Get Many`) and `Ashby Jobs Trigger` now accept a single job board name or a comma-separated list (preserving exact casing for case-sensitive slugs like `DeepL`).
  - Merged results tag every item with its originating `board` and `source`, and apply `Limit` after combining and filtering all boards.
- **Multi-board error resilience (`ignoreBoardErrors`):**
  - New **Ignore Board Errors** filter option defaults to `true` when querying multiple boards (skipping failing/404 boards instead of aborting the batch) and `false` for single-board queries (preserving clear errors and `continueOnFail()` behavior).
- **No-code multi-term filtering (Greenhouse & Ashby action nodes + triggers):**
  - Comma-separated case-insensitive **OR** matching for **Keywords**, **Locations** (including Ashby `secondaryLocations` and Greenhouse office locations), and **Departments**.
  - New **Exclude Keywords** (`excludeKeywords`) comma-separated case-insensitive **NOT** filter on title and content/description.
  - Added **Remote Only** (`remoteOnly`) support to Greenhouse nodes alongside Ashby.
- **Multi-board trigger deduplication:**
  - `Greenhouse Jobs Trigger` and `Ashby Jobs Trigger` now key `seenIds` in workflow static data by composite `${board}:${jobId}` so identical numeric or string IDs across different boards never collide.

## [0.1.0] - 2026-12-12

### Added
- **Greenhouse Jobs** action node (`usableAsTool: true`, zero credentials):
  - `Job → Get Many` (`GET /v1/boards/{boardToken}/jobs`) with `includeContent`, `simplify`, and client-side `keyword`, `location`, `department`, and `limit` filters.
  - `Job → Get` (`GET /v1/boards/{boardToken}/jobs/{jobId}`).
  - `Board → Get Departments` and `Board → Get Offices`.
- **Greenhouse Jobs Trigger** polling node with `seenIds` deduplication in workflow static data and non-mutating manual test mode.
- **Ashby Jobs** action node (`usableAsTool: true`, zero credentials):
  - `Job → Get Many` (`GET /posting-api/job-board/{jobBoardName}`) with `includeCompensation`, `simplify`, and client-side `keyword`, `location`, `department`, `remoteOnly`, and `limit` filters.
  - `Job → Get` (matches a single job posting by ID).
- **Ashby Jobs Trigger** polling node with `seenIds` deduplication and non-mutating manual test mode.
- Shared `NormalizedJob` schema, filtering/deduplication utilities, custom SVG icons, n8n codex metadata (`*.node.json`), Vitest test suite, official `@n8n/node-cli` ESLint config, and GitHub Actions CI.
