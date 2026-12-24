# n8n-nodes-job-boards

Community nodes for [n8n](https://n8n.io/) to search, inspect, and monitor public job boards powered by **Greenhouse** and **Ashby** — with zero credentials and zero runtime dependencies.

[![CI](https://github.com/guneriu/n8n-nodes-job-boards/actions/workflows/ci.yml/badge.svg)](https://github.com/guneriu/n8n-nodes-job-boards/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## Highlights

- **Zero credentials required** — queries public, unauthenticated read-only Greenhouse and Ashby job board endpoints.
- **Zero runtime dependencies** — uses n8n's built-in `this.helpers.httpRequest` in accordance with n8n community node guidelines.
- **Multi-board querying with resilience** — pass a single board slug or a comma-separated list of boards in one node (preserving exact casing for Ashby slugs like `DeepL`), with `Ignore Board Errors` (`ignoreBoardErrors`) skipping failing/404 boards in multi-board batches by default.
- **No-code multi-term filtering** — filter across merged boards without a `Code` node using comma-separated **Keywords** (OR), **Exclude Keywords** (NOT), **Locations** (OR, including secondary/office locations), **Departments** (OR), **Remote Only** (on both Greenhouse & Ashby), opt-in **Search Descriptions**, and post-merge **Return All** / **Limit** (default `50`).
- **Normalized output schema** — returns a consistent JSON shape across both Greenhouse and Ashby (`simplify: true` by default), with an option to return raw upstream payloads (`simplify: false`).
- **AI Agent ready (`usableAsTool: true`)** — both action nodes can be attached directly as tools to n8n's **AI Agent** node, with `$fromAI` guidance for multi-company batching, bounded defaults (`Return All = false`, `Limit = 50`), and agent-friendly 404 hints.
- **Polling triggers with multi-board deduplication** — `Greenhouse Jobs Trigger` and `Ashby Jobs Trigger` track seen jobs in workflow static data using composite `${board}:${jobId}` keys so IDs never collide across boards, while returning recent matches cleanly during manual test runs.

---

## Installation

### Via n8n Community Nodes (GUI)

1. Open your n8n instance and go to **Settings → Community Nodes**.
2. Select **Install**.
3. Enter `n8n-nodes-job-boards`, acknowledge the community node notice, and click **Install**.
4. Search for **Greenhouse** or **Ashby** in the node palette.

### Local Development / Custom Extensions

Clone the repository, install dependencies, and build:

```bash
git clone https://github.com/guneriu/n8n-nodes-job-boards.git
cd n8n-nodes-job-boards
npm install
npm run build
```

Then load the package into your local n8n instance using **either** method:

**Option A — Link into `~/.n8n/custom`**

```bash
mkdir -p ~/.n8n/custom
cd ~/.n8n/custom
npm init -y   # only needed if package.json does not exist yet
npm link /absolute/path/to/n8n-nodes-job-boards
```

**Option B — Environment variable**

```bash
N8N_CUSTOM_EXTENSIONS=/absolute/path/to/n8n-nodes-job-boards n8n start
```

**Option C — Dockerized n8n (named volume at `/home/node/.n8n`)**

```bash
npm run build
TGZ=$(npm pack | tail -n 1)
docker exec -u node <n8n-container> mkdir -p /home/node/.n8n/custom
docker cp "$TGZ" "<n8n-container>:/home/node/.n8n/custom/$TGZ"
docker exec -u root <n8n-container> chown node:node "/home/node/.n8n/custom/$TGZ"
docker exec -u node <n8n-container> sh -c "cd /home/node/.n8n/custom && ([ -f package.json ] || npm init -y) && npm install --omit=dev --omit=peer ./$TGZ"
docker restart <n8n-container>
```

Restart n8n, open `http://localhost:5678`, and search for **Greenhouse Jobs** or **Ashby Jobs** in the node palette.

---

## Nodes & Operations

| Node | Type | Resource | Operation | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Job** | **Search / Get Many Jobs** | Fetch jobs from one or more comma-separated Greenhouse boards (`GET /v1/boards/{boardToken}/jobs`) with `Return All` (default `false`), `Limit` (default `50`), optional `includeContent`, and client-side filters (`Keywords`, `Exclude Keywords`, `Locations`, `Departments`, `Remote Only`, `Search Descriptions`, `Ignore Board Errors`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Job** | **Get Job** | Retrieve a single Greenhouse job posting by `jobId` (`GET /v1/boards/{boardToken}/jobs/{jobId}`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Board** | **Get Departments** | List departments on a Greenhouse board (`GET /v1/boards/{boardToken}/departments`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Board** | **Get Offices** | List offices on a Greenhouse board (`GET /v1/boards/{boardToken}/offices`). |
| **Greenhouse Jobs Trigger** | Polling Trigger | — | **Poll New Jobs** | Polls one or more Greenhouse boards on a schedule and emits only newly posted jobs matching optional filters, deduplicated via composite `${board}:${jobId}` keys in `seenIds`. |
| **Ashby Jobs** | Action (`usableAsTool: true`) | **Job** | **Search / Get Many Jobs** | Fetch jobs from one or more comma-separated Ashby boards (`GET /posting-api/job-board/{jobBoardName}`, preserving exact casing for slugs like `DeepL`) with `Return All` (default `false`), `Limit` (default `50`), `includeCompensation` (default `true`), and client-side filters (`Keywords`, `Exclude Keywords`, `Locations`, `Departments`, `Remote Only`, `Search Descriptions`, `Ignore Board Errors`). |
| **Ashby Jobs** | Action (`usableAsTool: true`) | **Job** | **Get Job** | Fetch an Ashby board and return the matching job posting by `id`. |
| **Ashby Jobs Trigger** | Polling Trigger | — | **Poll New Jobs** | Polls one or more Ashby boards on a schedule and emits only newly posted jobs matching optional filters, deduplicated via composite `${board}:${jobId}` keys in `seenIds`. |

### Multi-Board & No-Code Filter Reference

Both **Search / Get Many Jobs** operations and both **Polling Triggers** support comma-separated board lists and client-side filtering without writing JavaScript:

| Filter / Option | Behavior |
| :--- | :--- |
| **Board Token(s)** / **Job Board Name(s)** | Single slug or comma-separated list (e.g., `grafanalabs, mozilla, elastic, nebius` or `n8n, black-forest-labs, DeepL`). Whitespace is trimmed and duplicates removed (case-insensitive for Greenhouse; case-preserving for Ashby). |
| **Return All** (`returnAll`) | On **Search / Get Many Jobs**, defaults to `false` (caps results at **Limit**). Set to `true` to return all matching jobs across boards. |
| **Limit** (`limit`) | Top-level on **Search / Get Many Jobs** when **Return All** is `false` (default `50`), and inside **Filters** on triggers. Applied **after** merging and filtering across all boards. |
| **Keywords** (`keyword`) | Comma-separated case-insensitive **OR** match against title, department, and location by default (avoids description boilerplate false positives). Enable **Search Descriptions** to also match full job descriptions. |
| **Search Descriptions** (`searchDescriptions`) | Defaults to `false`. When enabled, **Keywords** also searches full job descriptions/content (when available). |
| **Exclude Keywords** (`excludeKeywords`) | Comma-separated case-insensitive **NOT** match against title and description/content — drops any job matching an excluded term (e.g., `Intern, Working Student`) even when **Search Descriptions** is off. |
| **Locations** (`location`) | Comma-separated case-insensitive **OR** substring match against primary location and secondary/office locations (e.g., `Berlin, Germany, Remote`). |
| **Departments** (`department`) | Comma-separated case-insensitive **OR** substring match against department. |
| **Remote Only** (`remoteOnly`) | Keeps only remote postings (`isRemote === true`) on both Greenhouse and Ashby. |
| **Ignore Board Errors** (`ignoreBoardErrors`) | Defaults to `true` when querying multiple boards (skips a failing/404 board instead of aborting the batch) and `false` for a single board (surfaces a clear error, respecting `continueOnFail()`). |

---

## Normalized Output Schema

By default (`Simplify = true`), both **Greenhouse** and **Ashby** job operations normalize responses into the same schema so downstream nodes (Merge, Filter, AI Agent, Slack, Notion, Email) work identically regardless of ATS provider:

```json
{
  "source": "ashby",
  "board": "n8n",
  "id": "24ad7d68-4f3b-4c6e-9c12-1b8f5a2c9e10",
  "title": "Staff Platform Engineer, Agentic Engineering",
  "location": "Berlin, Germany",
  "isRemote": true,
  "department": "Engineering",
  "compensation": "€159.4K – €175.3K",
  "url": "https://jobs.ashbyhq.com/n8n/24ad7d68-4f3b-4c6e-9c12-1b8f5a2c9e10",
  "publishedAt": "2026-12-01T10:00:00Z"
}
```

| Field | Type | Notes |
| :--- | :--- | :--- |
| `source` | `"greenhouse" \| "ashby"` | Identifies the originating ATS provider. |
| `board` | `string` | The board token / job board name queried. |
| `id` | `string` | Unique posting identifier (stringified across both providers). |
| `title` | `string` | Job title. |
| `location` | `string` | Primary location string. |
| `isRemote` | `boolean` | `true` for remote postings (`isRemote` on Ashby; inferred from location metadata on Greenhouse). |
| `department` | `string` | Department or team name. |
| `compensation` | `string \| null` | Formatted compensation summary when available (e.g., Ashby with `includeCompensation: true`), otherwise `null`. |
| `url` | `string` | Direct link to the public job posting. |
| `publishedAt` | `string \| null` | ISO-8601 timestamp when available, otherwise `null`. |

> **Raw mode (`Simplify = false`):** Turn off **Simplify** on any job operation or trigger to receive the full, unmodified JSON payload returned by the Greenhouse or Ashby API.

---

## Using with n8n AI Agent

Both **Greenhouse Jobs** and **Ashby Jobs** set `usableAsTool: true` in their node descriptions. You can wire them directly into the **Tools** connector of an **AI Agent** node in n8n:

1. Add an **AI Agent** node with your preferred Chat Model.
2. Click **+ Tool** on the AI Agent node and select **Greenhouse Jobs** and/or **Ashby Jobs**.
3. Enable **`$fromAI`** (**✨**) on parameters you want the model to fill dynamically, or pin fixed board lists for a dedicated company-watch assistant.

Built-in AI Agent (`$fromAI`) safeguards:
- **Multi-company batching:** Board parameter descriptions instruct the model to pass all company slugs/tokens together in one comma-separated call instead of calling the tool once per company.
- **Bounded defaults:** `Return All` defaults to `false` with `Limit = 50` (and `Search Descriptions = false` by default) to prevent full-board dumps and description boilerplate false positives.
- **Agent-friendly 404 hints:** Single-board 404 errors clearly state not to retry the same slug/token and suggest trying the other ATS instead.

Example prompt to the agent:
> *"Check open Engineering roles at `n8n, linear, DeepL` on Ashby and `grafanalabs, elastic` on Greenhouse. Filter for `Staff, Platform` in `Berlin, Germany, Remote`, excluding `Intern`, and list links with compensation."*

---

## Example Workflow

Run a **100% no-code** daily multi-board job monitor across Greenhouse and Ashby — no `Code` node required:

```text
Schedule Trigger (Daily)
  ├──► Greenhouse Jobs (boards: grafanalabs, mozilla, elastic, nebius)          ─┐
  └──► Ashby Jobs      (boards: n8n, black-forest-labs, langdock, clickhouse)   ─┴─► Merge ─► Remove Duplicates ─► Send Email / Slack
```

Configure **Keywords** (`Staff, Principal, Platform`), **Exclude Keywords** (`Intern, Working Student`), and **Locations** (`Berlin, Germany, Remote`) directly inside each job board node, then merge and deliver.

### Test deduplication before sending alerts

After **Merge** (Append), set **Remove Duplicates** to **Remove Items Repeated Within Current Input**. Choose **Selected Fields** and enter `url` in **Fields To Compare**. Two openings can share a title, and IDs come from different boards. This removes exact URL repeats within one run. It won't suppress alerts across scheduled runs.

To check the comparison without sending messages, try this in a separate manual workflow:

1. Use **HTTP Request** to GET one page from the free US sample from The [Jobs API](https://thejobsapi.com/) at `https://api.thejobsapi.com/v1/demo/jobs?limit=100` (no credentials).
2. **Split Out** the `jobs` field. Append the same items twice with **Merge**, then run **Remove Duplicates** with the settings above.
3. Check that each distinct posting URL appears once. Try comparing `title` instead to see whether any different openings would be dropped.

The sample rotates daily. Use it for testing the downstream steps only.

### Real Public Boards to Try

You can test the nodes immediately with any company that uses public Greenhouse or Ashby boards:

- **Greenhouse board tokens:** `grafanalabs`, `mozilla`, `stripe`, `elastic`, `nebius`
- **Ashby job board names:** `n8n`, `linear`, `notion`, `black-forest-labs`, `langdock`, `clickhouse`, `DeepL`

> **Tip:** To find a company's board token or name, look at their careers URL:
> - Greenhouse: `https://boards.greenhouse.io/<boardToken>` or `https://job-boards.greenhouse.io/<boardToken>`
> - Ashby: `https://jobs.ashbyhq.com/<jobBoardName>`

---

## Development & Testing

```bash
# Run ESLint (including n8n community node lint rules)
npm run lint

# Run TypeScript typechecking
npm run typecheck

# Run unit tests (Vitest)
npm run test

# Compile TypeScript and copy node SVG icons to dist/
npm run build
```

---

## Compatibility

- Tested with **n8n v3.5.6** (compatible with n8n Nodes API v1).
- Requires **Node.js >= 24.0.0** for local development and building.

---

## Resources

- [n8n Community Nodes Documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Greenhouse Job Board API](https://developers.greenhouse.io/job-board.html)
- [Ashby Public Job Posting API](https://developers.ashbyhq.com/docs/public-job-posting-api)
- [Contributing Guide](CONTRIBUTING.md) · [Agent & Developer Guide](AGENTS.md)

---

## Version History

See [CHANGELOG.md](CHANGELOG.md) for release notes.

---

## License

[MIT](LICENSE)
