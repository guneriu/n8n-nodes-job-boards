import type {
	IDataObject,
	IExecuteFunctions,
	INode,
	INodeExecutionData,
	IPollFunctions,
	WorkflowExecuteMode,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';
import { GreenhouseJobs } from '../nodes/GreenhouseJobs/GreenhouseJobs.node';
import { GreenhouseJobsTrigger } from '../nodes/GreenhouseJobs/GreenhouseJobsTrigger.node';
import {
	normalizeGreenhouseJob,
	type GreenhouseDepartment,
	type GreenhouseJob,
	type GreenhouseOffice,
} from '../nodes/GreenhouseJobs/helpers';

const mockNode: INode = {
	id: 'node-1',
	name: 'Greenhouse Jobs',
	type: 'n8n-nodes-job-boards.greenhouseJobs',
	typeVersion: 1,
	position: [0, 0],
	parameters: {},
};

const sampleRawJobs: GreenhouseJob[] = [
	{
		id: 1001,
		title: 'Staff Platform Engineer',
		location: { name: 'Berlin, Germany (Remote)' },
		departments: [{ id: 10, name: 'Engineering' }],
		offices: [{ id: 100, name: 'EMEA', location: 'Berlin, Germany' }],
		absolute_url: 'https://boards.greenhouse.io/grafanalabs/jobs/1001',
		first_published: '2026-11-15T09:00:00Z',
		updated_at: '2026-11-20T12:00:00Z',
		content: '<p>Build distributed <strong>Kubernetes</strong> and observability pipelines.</p>',
	},
	{
		id: 1002,
		title: 'Senior Product Designer',
		location: { name: 'New York, NY' },
		departments: [{ id: 20, name: 'Design' }],
		offices: [{ id: 200, name: 'NYC HQ', location: 'New York, NY' }],
		absolute_url: 'https://boards.greenhouse.io/grafanalabs/jobs/1002',
		first_published: null,
		updated_at: '2026-11-18T08:30:00Z',
		content: '<p>Lead our workflow builder design system.</p>',
	},
	{
		id: 1003,
		title: 'Backend Engineer',
		location: { name: 'London, UK' },
		departments: [{ id: 11, name: 'Core Engineering' }],
		offices: [{ id: 300, name: 'Remote - UK', location: 'Manchester, UK' }],
		absolute_url: 'https://boards.greenhouse.io/grafanalabs/jobs/1003',
		first_published: null,
		updated_at: null,
		content: '<p>Scale Go microservices and high-throughput ingestion. Intern mentoring welcome.</p>',
	},
];

const mozillaRawJobs: GreenhouseJob[] = [
	{
		id: 1001, // Intentionally collides numerically with grafanalabs job 1001
		title: 'Principal Security Engineer',
		location: { name: 'Remote - Europe' },
		departments: [{ id: 30, name: 'Security' }],
		offices: [{ id: 400, name: 'Berlin Office', location: 'Berlin, Germany' }],
		absolute_url: 'https://boards.greenhouse.io/mozilla/jobs/1001',
		first_published: '2026-12-01T10:00:00Z',
		updated_at: '2026-12-01T10:00:00Z',
		content: '<p>Lead Firefox security architecture and Rust sandboxing.</p>',
	},
	{
		id: 2002,
		title: 'Working Student - Data Platform',
		location: { name: 'Berlin, Germany' },
		departments: [{ id: 31, name: 'Data' }],
		offices: [{ id: 400, name: 'Berlin Office', location: 'Berlin, Germany' }],
		absolute_url: 'https://boards.greenhouse.io/mozilla/jobs/2002',
		first_published: '2026-12-02T10:00:00Z',
		updated_at: '2026-12-02T10:00:00Z',
		content: '<p>Support analytics pipelines.</p>',
	},
];

const sampleDepartments: GreenhouseDepartment[] = [
	{ id: 10, name: 'Engineering', child_ids: [11], parent_id: null },
	{ id: 20, name: 'Design', child_ids: [], parent_id: null },
];

const sampleOffices: GreenhouseOffice[] = [
	{ id: 100, name: 'EMEA', location: 'Berlin, Germany' },
	{ id: 200, name: 'NYC HQ', location: 'New York, NY' },
];

function createExecuteContext(options: {
	params: Record<string, unknown> | Array<Record<string, unknown>>;
	httpRequest: ReturnType<typeof vi.fn>;
	continueOnFail?: boolean;
	inputItems?: INodeExecutionData[];
}): IExecuteFunctions {
	const itemParams = Array.isArray(options.params) ? options.params : [options.params];
	const inputItems =
		options.inputItems ?? itemParams.map(() => ({ json: {} as IDataObject }));

	return {
		getInputData: () => inputItems,
		getNode: () => mockNode,
		continueOnFail: () => options.continueOnFail ?? false,
		getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) => {
			const record = itemParams[itemIndex] ?? itemParams[0] ?? {};
			return name in record ? record[name] : fallback;
		},
		helpers: {
			httpRequest: options.httpRequest,
		},
	} as unknown as IExecuteFunctions;
}

function createPollContext(options: {
	params: Record<string, unknown>;
	httpRequest: ReturnType<typeof vi.fn>;
	staticData?: IDataObject;
	mode?: WorkflowExecuteMode;
}): { context: IPollFunctions; staticData: IDataObject } {
	const staticData: IDataObject = options.staticData ?? {};
	const mode: WorkflowExecuteMode = options.mode ?? 'trigger';

	const context = {
		getNode: () => ({ ...mockNode, name: 'Greenhouse Jobs Trigger' }),
		getMode: () => mode,
		getWorkflowStaticData: () => staticData,
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in options.params ? options.params[name] : fallback,
		helpers: {
			httpRequest: options.httpRequest,
			returnJsonArray: (items: IDataObject[]) => items.map((json) => ({ json })),
		},
	} as unknown as IPollFunctions;

	return { context, staticData };
}

describe('normalizeGreenhouseJob', () => {
	it('normalizes a Greenhouse job into the shared schema', () => {
		expect(normalizeGreenhouseJob(sampleRawJobs[0], 'grafanalabs')).toEqual({
			source: 'greenhouse',
			board: 'grafanalabs',
			id: '1001',
			title: 'Staff Platform Engineer',
			location: 'Berlin, Germany (Remote)',
			isRemote: true,
			department: 'Engineering',
			compensation: null,
			url: 'https://boards.greenhouse.io/grafanalabs/jobs/1001',
			publishedAt: '2026-11-15T09:00:00Z',
		});
	});

	it('falls back to updated_at or null for publishedAt and detects remote via offices/title', () => {
		const designJob = normalizeGreenhouseJob(sampleRawJobs[1], 'grafanalabs');
		expect(designJob.isRemote).toBe(false);
		expect(designJob.publishedAt).toBe('2026-11-18T08:30:00Z');

		const officeRemoteJob = normalizeGreenhouseJob(sampleRawJobs[2], 'grafanalabs');
		expect(officeRemoteJob.isRemote).toBe(true);
		expect(officeRemoteJob.publishedAt).toBeNull();

		const titleRemoteJob = normalizeGreenhouseJob(
			{ id: 1004, title: 'DevOps Engineer (Remote)', location: { name: 'Paris' } },
			'grafanalabs',
		);
		expect(titleRemoteJob.isRemote).toBe(true);
	});
});

describe('GreenhouseJobs node', () => {
	const node = new GreenhouseJobs();

	it('exposes usableAsTool: true and zero credentials', () => {
		expect(node.description.usableAsTool).toBe(true);
		expect(node.description.credentials).toEqual([]);
	});

	it('fetches and normalizes jobs when simplify is true', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });
		const ctx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				options: { includeContent: true },
				simplify: true,
			},
			httpRequest,
		});

		const [items] = await node.execute.call(ctx);

		expect(httpRequest).toHaveBeenCalledWith({
			method: 'GET',
			url: 'https://boards-api.greenhouse.io/v1/boards/grafanalabs/jobs',
			qs: { content: 'true' },
			json: true,
		});
		expect(items).toHaveLength(3);
		expect(items[0].json).toEqual(normalizeGreenhouseJob(sampleRawJobs[0], 'grafanalabs'));
	});

	it('returns raw Greenhouse payloads when simplify is false and respects includeContent: false', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });
		const ctx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				options: { includeContent: false },
				simplify: false,
			},
			httpRequest,
		});

		const [items] = await node.execute.call(ctx);

		expect(httpRequest).toHaveBeenCalledWith({
			method: 'GET',
			url: 'https://boards-api.greenhouse.io/v1/boards/grafanalabs/jobs',
			qs: {},
			json: true,
		});
		expect(items).toHaveLength(3);
		expect(items[0].json).toEqual(sampleRawJobs[0]);
	});

	it('aggregates jobs across multiple comma-separated boards, deduplicates board tokens, and applies limit after merge', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.includes('/grafanalabs/')) {
				return { jobs: sampleRawJobs.slice(0, 2) };
			}
			if (req.url.includes('/mozilla/')) {
				return { jobs: mozillaRawJobs };
			}
			throw new Error(`Unexpected URL: ${req.url}`);
		});

		const ctx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: ' grafanalabs, mozilla , GRAFANALABS , ',
				returnAll: false,
				limit: 3,
			},
			httpRequest,
		});

		const [items] = await node.execute.call(ctx);

		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(items).toHaveLength(3);
		expect(items.map((i) => `${i.json.board}:${i.json.id}`)).toEqual([
			'grafanalabs:1001',
			'grafanalabs:1002',
			'mozilla:1001',
		]);
		expect(items.every((i) => i.json.source === 'greenhouse')).toBe(true);
	});

	it('skips failing 404 boards by default in multi-board mode and fails when ignoreBoardErrors is explicitly false', async () => {
		const notFoundError = Object.assign(new Error('Not Found'), { statusCode: 404 });
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.includes('/bad-board/')) {
				throw notFoundError;
			}
			return { jobs: [sampleRawJobs[0]] };
		});

		// Default in multi-board mode: ignoreBoardErrors -> true
		const resilientCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'bad-board, grafanalabs',
			},
			httpRequest,
		});

		const [items] = await node.execute.call(resilientCtx);
		expect(items).toHaveLength(1);
		expect(items[0].json.board).toBe('grafanalabs');
		expect(items[0].json.id).toBe('1001');

		// Explicit ignoreBoardErrors: false -> throws clear error naming bad-board
		const strictCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'bad-board, grafanalabs',
				filters: {
					ignoreBoardErrors: false,
				},
			},
			httpRequest,
		});

		await expect(node.execute.call(strictCtx)).rejects.toThrow(NodeApiError);
		await expect(node.execute.call(strictCtx)).rejects.toThrow(/bad-board/);
	});

	it('caps results at 50 by default (returnAll: false), supports returnAll: true, explicit limit, and legacy filters.limit fallback', async () => {
		const sixtyJobs: GreenhouseJob[] = Array.from({ length: 60 }, (_, idx) => ({
			id: 5000 + idx,
			title: `Software Engineer ${idx + 1}`,
			location: { name: 'Remote' },
			departments: [{ id: 10, name: 'Engineering' }],
			absolute_url: `https://boards.greenhouse.io/grafanalabs/jobs/${5000 + idx}`,
			content: '<p>Build things.</p>',
		}));
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sixtyJobs });

		// Default: returnAll false, limit defaults to 50
		const defaultCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
			},
			httpRequest,
		});
		const [defaultItems] = await node.execute.call(defaultCtx);
		expect(defaultItems).toHaveLength(50);

		// returnAll: true returns all 60 items even if limit is set
		const returnAllCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				returnAll: true,
				limit: 10,
			},
			httpRequest,
		});
		const [allItems] = await node.execute.call(returnAllCtx);
		expect(allItems).toHaveLength(60);

		// Explicit top-level limit cap
		const explicitLimitCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				returnAll: false,
				limit: 2,
			},
			httpRequest,
		});
		const [limitedItems] = await node.execute.call(explicitLimitCtx);
		expect(limitedItems).toHaveLength(2);

		// Legacy filters.limit fallback when top-level limit is omitted
		const legacyLimitCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				returnAll: false,
				filters: {
					limit: 4,
				},
			},
			httpRequest,
		});
		const [legacyItems] = await node.execute.call(legacyLimitCtx);
		expect(legacyItems).toHaveLength(4);
	});

	it('filters by multi-keyword OR, excludeKeywords NOT, multi-location OR (with office locations), multi-department OR, remoteOnly, searchDescriptions, and limit', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });

		// Default (searchDescriptions: false): ignores 'kubernetes' in HTML description, matches title 'Designer' only
		const keywordDefaultCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				filters: {
					keyword: 'kubernetes, designer',
				},
			},
			httpRequest,
		});
		const [keywordDefaultItems] = await node.execute.call(keywordDefaultCtx);
		expect(keywordDefaultItems.map((i) => i.json.id)).toEqual(['1002']);

		// Opt-in searchDescriptions: true matches HTML content 'kubernetes' AND title 'Designer'
		const keywordDescCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				filters: {
					keyword: 'kubernetes, designer',
					searchDescriptions: true,
				},
			},
			httpRequest,
		});
		const [keywordDescItems] = await node.execute.call(keywordDescCtx);
		expect(keywordDescItems.map((i) => i.json.id)).toEqual(['1001', '1002']);

		// excludeKeywords NOT (drops 1002 by title 'Designer' and 1003 by HTML content 'Intern')
		const excludeCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				filters: {
					excludeKeywords: 'designer, intern',
				},
			},
			httpRequest,
		});
		const [excludeItems] = await node.execute.call(excludeCtx);
		expect(excludeItems.map((i) => i.json.id)).toEqual(['1001']);

		// Multi-location OR including office location ('Manchester' is only in job 1003's offices)
		const locationCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				filters: {
					location: 'new york, manchester',
				},
			},
			httpRequest,
		});
		const [locationItems] = await node.execute.call(locationCtx);
		expect(locationItems.map((i) => i.json.id)).toEqual(['1002', '1003']);

		// Multi-department OR + top-level limit
		const deptLimitCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				returnAll: false,
				limit: 1,
				filters: {
					department: 'design, core engineering',
				},
			},
			httpRequest,
		});
		const [deptLimitItems] = await node.execute.call(deptLimitCtx);
		expect(deptLimitItems.map((i) => i.json.id)).toEqual(['1002']);

		// remoteOnly
		const remoteCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'grafanalabs',
				filters: {
					remoteOnly: true,
				},
			},
			httpRequest,
		});
		const [remoteItems] = await node.execute.call(remoteCtx);
		expect(remoteItems.map((i) => i.json.id)).toEqual(['1001', '1003']);
	});

	it('gets a single job by ID with URL encoding and supports simplify toggle', async () => {
		const httpRequest = vi.fn().mockResolvedValue(sampleRawJobs[0]);

		const simplifiedCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				boardSlug: 'my board',
				jobId: '1001',
				simplify: true,
			},
			httpRequest,
		});
		const [simplified] = await node.execute.call(simplifiedCtx);
		expect(httpRequest).toHaveBeenCalledWith({
			method: 'GET',
			url: 'https://boards-api.greenhouse.io/v1/boards/my%20board/jobs/1001',
			json: true,
		});
		expect(simplified[0].json).toEqual(normalizeGreenhouseJob(sampleRawJobs[0], 'my board'));

		const rawCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				boardSlug: 'grafanalabs',
				jobId: '1001',
				simplify: false,
			},
			httpRequest,
		});
		const [raw] = await node.execute.call(rawCtx);
		expect(raw[0].json).toEqual(sampleRawJobs[0]);
	});

	it('gets board departments and offices', async () => {
		const httpRequest = vi
			.fn()
			.mockResolvedValueOnce({ departments: sampleDepartments })
			.mockResolvedValueOnce({ offices: sampleOffices });

		const deptCtx = createExecuteContext({
			params: {
				resource: 'board',
				operation: 'getDepartments',
				boardSlug: 'grafanalabs',
			},
			httpRequest,
		});
		const [deptItems] = await node.execute.call(deptCtx);
		expect(httpRequest).toHaveBeenNthCalledWith(1, {
			method: 'GET',
			url: 'https://boards-api.greenhouse.io/v1/boards/grafanalabs/departments',
			json: true,
		});
		expect(deptItems.map((i) => i.json)).toEqual(sampleDepartments);

		const officeCtx = createExecuteContext({
			params: {
				resource: 'board',
				operation: 'getOffices',
				boardSlug: 'grafanalabs',
			},
			httpRequest,
		});
		const [officeItems] = await node.execute.call(officeCtx);
		expect(httpRequest).toHaveBeenNthCalledWith(2, {
			method: 'GET',
			url: 'https://boards-api.greenhouse.io/v1/boards/grafanalabs/offices',
			json: true,
		});
		expect(officeItems.map((i) => i.json)).toEqual(sampleOffices);
	});

	it('throws a clear NodeApiError on HTTP 404 for single invalid boardToken or jobId', async () => {
		const notFoundError = Object.assign(new Error('Request failed with status code 404'), {
			statusCode: 404,
		});
		const httpRequest = vi.fn().mockRejectedValue(notFoundError);

		const boardCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardSlug: 'does-not-exist',
			},
			httpRequest,
		});

		await expect(node.execute.call(boardCtx)).rejects.toThrow(NodeApiError);
		await expect(node.execute.call(boardCtx)).rejects.toThrow(
			/Greenhouse job board "does-not-exist" was not found \(HTTP 404\).*do not retry the same token/,
		);

		const jobCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				boardSlug: 'grafanalabs',
				jobId: '999999',
			},
			httpRequest,
		});

		await expect(node.execute.call(jobCtx)).rejects.toThrow(/999999/);
	});

	it('supports continueOnFail per input item', async () => {
		const notFoundError = Object.assign(new Error('Not Found'), { httpCode: '404' });
		const httpRequest = vi
			.fn()
			.mockRejectedValueOnce(notFoundError)
			.mockResolvedValueOnce({ jobs: [sampleRawJobs[0]] });

		const ctx = createExecuteContext({
			params: [
				{
					resource: 'job',
					operation: 'getAll',
					boardSlug: 'bad-board',
				},
				{
					resource: 'job',
					operation: 'getAll',
					boardSlug: 'grafanalabs',
				},
			],
			httpRequest,
			continueOnFail: true,
		});

		const [items] = await node.execute.call(ctx);
		expect(items).toHaveLength(2);
		expect(items[0].json.error).toContain('bad-board');
		expect(items[0].pairedItem).toEqual({ item: 0 });
		expect(items[1].json.id).toBe('1001');
		expect(items[1].pairedItem).toEqual({ item: 1 });
	});
});

describe('GreenhouseJobsTrigger node', () => {
	const trigger = new GreenhouseJobsTrigger();

	it('emits all matching jobs on initial poll and persists board-qualified seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs.slice(0, 2) });
		const { context, staticData } = createPollContext({
			params: {
				boardSlug: 'grafanalabs',
				simplify: true,
			},
			httpRequest,
		});

		const result = await trigger.poll.call(context);

		expect(result).not.toBeNull();
		expect(result![0].map((i) => i.json.id)).toEqual(['1001', '1002']);
		expect(staticData.seenIds).toEqual(['grafanalabs:1001', 'grafanalabs:1002']);
	});

	it('deduplicates multi-board polls by board:jobId so identical numeric IDs across boards do not collide', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.includes('/grafanalabs/')) {
				return { jobs: [sampleRawJobs[0]] }; // id 1001
			}
			if (req.url.includes('/mozilla/')) {
				return { jobs: [mozillaRawJobs[0]] }; // also id 1001
			}
			throw new Error(`Unexpected URL: ${req.url}`);
		});

		const staticData: IDataObject = {};

		// Poll 1: both grafanalabs:1001 and mozilla:1001 should be emitted
		const poll1 = createPollContext({
			params: { boardSlug: 'grafanalabs, mozilla', simplify: true },
			httpRequest,
			staticData,
		});
		const result1 = await trigger.poll.call(poll1.context);
		expect(result1).not.toBeNull();
		expect(result1![0].map((i) => `${i.json.board}:${i.json.id}`)).toEqual([
			'grafanalabs:1001',
			'mozilla:1001',
		]);
		expect(staticData.seenIds).toEqual(['grafanalabs:1001', 'mozilla:1001']);

		// Poll 2: mozilla adds job 2002; only mozilla:2002 should be emitted
		httpRequest.mockImplementation(async (req: { url: string }) => {
			if (req.url.includes('/grafanalabs/')) {
				return { jobs: [sampleRawJobs[0]] };
			}
			if (req.url.includes('/mozilla/')) {
				return { jobs: mozillaRawJobs };
			}
			throw new Error(`Unexpected URL: ${req.url}`);
		});

		const poll2 = createPollContext({
			params: { boardSlug: 'grafanalabs, mozilla', simplify: true },
			httpRequest,
			staticData,
		});
		const result2 = await trigger.poll.call(poll2.context);
		expect(result2).not.toBeNull();
		expect(result2![0].map((i) => `${i.json.board}:${i.json.id}`)).toEqual(['mozilla:2002']);
		expect(staticData.seenIds).toEqual([
			'grafanalabs:1001',
			'mozilla:1001',
			'mozilla:2002',
		]);
	});

	it('returns null when no new jobs are found', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs.slice(0, 2) });
		const { context, staticData } = createPollContext({
			params: { boardSlug: 'grafanalabs', simplify: true },
			httpRequest,
			staticData: { seenIds: ['grafanalabs:1001', 'grafanalabs:1002'] },
		});

		const result = await trigger.poll.call(context);
		expect(result).toBeNull();
		expect(staticData.seenIds).toEqual(['grafanalabs:1001', 'grafanalabs:1002']);
	});

	it('skips failing boards in multi-board poll and applies excludeKeywords/remoteOnly filters', async () => {
		const notFoundError = Object.assign(new Error('Not Found'), { statusCode: 404 });
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.includes('/bad-board/')) {
				throw notFoundError;
			}
			return { jobs: mozillaRawJobs };
		});

		const { context, staticData } = createPollContext({
			params: {
				boardSlug: 'bad-board, mozilla',
				simplify: true,
				filters: {
					excludeKeywords: 'working student',
					remoteOnly: true,
				},
			},
			httpRequest,
		});

		const result = await trigger.poll.call(context);
		expect(result).not.toBeNull();
		expect(result![0].map((i) => `${i.json.board}:${i.json.id}`)).toEqual(['mozilla:1001']);
		expect(staticData.seenIds).toEqual(['mozilla:1001']);
	});

	it('returns latest matching jobs in manual mode without mutating seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });
		const { context, staticData } = createPollContext({
			params: {
				boardSlug: 'grafanalabs',
				simplify: true,
				filters: {
					department: 'engineering',
					limit: 1,
				},
			},
			httpRequest,
			staticData: { seenIds: ['grafanalabs:1001'] },
			mode: 'manual',
		});

		const result = await trigger.poll.call(context);
		expect(result).not.toBeNull();
		expect(result![0].map((i) => i.json.id)).toEqual(['1001']);
		expect(staticData.seenIds).toEqual(['grafanalabs:1001']);
	});

	it('throws a clear NodeApiError on 404 during single-board poll', async () => {
		const notFoundError = Object.assign(new Error('Not Found'), { statusCode: 404 });
		const httpRequest = vi.fn().mockRejectedValue(notFoundError);
		const { context } = createPollContext({
			params: { boardSlug: 'missing-board' },
			httpRequest,
		});

		await expect(trigger.poll.call(context)).rejects.toThrow(
			/Greenhouse job board "missing-board" was not found \(HTTP 404\).*do not retry the same token/,
		);
	});

	it('respects searchDescriptions in trigger poll (false by default, true when enabled)', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });

		const defaultPoll = createPollContext({
			params: {
				boardSlug: 'grafanalabs',
				filters: { keyword: 'kubernetes, designer' },
			},
			httpRequest,
			mode: 'manual',
		});
		const defaultRes = await trigger.poll.call(defaultPoll.context);
		expect(defaultRes).not.toBeNull();
		expect(defaultRes![0].map((i) => i.json.id)).toEqual(['1002']);

		const descPoll = createPollContext({
			params: {
				boardSlug: 'grafanalabs',
				filters: { keyword: 'kubernetes, designer', searchDescriptions: true },
			},
			httpRequest,
			mode: 'manual',
		});
		const descRes = await trigger.poll.call(descPoll.context);
		expect(descRes).not.toBeNull();
		expect(descRes![0].map((i) => i.json.id)).toEqual(['1001', '1002']);
	});
});
