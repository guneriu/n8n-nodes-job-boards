import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type { JobFilterOptions } from '../shared/types';
import {
	extractFilterOptions,
	extractIgnoreBoardErrors,
	fetchAshbyBoardJobs,
	fetchAshbyBoardsJobs,
	filterAshbyJobEntries,
	normalizeAshbyJob,
	rethrowNodeError,
} from './helpers';

export class AshbyJobs implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Ashby Jobs',
		name: 'ashbyJobs',
		icon: { light: 'file:ashby.svg', dark: 'file:ashby.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Fetch and search public job postings from one or more Ashby job boards',
		defaults: {
			name: 'Ashby Jobs',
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
						description: 'Get a single job posting by ID from an Ashby board',
						action: 'Get a job',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Search or get many job postings from one or more Ashby boards',
						action: 'Get many jobs',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Job Board Name(s)',
				name: 'jobBoardName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. n8n, black-forest-labs, langdock, clickhouse, DeepL',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
				description:
					'Public Ashby board slug(s) from https://jobs.ashbyhq.com/{jobBoardName} (case-sensitive, e.g. DeepL). When searching multiple companies, always pass all slugs together in ONE comma-separated call (e.g. "n8n, openai, linear") instead of calling once per company.',
			},
			{
				displayName: 'Job Board Name',
				name: 'jobBoardName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. n8n',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['get'],
					},
				},
				description:
					'The public Ashby job board name from https://jobs.ashbyhq.com/{jobBoardName}',
			},
			{
				displayName: 'Job ID',
				name: 'jobId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['get'],
					},
				},
				description: 'The unique ID of the Ashby job posting to retrieve',
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll', 'get'],
					},
				},
				description:
					'Whether to return a simplified normalized job object instead of the raw Ashby API payload',
			},
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				default: 50,
				typeOptions: {
					minValue: 1,
				},
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
						returnAll: [false],
					},
				},
				description: 'Max number of results to return',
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
						placeholder: 'e.g. Engineering, Platform',
						description:
							'Comma-separated department or team names (case-insensitive OR substring match)',
					},
					{
						displayName: 'Exclude Keywords',
						name: 'excludeKeywords',
						type: 'string',
						default: '',
						placeholder: 'e.g. Intern, Working Student, C1 German',
						description:
							'Comma-separated keywords to exclude (case-insensitive NOT match against job title and description)',
					},
					{
						displayName: 'Ignore Board Errors',
						name: 'ignoreBoardErrors',
						type: 'boolean',
						default: true,
						description:
							'Whether to skip failing or 404 boards in a multi-board batch instead of failing the entire request (defaults to true when multiple boards are provided)',
					},
					{
						displayName: 'Keywords',
						name: 'keyword',
						type: 'string',
						default: '',
						placeholder: 'e.g. Staff, Principal, Platform, SRE',
						description:
							'Comma-separated case-insensitive OR keywords matched against job title, department, and location (e.g. "Staff, Principal, SRE"). Keep concise; avoid clearing all filters to fetch an entire board.',
					},
					{
						displayName: 'Locations',
						name: 'location',
						type: 'string',
						default: '',
						placeholder: 'e.g. Berlin, Germany, Remote',
						description:
							'Comma-separated locations (case-insensitive OR substring match against primary and secondary locations)',
					},
					{
						displayName: 'Remote Only',
						name: 'remoteOnly',
						type: 'boolean',
						default: false,
						description: 'Whether to return only remote jobs',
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
						operation: ['getAll', 'get'],
					},
				},
				options: [
					{
						displayName: 'Include Compensation',
						name: 'includeCompensation',
						type: 'boolean',
						default: true,
						description: 'Whether to include compensation details in the Ashby API response',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				const jobBoardName = this.getNodeParameter('jobBoardName', i) as string;
				const options = this.getNodeParameter('options', i, {}) as {
					includeCompensation?: boolean;
				};
				const includeCompensation =
					options.includeCompensation ??
					(this.getNodeParameter('includeCompensation', i, true) as boolean);
				const simplify = this.getNodeParameter('simplify', i, true) as boolean;

				if (resource === 'job' && operation === 'getAll') {
					const rawFilters = this.getNodeParameter('filters', i, {}) as IDataObject;
					const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
					const limit = returnAll
						? undefined
						: ((this.getNodeParameter('limit', i, undefined) as number | undefined) ??
							(rawFilters as { limit?: number }).limit ??
							50);
					const filterOptions: JobFilterOptions = {
						...extractFilterOptions(rawFilters),
						limit,
						searchDescriptions: rawFilters.searchDescriptions === true,
					};
					const ignoreBoardErrors = extractIgnoreBoardErrors(rawFilters);
					const allEntries = await fetchAshbyBoardsJobs(
						this,
						jobBoardName,
						includeCompensation,
						ignoreBoardErrors,
						i,
					);
					const matchedEntries = filterAshbyJobEntries(allEntries, filterOptions);

					for (const entry of matchedEntries) {
						returnData.push({
							json: (simplify ? entry.normalized : entry.raw) as unknown as IDataObject,
							pairedItem: { item: i },
						});
					}
				} else if (resource === 'job' && operation === 'get') {
					const trimmedBoard = jobBoardName.trim();
					const jobId = (this.getNodeParameter('jobId', i) as string).trim();
					if (!jobId) {
						throw new NodeOperationError(this.getNode(), 'Job ID is required', {
							itemIndex: i,
						});
					}

					const rawJobs = await fetchAshbyBoardJobs(this, trimmedBoard, includeCompensation, i);
					const match = rawJobs.find((job) => String(job.id) === jobId);

					if (!match) {
						throw new NodeOperationError(
							this.getNode(),
							`Job with ID "${jobId}" was not found on Ashby board "${trimmedBoard}"`,
							{ itemIndex: i },
						);
					}

					const output = simplify ? normalizeAshbyJob(match, trimmedBoard) : match;
					returnData.push({
						json: output as unknown as IDataObject,
						pairedItem: { item: i },
					});
				} else {
					throw new NodeOperationError(
						this.getNode(),
						`Unsupported resource/operation: ${resource}/${operation}`,
						{ itemIndex: i },
					);
				}
			} catch (error) {
				if (this.continueOnFail()) {
					const message = error instanceof Error ? error.message : String(error);
					returnData.push({
						json: { error: message },
						pairedItem: { item: i },
					});
					continue;
				}
				rethrowNodeError(this.getNode(), error, i);
			}
		}

		return [returnData];
	}
}
