# AGENTS.md

Guidance for AI coding agents and contributors working on `n8n-nodes-job-boards`.

## Project Overview

`n8n-nodes-job-boards` is a zero-credential, zero-runtime-dependency TypeScript **n8n Community Node** package for querying and monitoring public ATS job boards (**Greenhouse** and **Ashby**).

### Repository Layout

```text
nodes/
├── shared/
│   ├── types.ts                        # Shared NormalizedJob, JobFilterOptions, DiffNewJobsResult
│   └── filters.ts                      # parseBoardList(), parseCsvTerms(), filterJobs(), diffNewJobs()
├── GreenhouseJobs/
│   ├── GreenhouseJobs.node.ts          # Action node (usableAsTool: true)
│   ├── GreenhouseJobs.node.json        # n8n codex metadata (categories, search aliases, docs)
│   ├── GreenhouseJobsTrigger.node.ts   # Polling trigger (IPollFunctions + static data dedup)
│   ├── GreenhouseJobsTrigger.node.json # n8n codex metadata
│   ├── helpers.ts                      # Greenhouse API types, URL builder, normalizer, 404 helper
│   └── greenhouse.svg                  # Node icon
└── AshbyJobs/
    ├── AshbyJobs.node.ts               # Action node (usableAsTool: true)
    ├── AshbyJobs.node.json             # n8n codex metadata
    ├── AshbyJobsTrigger.node.ts        # Polling trigger (IPollFunctions + static data dedup)
    ├── AshbyJobsTrigger.node.json      # n8n codex metadata
    ├── helpers.ts                      # Ashby API types, URL builder, normalizer, 404 helper
    └── ashby.svg                       # Node icon
scripts/
└── copy-icons.mjs                      # Copies *.svg and *.node.json from nodes/ to dist/nodes/
test/
├── filters.test.ts                     # Unit tests for shared filtering & deduplication
├── greenhouse.test.ts                  # Unit tests for Greenhouse action + trigger nodes
└── ashby.test.ts                       # Unit tests for Ashby action + trigger nodes
```

## Non-Negotiable Engineering Rules (n8n Community Node Guidelines)

1. **Zero runtime dependencies:** Do **not** add packages to `dependencies` in `package.json`. Always use `this.helpers.httpRequest(...)` for HTTP calls and built-in Node/JS APIs for everything else.
2. **Zero credentials:** All endpoints are public, unauthenticated read-only job board APIs. Keep `credentials: []`.
3. **AI Agent Tool support:** Keep `usableAsTool: true` on all action nodes (`GreenhouseJobs`, `AshbyJobs`).
4. **Consistent normalized schema (`simplify: true`):** Every provider's normalizer must return the exact `NormalizedJob` shape defined in `nodes/shared/types.ts`:
   `source`, `board`, `id`, `title`, `location`, `isRemote`, `department`, `compensation`, `url`, `publishedAt`.
   When `simplify: false`, return the raw upstream JSON object untouched.
5. **Multi-board parsing, filtering & error handling:**
   - Parse board lists via `parseBoardList()` from `nodes/shared/filters.ts`: use `{ caseSensitive: true }` for Ashby (slugs like `DeepL` can be case-sensitive) and `{ caseSensitive: false }` for Greenhouse.
   - Support comma-separated multi-term filtering via `filterJobs()`: OR matching for `keyword`, `location` (passing secondary/office locations via `getExtraLocations`), and `department`; NOT matching for `excludeKeywords`; `remoteOnly`; and post-merge `limit`.
   - URL-encode user-supplied path segments (`boardToken`, `jobBoardName`, `jobId`).
   - Support `ignoreBoardErrors` with default `filters.ignoreBoardErrors ?? boards.length > 1` (skip per-board errors in multi-board batches by default; throw clear `NodeApiError` / `NodeOperationError` on single-board 404s).
   - Always support `this.continueOnFail()` per input item in action nodes.
6. **Polling trigger semantics:**
   - Persist `seenIds: string[]` in `this.getWorkflowStaticData('node')` using `diffNewJobs()` with composite key `(job) => `${job.board}:${job.id}`` so IDs never collide across multi-board batches.
   - In manual test mode (`this.getMode() === 'manual'`), return matching jobs **without** mutating `seenIds`.
   - In scheduled mode, return `null` when there are no new jobs.
7. **Codex & Icons:** Every `*.node.ts` file must have a matching `*.node.json` codex file and SVG icon copied to `dist/` by `scripts/copy-icons.mjs`, and must be registered in `package.json` under `n8n.nodes`.

## Commands

Run all quality gates before committing:

```bash
npm run lint       # ESLint with @n8n/node-cli/eslint community-node rules
npm run typecheck  # tsc --noEmit
npm run test       # vitest run
npm run build      # tsc && node scripts/copy-icons.mjs
npm run scan       # @n8n/scan-community-package@beta local pre-publish security scan
npm pack --dry-run # Verify published tarball only contains dist/, README.md, LICENSE, package.json
```

After publishing to npm, also run `npx @n8n/scan-community-package@beta n8n-nodes-job-boards` to verify npm provenance and attested source checks.

## Testing Against Local Docker n8n

When n8n runs in a Docker container with a named volume at `/home/node/.n8n`, install the packed tarball with `--omit=peer` (so npm does not attempt to build `n8n-workflow`'s native `isolated-vm` peer dependency inside the container):

```bash
npm run build
TGZ=$(npm pack | tail -n 1)
docker exec -u node <container> mkdir -p /home/node/.n8n/custom
docker cp "$TGZ" "<container>:/home/node/.n8n/custom/$TGZ"
docker exec -u root <container> chown node:node "/home/node/.n8n/custom/$TGZ"
docker exec -u node <container> sh -c "cd /home/node/.n8n/custom && ([ -f package.json ] || npm init -y) && npm install --omit=dev --omit=peer ./$TGZ"
docker restart <container>
```

## Adding a New Public ATS Provider

1. Add the provider literal to `JobBoardSource` in `nodes/shared/types.ts`.
2. Create `nodes/<Provider>Jobs/` with `<Provider>Jobs.node.ts`, `<Provider>Jobs.node.json`, `<Provider>JobsTrigger.node.ts`, `<Provider>JobsTrigger.node.json`, `helpers.ts`, and `<provider>.svg`.
3. Register the compiled `dist/nodes/<Provider>Jobs/*.node.js` entries in `package.json` → `n8n.nodes`.
4. Add unit tests in `test/<provider>.test.ts` covering normalization, raw mode, filters, `404` + `continueOnFail()`, and trigger polling/dedup/manual mode.
5. Document the new nodes in `README.md` and `CHANGELOG.md`.
