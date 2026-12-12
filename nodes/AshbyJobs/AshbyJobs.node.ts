import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import {
	extractFilterOptions,
	fetchAshbyBoardJobs,
	filterAshbyJobs,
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
		description: 'Fetch and search public job postings from Ashby job boards',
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
						description: 'Search or get many job postings from an Ashby board',
						action: 'Get many jobs',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Job Board Name',
				name: 'jobBoardName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. n8n',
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
				displayName: 'Include Compensation',
				name: 'includeCompensation',
				type: 'boolean',
				default: true,
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll', 'get'],
					},
				},
				description: 'Whether to include compensation details in the Ashby API response',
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
						displayName: 'Department',
						name: 'department',
						type: 'string',
						default: '',
						description: 'Filter jobs whose department or team contains this text',
					},
					{
						displayName: 'Keyword',
						name: 'keyword',
						type: 'string',
						default: '',
						description:
							'Case-insensitive keyword matched against job title, department, location, and description',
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
					},
					{
						displayName: 'Location',
						name: 'location',
						type: 'string',
						default: '',
						description: 'Filter jobs whose location contains this text',
					},
					{
						displayName: 'Remote Only',
						name: 'remoteOnly',
						type: 'boolean',
						default: false,
						description: 'Whether to return only remote jobs',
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
				const jobBoardName = (this.getNodeParameter('jobBoardName', i) as string).trim();
				const includeCompensation = this.getNodeParameter('includeCompensation', i, true) as boolean;
				const simplify = this.getNodeParameter('simplify', i, true) as boolean;

				if (resource === 'job' && operation === 'getAll') {
					const rawFilters = this.getNodeParameter('filters', i, {}) as IDataObject;
					const filterOptions = extractFilterOptions(rawFilters);
					const rawJobs = await fetchAshbyBoardJobs(this, jobBoardName, includeCompensation, i);
					const matchedEntries = filterAshbyJobs(rawJobs, jobBoardName, filterOptions);

					for (const entry of matchedEntries) {
						returnData.push({
							json: (simplify ? entry.normalized : entry.raw) as unknown as IDataObject,
							pairedItem: { item: i },
						});
					}
				} else if (resource === 'job' && operation === 'get') {
					const jobId = (this.getNodeParameter('jobId', i) as string).trim();
					if (!jobId) {
						throw new NodeOperationError(this.getNode(), 'Job ID is required', {
							itemIndex: i,
						});
					}

					const rawJobs = await fetchAshbyBoardJobs(this, jobBoardName, includeCompensation, i);
					const match = rawJobs.find((job) => String(job.id) === jobId);

					if (!match) {
						throw new NodeOperationError(
							this.getNode(),
							`Job with ID "${jobId}" was not found on Ashby board "${jobBoardName}"`,
							{ itemIndex: i },
						);
					}

					const output = simplify ? normalizeAshbyJob(match, jobBoardName) : match;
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
