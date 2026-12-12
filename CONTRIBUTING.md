# Contributing to `n8n-nodes-job-boards`

Contributions are welcome — especially bug fixes, improved provider normalization, and new public (unauthenticated) job board providers.

## Prerequisites

- Node.js 20 or 22
- npm 10+

## Development Setup

```bash
git clone https://github.com/guneriu/n8n-nodes-job-boards.git
cd n8n-nodes-job-boards
npm install
```

## Quality Checks

Before opening a pull request, ensure all checks pass with zero errors:

```bash
npm run lint
npm run typecheck
npm run test
npm run build
```

## Guidelines

- **Zero runtime dependencies:** Use `this.helpers.httpRequest` for all HTTP requests. Do not add packages to `dependencies` in `package.json`.
- **Consistent schema:** Normalized output (`simplify: true`) must conform to `NormalizedJob` in `nodes/shared/types.ts`.
- **Tests required:** Include Vitest unit tests covering normalization, raw mode, client-side filters, `404` / `continueOnFail()` handling, and polling trigger deduplication.
- **n8n metadata:** Every node must include a matching `*.node.json` codex file, SVG icon, and `package.json` `n8n.nodes` entry.

See [AGENTS.md](AGENTS.md) for detailed architecture notes and local Docker testing commands.
