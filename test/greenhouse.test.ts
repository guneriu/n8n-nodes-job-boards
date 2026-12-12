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
		offices: [{ id: 300, name: 'Remote - UK', location: 'London, UK' }],
		absolute_url: 'https://boards.greenhouse.io/grafanalabs/jobs/1003',
		first_published: null,
		updated_at: null,
		content: '<p>Scale Go microservices and high-throughput ingestion.</p>',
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
				boardToken: 'grafanalabs',
				includeContent: true,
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
				boardToken: 'grafanalabs',
				includeContent: false,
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

	it('filters by keyword (including HTML content), location, department, and limit', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });

		// HTML content keyword match
		const keywordCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardToken: 'grafanalabs',
				keyword: 'kubernetes',
			},
			httpRequest,
		});
		const [keywordItems] = await node.execute.call(keywordCtx);
		expect(keywordItems.map((i) => i.json.id)).toEqual(['1001']);

		// Location filter
		const locationCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardToken: 'grafanalabs',
				location: 'new york',
			},
			httpRequest,
		});
		const [locationItems] = await node.execute.call(locationCtx);
		expect(locationItems.map((i) => i.json.id)).toEqual(['1002']);

		// Department + limit filter
		const deptLimitCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardToken: 'grafanalabs',
				department: 'engineering',
				limit: 1,
			},
			httpRequest,
		});
		const [deptLimitItems] = await node.execute.call(deptLimitCtx);
		expect(deptLimitItems.map((i) => i.json.id)).toEqual(['1001']);
	});

	it('gets a single job by ID with URL encoding and supports simplify toggle', async () => {
		const httpRequest = vi.fn().mockResolvedValue(sampleRawJobs[0]);

		const simplifiedCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				boardToken: 'my board',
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
				boardToken: 'grafanalabs',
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
				boardToken: 'grafanalabs',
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
				boardToken: 'grafanalabs',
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

	it('throws a clear NodeApiError on HTTP 404 for invalid boardToken or jobId', async () => {
		const notFoundError = Object.assign(new Error('Request failed with status code 404'), {
			statusCode: 404,
		});
		const httpRequest = vi.fn().mockRejectedValue(notFoundError);

		const boardCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'getAll',
				boardToken: 'does-not-exist',
			},
			httpRequest,
		});

		await expect(node.execute.call(boardCtx)).rejects.toThrow(NodeApiError);
		await expect(node.execute.call(boardCtx)).rejects.toThrow(/does-not-exist/);

		const jobCtx = createExecuteContext({
			params: {
				resource: 'job',
				operation: 'get',
				boardToken: 'grafanalabs',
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
					boardToken: 'bad-board',
				},
				{
					resource: 'job',
					operation: 'getAll',
					boardToken: 'grafanalabs',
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

	it('emits all matching jobs on initial poll and persists seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs.slice(0, 2) });
		const { context, staticData } = createPollContext({
			params: {
				boardToken: 'grafanalabs',
				simplify: true,
			},
			httpRequest,
		});

		const result = await trigger.poll.call(context);

		expect(result).not.toBeNull();
		expect(result![0].map((i) => i.json.id)).toEqual(['1001', '1002']);
		expect(staticData.seenIds).toEqual(['1001', '1002']);
	});

	it('deduplicates on subsequent polls and emits only newly posted jobs', async () => {
		const httpRequest = vi
			.fn()
			.mockResolvedValueOnce({ jobs: sampleRawJobs.slice(0, 2) })
			.mockResolvedValueOnce({ jobs: sampleRawJobs });
		const staticData: IDataObject = {};

		const poll1 = createPollContext({
			params: { boardToken: 'grafanalabs', simplify: true },
			httpRequest,
			staticData,
		});
		const result1 = await trigger.poll.call(poll1.context);
		expect(result1![0].map((i) => i.json.id)).toEqual(['1001', '1002']);

		const poll2 = createPollContext({
			params: { boardToken: 'grafanalabs', simplify: true },
			httpRequest,
			staticData,
		});
		const result2 = await trigger.poll.call(poll2.context);
		expect(result2).not.toBeNull();
		expect(result2![0].map((i) => i.json.id)).toEqual(['1003']);
		expect(staticData.seenIds).toEqual(['1001', '1002', '1003']);
	});

	it('returns null when no new jobs are found', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs.slice(0, 2) });
		const { context, staticData } = createPollContext({
			params: { boardToken: 'grafanalabs', simplify: true },
			httpRequest,
			staticData: { seenIds: ['1001', '1002'] },
		});

		const result = await trigger.poll.call(context);
		expect(result).toBeNull();
		expect(staticData.seenIds).toEqual(['1001', '1002']);
	});

	it('returns latest matching jobs in manual mode without mutating seenIds', async () => {
		const httpRequest = vi.fn().mockResolvedValue({ jobs: sampleRawJobs });
		const { context, staticData } = createPollContext({
			params: {
				boardToken: 'grafanalabs',
				simplify: true,
				department: 'engineering',
				limit: 1,
			},
			httpRequest,
			staticData: { seenIds: ['1001'] },
			mode: 'manual',
		});

		const result = await trigger.poll.call(context);
		expect(result).not.toBeNull();
		expect(result![0].map((i) => i.json.id)).toEqual(['1001']);
		expect(staticData.seenIds).toEqual(['1001']);
	});

	it('throws a clear NodeApiError on 404 during poll', async () => {
		const notFoundError = Object.assign(new Error('Not Found'), { statusCode: 404 });
		const httpRequest = vi.fn().mockRejectedValue(notFoundError);
		const { context } = createPollContext({
			params: { boardToken: 'missing-board' },
			httpRequest,
		});

		await expect(trigger.poll.call(context)).rejects.toThrow(/missing-board/);
	});
});
