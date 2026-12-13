import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { filterJobs, parseBoardList } from '../shared/filters';
import type { NormalizedJob } from '../shared/types';
import {
	buildGreenhouseUrl,
	getGreenhouseOfficeLocations,
	normalizeGreenhouseJob,
	toDataObject,
	toGreenhouseError,
	type GreenhouseDepartmentsResponse,
	type GreenhouseJob,
	type GreenhouseJobsResponse,
	type GreenhouseOfficesResponse,
} from './helpers';

interface GreenhouseFilterParams {
	keyword?: string;
	excludeKeywords?: string;
	location?: string;
	department?: string;
	remoteOnly?: boolean;
	searchDescriptions?: boolean;
	limit?: number;
	ignoreBoardErrors?: boolean;
}

export class GreenhouseJobs implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Greenhouse Jobs',
		name: 'greenhouseJobs',
		icon: { light: 'file:greenhouse.svg', dark: 'file:greenhouse.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Fetch public job postings, departments, and offices from Greenhouse job boards',
		defaults: {
			name: 'Greenhouse Jobs',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Board',
						value: 'board',
					},
					{
						name: 'Job',
						value: 'job',
					},
				],
				default: 'job',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['job'],
					},
				},
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Get a single job posting by ID',
						action: 'Get a job',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Search and retrieve many job postings from one or more boards',
						action: 'Get many jobs',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: {
					show: {
						resource: ['board'],
					},
				},
				options: [
					{
						name: 'Get Departments',
						value: 'getDepartments',
						description: 'Retrieve all departments for a job board',
						action: 'Get departments',
					},
					{
						name: 'Get Offices',
						value: 'getOffices',
						description: 'Retrieve all offices for a job board',
						action: 'Get offices',
					},
				],
				default: 'getDepartments',
			},
			{
				displayName: 'Board Token(s)',
				name: 'boardSlug',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'grafanalabs, mozilla, elastic, nebius',
				description:
					'Public Greenhouse board token(s) from https://boards.greenhouse.io/{boardToken}. When searching multiple companies, always pass all tokens together in ONE comma-separated call (e.g. "stripe, anthropic, mozilla") instead of calling once per company.',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Board Token',
				name: 'boardSlug',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'grafanalabs',
				description:
					'Public Greenhouse board token (the slug in https://boards.greenhouse.io/{boardToken})',
				displayOptions: {
					hide: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Job ID',
				name: 'jobId',
				type: 'string',
				required: true,
				default: '',
				placeholder: '4012345002',
				description: 'The numeric Greenhouse job ID to retrieve',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['get'],
					},
				},
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified normalized job schema instead of the raw Greenhouse response',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll', 'get'],
					},
				},
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
						returnAll: [false],
					},
				},
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
				options: [
					{
						displayName: 'Departments',
						name: 'department',
						type: 'string',
						default: '',
						placeholder: 'Engineering, Platform, Security',
						description:
							'Comma-separated case-insensitive OR substring filters on department name',
					},
					{
						displayName: 'Exclude Keywords',
						name: 'excludeKeywords',
						type: 'string',
						default: '',
						placeholder: 'Intern, Working Student, C1 German',
						description:
							'Comma-separated case-insensitive NOT terms to exclude when matched in job title or description',
					},
					{
						displayName: 'Ignore Board Errors',
						name: 'ignoreBoardErrors',
						type: 'boolean',
						default: true,
						description:
							'Whether to skip failing or 404 boards in a multi-board batch instead of failing the entire execution (defaults to true for multiple boards and false for a single board when unset)',
					},
					{
						displayName: 'Keywords',
						name: 'keyword',
						type: 'string',
						default: '',
						placeholder: 'Staff, Principal, Platform, SRE',
						description:
							'Comma-separated case-insensitive OR keywords matched against job title, department, and location (e.g. "Staff, Principal, SRE"). Keep concise; avoid clearing all filters to fetch an entire board.',
					},
					{
						displayName: 'Locations',
						name: 'location',
						type: 'string',
						default: '',
						placeholder: 'Berlin, Germany, Remote',
						description:
							'Comma-separated case-insensitive OR substring filters on job location and office locations',
					},
					{
						displayName: 'Remote Only',
						name: 'remoteOnly',
						type: 'boolean',
						default: false,
						description: 'Whether to return only jobs detected as remote',
					},
					{
						displayName: 'Search Descriptions',
						name: 'searchDescriptions',
						type: 'boolean',
						default: false,
						description:
							'Whether to also match Keywords against full job descriptions (off by default to avoid boilerplate false positives)',
					},
				],
			},
			{
				displayName: 'Additional Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
				options: [
					{
						displayName: 'Include Content',
						name: 'includeContent',
						type: 'boolean',
						default: true,
						description:
							'Whether to include full HTML job descriptions from Greenhouse (also enables keyword and exclude-keyword matching on job descriptions)',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			const resource = this.getNodeParameter('resource', itemIndex) as string;
			const operation = this.getNodeParameter('operation', itemIndex) as string;
			const rawBoardToken = (
				(this.getNodeParameter('boardSlug', itemIndex, '') as string) ||
				(this.getNodeParameter('boardToken', itemIndex, '') as string)
			).trim();
			let jobIdForError: string | undefined;

			try {
				if (resource === 'job' && operation === 'getAll') {
					const boards = parseBoardList(rawBoardToken, { caseSensitive: false });
					if (boards.length === 0) {
						throw new NodeOperationError(this.getNode(), 'Board Token is required.', {
							itemIndex,
						});
					}

					const options = this.getNodeParameter('options', itemIndex, {}) as {
						includeContent?: boolean;
					};
					const includeContent =
						options.includeContent ??
						(this.getNodeParameter('includeContent', itemIndex, true) as boolean);
					const simplify = this.getNodeParameter('simplify', itemIndex, true) as boolean;
					const filters = this.getNodeParameter('filters', itemIndex, {}) as GreenhouseFilterParams;

					const keyword =
						filters.keyword ?? (this.getNodeParameter('keyword', itemIndex, '') as string);
					const excludeKeywords = filters.excludeKeywords ?? '';
					const location =
						filters.location ?? (this.getNodeParameter('location', itemIndex, '') as string);
					const department =
						filters.department ?? (this.getNodeParameter('department', itemIndex, '') as string);
					const remoteOnly = filters.remoteOnly === true;
					const searchDescriptions = filters.searchDescriptions === true;
					const returnAll = this.getNodeParameter('returnAll', itemIndex, false) as boolean;
					const limit = returnAll
						? undefined
						: ((this.getNodeParameter('limit', itemIndex, undefined) as number | undefined) ??
							(filters as { limit?: number }).limit ??
							50);
					const ignoreBoardErrors =
						typeof filters.ignoreBoardErrors === 'boolean'
							? filters.ignoreBoardErrors
							: boards.length > 1;

					const rawByNormalized = new WeakMap<NormalizedJob, GreenhouseJob>();
					const normalizedJobs: NormalizedJob[] = [];

					for (const board of boards) {
						try {
							const response = (await this.helpers.httpRequest({
								method: 'GET',
								url: buildGreenhouseUrl(board, '/jobs'),
								qs: includeContent ? { content: 'true' } : {},
								json: true,
							})) as GreenhouseJobsResponse;

							const rawJobs = Array.isArray(response?.jobs) ? response.jobs : [];
							for (const rawJob of rawJobs) {
								const normalized = normalizeGreenhouseJob(rawJob, board);
								rawByNormalized.set(normalized, rawJob);
								normalizedJobs.push(normalized);
							}
						} catch (error) {
							if (ignoreBoardErrors) {
								continue;
							}
							throw toGreenhouseError(this.getNode(), error, {
								boardToken: board,
								itemIndex,
							});
						}
					}

					const filteredJobs = filterJobs(
						normalizedJobs,
						{
							keyword,
							excludeKeywords,
							location,
							department,
							remoteOnly,
							searchDescriptions,
							limit,
						},
						(job) => rawByNormalized.get(job)?.content,
						(job) => getGreenhouseOfficeLocations(rawByNormalized.get(job)),
					);

					for (const job of filteredJobs) {
						const payload: IDataObject = simplify
							? toDataObject(job)
							: toDataObject(rawByNormalized.get(job));
						returnData.push({
							json: payload,
							pairedItem: { item: itemIndex },
						});
					}
				} else if (resource === 'job' && operation === 'get') {
					if (!rawBoardToken) {
						throw new NodeOperationError(this.getNode(), 'Board Token is required.', {
							itemIndex,
						});
					}

					const jobId = (this.getNodeParameter('jobId', itemIndex) as string).trim();
					jobIdForError = jobId;
					const simplify = this.getNodeParameter('simplify', itemIndex, true) as boolean;

					if (!jobId) {
						throw new NodeOperationError(this.getNode(), 'Job ID is required.', {
							itemIndex,
						});
					}

					const rawJob = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(rawBoardToken, `/jobs/${encodeURIComponent(jobId)}`),
						json: true,
					})) as GreenhouseJob;

					const payload: IDataObject = simplify
						? toDataObject(normalizeGreenhouseJob(rawJob, rawBoardToken))
						: toDataObject(rawJob);

					returnData.push({
						json: payload,
						pairedItem: { item: itemIndex },
					});
				} else if (resource === 'board' && operation === 'getDepartments') {
					if (!rawBoardToken) {
						throw new NodeOperationError(this.getNode(), 'Board Token is required.', {
							itemIndex,
						});
					}

					const response = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(rawBoardToken, '/departments'),
						json: true,
					})) as GreenhouseDepartmentsResponse;

					const departments = Array.isArray(response?.departments) ? response.departments : [];
					for (const dept of departments) {
						returnData.push({
							json: toDataObject(dept),
							pairedItem: { item: itemIndex },
						});
					}
				} else if (resource === 'board' && operation === 'getOffices') {
					if (!rawBoardToken) {
						throw new NodeOperationError(this.getNode(), 'Board Token is required.', {
							itemIndex,
						});
					}

					const response = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(rawBoardToken, '/offices'),
						json: true,
					})) as GreenhouseOfficesResponse;

					const offices = Array.isArray(response?.offices) ? response.offices : [];
					for (const office of offices) {
						returnData.push({
							json: toDataObject(office),
							pairedItem: { item: itemIndex },
						});
					}
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unsupported resource/operation: ${resource}/${operation}`,
						{ itemIndex },
					);
				}
			} catch (error) {
				const handledError = toGreenhouseError(this.getNode(), error, {
					boardToken: rawBoardToken,
					jobId: jobIdForError,
					itemIndex,
				});

				if (this.continueOnFail()) {
					returnData.push({
						json: {
							error: handledError.message,
						},
						pairedItem: { item: itemIndex },
					});
					continue;
				}

				throw handledError;
			}
		}

		return [returnData];
	}
}
