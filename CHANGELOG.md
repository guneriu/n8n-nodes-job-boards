# Changelog

All notable changes to `n8n-nodes-job-boards` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
