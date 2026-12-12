# n8n-nodes-job-boards

Community nodes for [n8n](https://n8n.io/) to search, inspect, and monitor public job boards powered by **Greenhouse** and **Ashby** — with zero credentials and zero runtime dependencies.

[![CI](https://github.com/guneriu/n8n-nodes-job-boards/actions/workflows/ci.yml/badge.svg)](https://github.com/guneriu/n8n-nodes-job-boards/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

## Highlights

- **Zero credentials required** — queries public, unauthenticated read-only Greenhouse and Ashby job board endpoints.
- **Zero runtime dependencies** — uses n8n's built-in `this.helpers.httpRequest` in accordance with n8n community node guidelines.
- **Normalized output schema** — returns a consistent JSON shape across both Greenhouse and Ashby (`simplify: true` by default), with an option to return raw upstream payloads (`simplify: false`).
- **AI Agent ready (`usableAsTool: true`)** — both action nodes can be attached directly as tools to n8n's **AI Agent** node.
- **Polling triggers with deduplication** — `Greenhouse Jobs Trigger` and `Ashby Jobs Trigger` track seen job IDs in workflow static data and emit only newly posted roles, while returning recent matches cleanly during manual test runs.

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
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Job** | **Search / Get Many Jobs** | Fetch jobs from a public Greenhouse board (`GET /v1/boards/{boardToken}/jobs`) with optional `includeContent` and client-side filters (`keyword`, `location`, `department`, `limit`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Job** | **Get Job** | Retrieve a single Greenhouse job posting by `jobId` (`GET /v1/boards/{boardToken}/jobs/{jobId}`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Board** | **Get Departments** | List departments on a Greenhouse board (`GET /v1/boards/{boardToken}/departments`). |
| **Greenhouse Jobs** | Action (`usableAsTool: true`) | **Board** | **Get Offices** | List offices on a Greenhouse board (`GET /v1/boards/{boardToken}/offices`). |
| **Greenhouse Jobs Trigger** | Polling Trigger | — | **Poll New Jobs** | Polls a Greenhouse board on a schedule and emits only newly posted jobs matching optional filters, deduplicated via `seenIds`. |
| **Ashby Jobs** | Action (`usableAsTool: true`) | **Job** | **Search / Get Many Jobs** | Fetch jobs from a public Ashby board (`GET /posting-api/job-board/{jobBoardName}`) with `includeCompensation` (default `true`) and client-side filters (`keyword`, `location`, `department`, `remoteOnly`, `limit`). |
| **Ashby Jobs** | Action (`usableAsTool: true`) | **Job** | **Get Job** | Fetch an Ashby board and return the matching job posting by `id`. |
| **Ashby Jobs Trigger** | Polling Trigger | — | **Poll New Jobs** | Polls an Ashby board on a schedule and emits only newly posted jobs matching optional filters, deduplicated via `seenIds`. |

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
3. Let the model fill in parameters (such as board token, keyword, or location) dynamically, or pin fixed board tokens for a dedicated company-watch assistant.

Example prompt to the agent:
> *"Check open Engineering roles at `n8n` and `linear` on Ashby, and `grafanalabs` on Greenhouse. List remote-friendly Staff or Platform positions with links and compensation."*

---

## Example Workflow

Aggregate daily job openings across multiple companies on both Greenhouse and Ashby, filter for your criteria, and route matches to a notification channel or an AI Agent for summarization:

```text
Schedule Trigger (Daily)
  ├──► Greenhouse Jobs (board: grafanalabs, keyword: Staff)  ─┐
  └──► Ashby Jobs      (board: n8n, keyword: Platform)       ─┴─► Merge ─► Filter (Germany / Remote) ─► Slack / Email / AI Agent
```

### Real Public Boards to Try

You can test the nodes immediately with any company that uses public Greenhouse or Ashby boards:

- **Greenhouse board tokens:** `grafanalabs`, `mozilla`, `stripe`
- **Ashby job board names:** `n8n`, `linear`, `notion`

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
- Requires **Node.js >= 20.0.0** for local development and building.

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
