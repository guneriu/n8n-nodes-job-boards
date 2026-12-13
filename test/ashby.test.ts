import { describe, expect, it, vi } from 'vitest';
import type {
	IDataObject,
	IExecuteFunctions,
	INode,
	INodeExecutionData,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { AshbyJobs } from '../nodes/AshbyJobs/AshbyJobs.node';
import { AshbyJobsTrigger } from '../nodes/AshbyJobs/AshbyJobsTrigger.node';
import { normalizeAshbyJob, type AshbyJob } from '../nodes/AshbyJobs/helpers';

const SAMPLE_JOBS: AshbyJob[] = [
	{
		id: 'job-1',
		title: 'Staff Platform Engineer, Agentic Engineering',
		location: 'Berlin, Germany',
		secondaryLocations: [{ location: 'Munich, Germany' }, { locationName: 'London, UK' }],
		isRemote: true,
		department: 'Engineering',
		team: 'Platform',
		compensation: {
			compensationTierSummary: '€159.4K – €175.3K',
			scrapeableCompensationSalarySummary: '€160K',
		},
		jobUrl: 'https://jobs.ashbyhq.com/n8n/job-1',
		applyUrl: 'https://jobs.ashbyhq.com/n8n/job-1/application',
		publishedAt: '2026-12-01T10:00:00Z',
		descriptionPlain: 'Build scalable distributed workflows with TypeScript and Kubernetes.',
		descriptionHtml: '<p>Build scalable distributed workflows with TypeScript and Kubernetes.</p>',
	},
	{
		id: 'job-2',
		title: 'Product Designer',
		location: 'San Francisco, CA',
		isRemote: false,
		department: null,
		team: 'Design',
		compensation: {
			compensationTierSummary: null,
			scrapeableCompensationSalarySummary: '$140K – $170K',
		},
		jobUrl: null,
		applyUrl: 'https://jobs.ashbyhq.com/n8n/job-2/application',
		publishedAt: '2026-12-02T12:00:00Z',
		descriptionPlain: 'Craft intuitive visual workflow editors.',
		descriptionHtml: '<p>Craft intuitive visual workflow editors with Figma.</p>',
	},
	{
		id: 'job-3',
		title: 'Senior Backend Engineer',
		location: 'Remote - Europe',
		isRemote: true,
		department: 'Engineering',
		team: 'Core',
		compensation: null,
		jobUrl: 'https://jobs.ashbyhq.com/n8n/job-3',
		publishedAt: null,
		descriptionPlain: 'Work on Node.js runtime performance and PostgreSQL.',
	},
];

const DEEPL_JOBS: AshbyJob[] = [
	{
		id: 'job-1', // Intentionally collides with n8n's job-1 to test composite dedup
		title: 'Principal SRE, Translation Infrastructure',
		location: 'Cologne, Germany',
		secondaryLocations: [{ location: 'Berlin, Germany' }],
		isRemote: true,
		department: 'Infrastructure',
		compensation: {
			compensationTierSummary: '€165K – €190K',
		},
		jobUrl: 'https://jobs.ashbyhq.com/DeepL/job-1',
		publishedAt: '2026-12-05T09:00:00Z',
		descriptionPlain: 'Own global Kubernetes reliability.',
	},
	{
		id: 'deepl-intern',
		title: 'Working Student - Platform Engineering',
		location: 'Berlin, Germany',
		isRemote: false,
		department: 'Engineering',
		compensation: null,
		jobUrl: 'https://jobs.ashbyhq.com/DeepL/deepl-intern',
		publishedAt: '2026-12-06T09:00:00Z',
		descriptionPlain: 'Part-time intern role supporting platform tooling.',
	},
];

function createMockNode(name = 'Ashby Jobs', type = 'n8n-nodes-job-boards.ashbyJobs'): INode {
	return {
		id: 'node-1',
		name,
		type,
		typeVersion: 1,
		position: [0, 0],
		parameters: {},
	};
}

interface ExecuteMockOptions {
	params: Record<string, unknown>;
	items?: INodeExecutionData[];
	httpRequest?: ReturnType<typeof vi.fn>;
	continueOnFail?: boolean;
}

function createExecuteContext(options: ExecuteMockOptions): {
	context: IExecuteFunctions;
	httpRequest: ReturnType<typeof vi.fn>;
} {
	const httpRequest = options.httpRequest ?? vi.fn();
	const items = options.items ?? [{ json: {} }];
	const node = createMockNode();

	const context = {
		getInputData: () => items,
		getNode: () => node,
		continueOnFail: () => Boolean(options.continueOnFail),
		getNodeParameter: (name: string, _itemIndex: number, fallback?: unknown) => {
			if (name in options.params) {
				return options.params[name];
			}
			return fallback;
		},
		helpers: {
			httpRequest,
		},
	} as unknown as IExecuteFunctions;

	return { context, httpRequest };
}

interface PollMockOptions {
	params: Record<string, unknown>;
	httpRequest?: ReturnType<typeof vi.fn>;
	staticData?: Record<string, unknown>;
	mode?: 'manual' | 'trigger';
}

function createPollContext(options: PollMockOptions): {
	context: IPollFunctions;
	httpRequest: ReturnType<typeof vi.fn>;
	staticData: Record<string, unknown>;
} {
	const httpRequest = options.httpRequest ?? vi.fn();
	const staticData = options.staticData ?? {};
	const node = createMockNode('Ashby Jobs Trigger', 'n8n-nodes-job-boards.ashbyJobsTrigger');

	const context = {
		getNode: () => node,
		getMode: () => options.mode ?? 'trigger',
		getWorkflowStaticData: () => staticData,
		getNodeParameter: (name: string, fallback?: unknown) => {
			if (name in options.params) {
				return options.params[name];
			}
			return fallback;
		},
		helpers: {
			httpRequest,
			returnJsonArray: (data: IDataObject[]) => data.map((json) => ({ json })),
		},
	} as unknown as IPollFunctions;

	return { context, httpRequest, staticData };
}

describe('normalizeAshbyJob', () => {
	it('normalizes full Ashby job payload including compensationTierSummary', () => {
		const result = normalizeAshbyJob(SAMPLE_JOBS[0], 'n8n');
		expect(result).toEqual({
			source: 'ashby',
			board: 'n8n',
			id: 'job-1',
			title: 'Staff Platform Engineer, Agentic Engineering',
			location: 'Berlin, Germany',
			isRemote: true,
			department: 'Engineering',
			compensation: '€159.4K – €175.3K',
			url: 'https://jobs.ashbyhq.com/n8n/job-1',
			publishedAt: '2026-12-01T10:00:00Z',
		});
	});

	it('falls back to team, scrapeableCompensationSalarySummary, and applyUrl', () => {
		const result = normalizeAshbyJob(SAMPLE_JOBS[1], 'n8n');
		expect(result).toEqual({
			source: 'ashby',
			board: 'n8n',
			id: 'job-2',
			title: 'Product Designer',
			location: 'San Francisco, CA',
			isRemote: false,
			department: 'Design',
			compensation: '$140K – $170K',
			url: 'https://jobs.ashbyhq.com/n8n/job-2/application',
			publishedAt: '2026-12-02T12:00:00Z',
		});
	});

	it('handles missing compensation and publishedAt gracefully', () => {
		const result = normalizeAshbyJob(SAMPLE_JOBS[2], 'n8n');
		expect(result.compensation).toBeNull();
		expect(result.publishedAt).toBeNull();
	});
});

describe('AshbyJobs node', () => {
	const node = new AshbyJobs();

	it('fetches and normalizes jobs by default (simplify: true)', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });
		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				options: { includeCompensation: true },
				simplify: true,
				filters: {},
			},
			httpRequest,
		});

		const [results] = await node.execute.call(context);

		expect(httpRequest).toHaveBeenCalledWith({
			method: 'GET',
			url: 'https://api.ashbyhq.com/posting-api/job-board/n8n',
			qs: { includeCompensation: true },
			json: true,
		});
		expect(results).toHaveLength(3);
		expect(results[0].json).toMatchObject({
			source: 'ashby',
			board: 'n8n',
			id: 'job-1',
			compensation: '€159.4K – €175.3K',
		});
		expect(results[0].json).not.toHaveProperty('descriptionHtml');
	});

	it('returns raw Ashby payloads when simplify is false', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });
		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				options: { includeCompensation: false },
				simplify: false,
				filters: {},
			},
			httpRequest,
		});

		const [results] = await node.execute.call(context);

		expect(httpRequest).toHaveBeenCalledWith(
			expect.objectContaining({
				qs: { includeCompensation: false },
			}),
		);
		expect(results).toHaveLength(3);
		expect(results[0].json).toEqual(SAMPLE_JOBS[0]);
	});

	it('aggregates multiple comma-separated boards preserving exact casing and applies limit after merge', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.endsWith('/n8n')) {
				return { jobs: SAMPLE_JOBS };
			}
			if (req.url.endsWith('/DeepL')) {
				return { jobs: DEEPL_JOBS };
			}
			throw { statusCode: 404, message: 'Not Found' };
		});

		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: ' n8n, DeepL , n8n , ',
				options: { includeCompensation: true },
				simplify: true,
				filters: { limit: 4 },
			},
			httpRequest,
		});

		const [results] = await node.execute.call(context);

		expect(httpRequest).toHaveBeenCalledTimes(2);
		expect(httpRequest).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ url: 'https://api.ashbyhq.com/posting-api/job-board/n8n' }),
		);
		expect(httpRequest).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ url: 'https://api.ashbyhq.com/posting-api/job-board/DeepL' }),
		);
		expect(results).toHaveLength(4);
		expect(results.map((r) => `${r.json.board}:${r.json.id}`)).toEqual([
			'n8n:job-1',
			'n8n:job-2',
			'n8n:job-3',
			'DeepL:job-1',
		]);
	});

	it('skips 404 boards by default in multi-board batches (ignoreBoardErrors) and returns valid boards', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.endsWith('/n8n')) {
				return { jobs: [SAMPLE_JOBS[0]] };
			}
			if (req.url.endsWith('/DeepL')) {
				return { jobs: [DEEPL_JOBS[0]] };
			}
			throw { statusCode: 404, message: 'Not Found' };
		});

		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n, does-not-exist, DeepL',
				simplify: true,
				filters: {},
			},
			httpRequest,
		});

		const [results] = await node.execute.call(context);
		expect(results).toHaveLength(2);
		expect(results.map((r) => r.json.board)).toEqual(['n8n', 'DeepL']);
	});

	it('throws on 404 in multi-board batch when ignoreBoardErrors is explicitly false', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.endsWith('/n8n')) {
				return { jobs: [SAMPLE_JOBS[0]] };
			}
			throw { statusCode: 404, message: 'Not Found' };
		});

		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n, missing-board',
				simplify: true,
				filters: { ignoreBoardErrors: false },
			},
			httpRequest,
		});

		await expect(node.execute.call(context)).rejects.toThrow(NodeApiError);
		await expect(node.execute.call(context)).rejects.toThrow(/missing-board/);
	});

	it('filters by multi-keyword OR, excludeKeywords NOT, multi-location OR (including secondaryLocations), multi-department OR, and remoteOnly', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: [...SAMPLE_JOBS, ...DEEPL_JOBS] });

		// Multi-keyword OR + excludeKeywords NOT
		const { context: kwCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: {
					keyword: 'Platform, Designer',
					excludeKeywords: 'Working Student, Intern',
				},
			},
			httpRequest,
		});
		const [kwResults] = await node.execute.call(kwCtx);
		expect(kwResults.map((r) => r.json.id)).toEqual(['job-1', 'job-2']);

		// Multi-location OR matching secondaryLocations (location and locationName)
		const { context: locCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: {
					location: 'London, San Francisco',
				},
			},
			httpRequest,
		});
		const [locResults] = await node.execute.call(locCtx);
		expect(locResults.map((r) => r.json.id)).toEqual(['job-1', 'job-2']);

		// Multi-department OR + remoteOnly
		const { context: deptCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: {
					department: 'Infrastructure, Design',
					remoteOnly: true,
				},
			},
			httpRequest,
		});
		const [deptResults] = await node.execute.call(deptCtx);
		expect(deptResults.map((r) => r.json.title)).toEqual([
			'Principal SRE, Translation Infrastructure',
		]);
	});

	it('ignores descriptionPlain/descriptionHtml by default (searchDescriptions: false) and matches them when searchDescriptions: true', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });

		// Default (searchDescriptions omitted / false): description-only keywords return 0 matches
		const { context: defaultCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: { keyword: 'kubernetes, figma' },
			},
			httpRequest,
		});
		const [defaultResults] = await node.execute.call(defaultCtx);
		expect(defaultResults).toHaveLength(0);

		// Opt-in searchDescriptions: true matches descriptionPlain and descriptionHtml
		const { context: plainCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: { keyword: 'kubernetes', searchDescriptions: true },
			},
			httpRequest,
		});

		const [plainResults] = await node.execute.call(plainCtx);
		expect(plainResults).toHaveLength(1);
		expect(plainResults[0].json.id).toBe('job-1');

		const { context: htmlCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: { keyword: 'figma', searchDescriptions: true },
			},
			httpRequest,
		});

		const [htmlResults] = await node.execute.call(htmlCtx);
		expect(htmlResults).toHaveLength(1);
		expect(htmlResults[0].json.id).toBe('job-2');
	});

	it('caps results at 50 by default (returnAll: false), respects top-level limit, and returns all when returnAll: true', async () => {
		const sixtyJobs: AshbyJob[] = Array.from({ length: 60 }, (_, idx) => ({
			id: `bulk-${idx + 1}`,
			title: `Engineer ${idx + 1}`,
			location: 'Remote',
			isRemote: true,
			department: 'Engineering',
		}));
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sixtyJobs });

		// Default returnAll: false + no limit -> defaults to 50
		const { context: defaultCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				filters: {},
			},
			httpRequest,
		});
		const [defaultResults] = await node.execute.call(defaultCtx);
		expect(defaultResults).toHaveLength(50);

		// Explicit top-level limit
		const { context: limitCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				returnAll: false,
				limit: 2,
				filters: {},
			},
			httpRequest,
		});
		const [limitResults] = await node.execute.call(limitCtx);
		expect(limitResults).toHaveLength(2);
		expect(limitResults.map((r) => r.json.id)).toEqual(['bulk-1', 'bulk-2']);

		// returnAll: true returns all 60 jobs even if filters.limit is present
		const { context: allCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'n8n',
				simplify: true,
				returnAll: true,
				filters: { limit: 5 },
			},
			httpRequest,
		});
		const [allResults] = await node.execute.call(allCtx);
		expect(allResults).toHaveLength(60);
	});

	it('gets a single job by ID and throws when not found', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });
		const { context: foundCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				jobBoardName: 'n8n',
				jobId: 'job-2',
				simplify: true,
			},
			httpRequest,
		});

		const [found] = await node.execute.call(foundCtx);
		expect(found).toHaveLength(1);
		expect(found[0].json).toMatchObject({
			id: 'job-2',
			title: 'Product Designer',
			department: 'Design',
		});

		const { context: missingCtx } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				jobBoardName: 'n8n',
				jobId: 'does-not-exist',
				simplify: true,
			},
			httpRequest,
		});

		await expect(node.execute.call(missingCtx)).rejects.toThrow(NodeOperationError);
		await expect(node.execute.call(missingCtx)).rejects.toThrow(/does-not-exist/);
	});

	it('throws a clear NodeApiError on HTTP 404 for a single invalid board name', async () => {
		const httpRequest = vi.fn().mockRejectedValue({
			statusCode: 404,
			message: 'Not Found',
		});
		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'invalid-board-xyz',
				simplify: true,
				filters: {},
			},
			httpRequest,
		});

		await expect(node.execute.call(context)).rejects.toThrow(NodeApiError);
		await expect(node.execute.call(context)).rejects.toThrow(
			/Ashby job board "invalid-board-xyz" was not found \(HTTP 404\)\. This company may use another ATS \(e\.g\. Greenhouse\) or a different slug — do not retry the same slug\./,
		);
	});

	it('returns error item instead of throwing when continueOnFail is enabled', async () => {
		const httpRequest = vi.fn().mockRejectedValue({
			statusCode: 404,
			message: 'Not Found',
		});
		const { context } = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				jobBoardName: 'missing-board',
				simplify: true,
				filters: {},
			},
			httpRequest,
			continueOnFail: true,
		});

		const [results] = await node.execute.call(context);
		expect(results).toHaveLength(1);
		expect(results[0].json.error).toContain('missing-board');
		expect(results[0].pairedItem).toEqual({ item: 0 });
	});
});

describe('AshbyJobsTrigger node', () => {
	const trigger = new AshbyJobsTrigger();

	it('emits all matching jobs on initial poll and persists composite board:id seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS.slice(0, 2) });
		const staticData: Record<string, unknown> = {};
		const { context } = createPollContext({
			params: {
				jobBoardName: 'n8n',
				options: { includeCompensation: true },
				simplify: true,
				filters: {},
			},
			httpRequest,
			staticData,
			mode: 'trigger',
		});

		const result = await trigger.poll.call(context);

		expect(result).not.toBeNull();
		expect(result?.[0]).toHaveLength(2);
		expect(result?.[0].map((item) => item.json.id)).toEqual(['job-1', 'job-2']);
		expect(staticData.seenIds).toEqual(['n8n:job-1', 'n8n:job-2']);
	});

	it('deduplicates multi-board jobs by board:id so identical IDs on different boards do not collide', async () => {
		const httpRequest = vi.fn().mockImplementation(async (req: { url: string }) => {
			if (req.url.endsWith('/n8n')) {
				return { jobs: [SAMPLE_JOBS[0]] }; // id: job-1
			}
			if (req.url.endsWith('/DeepL')) {
				return { jobs: [DEEPL_JOBS[0]] }; // id: job-1
			}
			throw { statusCode: 404, message: 'Not Found' };
		});
		const staticData: Record<string, unknown> = { seenIds: ['n8n:job-1'] };
		const { context } = createPollContext({
			params: {
				jobBoardName: 'n8n, DeepL',
				options: { includeCompensation: true },
				simplify: true,
				filters: {},
			},
			httpRequest,
			staticData,
			mode: 'trigger',
		});

		const result = await trigger.poll.call(context);

		expect(result).not.toBeNull();
		expect(result?.[0]).toHaveLength(1);
		expect(result?.[0][0].json).toMatchObject({
			board: 'DeepL',
			id: 'job-1',
		});
		expect(staticData.seenIds).toEqual(['n8n:job-1', 'DeepL:job-1']);
	});

	it('returns null when no new jobs are found', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS.slice(0, 2) });
		const staticData: Record<string, unknown> = { seenIds: ['n8n:job-1', 'n8n:job-2'] };
		const { context } = createPollContext({
			params: {
				jobBoardName: 'n8n',
				options: { includeCompensation: true },
				simplify: true,
				filters: {},
			},
			httpRequest,
			staticData,
			mode: 'trigger',
		});

		const result = await trigger.poll.call(context);

		expect(result).toBeNull();
		expect(staticData.seenIds).toEqual(['n8n:job-1', 'n8n:job-2']);
	});

	it('returns latest matching jobs in manual mode without mutating seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });
		const staticData: Record<string, unknown> = { seenIds: ['n8n:job-1'] };
		const { context } = createPollContext({
			params: {
				jobBoardName: 'n8n',
				options: { includeCompensation: true },
				simplify: true,
				filters: { remoteOnly: true, limit: 2 },
			},
			httpRequest,
			staticData,
			mode: 'manual',
		});

		const result = await trigger.poll.call(context);

		expect(result).not.toBeNull();
		expect(result?.[0]).toHaveLength(2);
		expect(result?.[0].map((item) => item.json.id)).toEqual(['job-1', 'job-3']);
		expect(staticData.seenIds).toEqual(['n8n:job-1']);
	});

	it('respects searchDescriptions in trigger filters (off by default, matches descriptions when true)', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: SAMPLE_JOBS });

		const { context: defaultCtx } = createPollContext({
			params: {
				jobBoardName: 'n8n',
				simplify: true,
				filters: { keyword: 'kubernetes' },
			},
			httpRequest,
			staticData: {},
			mode: 'trigger',
		});
		const defaultResult = await trigger.poll.call(defaultCtx);
		expect(defaultResult).toBeNull();

		const { context: optInCtx } = createPollContext({
			params: {
				jobBoardName: 'n8n',
				simplify: true,
				filters: { keyword: 'kubernetes', searchDescriptions: true },
			},
			httpRequest,
			staticData: {},
			mode: 'trigger',
		});
		const optInResult = await trigger.poll.call(optInCtx);
		expect(optInResult).not.toBeNull();
		expect(optInResult?.[0]).toHaveLength(1);
		expect(optInResult?.[0][0].json.id).toBe('job-1');
	});
});
