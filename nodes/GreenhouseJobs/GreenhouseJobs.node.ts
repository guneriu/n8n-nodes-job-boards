import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { filterJobs } from '../shared/filters';
import type { NormalizedJob } from '../shared/types';
import {
	buildGreenhouseUrl,
	normalizeGreenhouseJob,
	toDataObject,
	toGreenhouseError,
	type GreenhouseDepartmentsResponse,
	type GreenhouseJob,
	type GreenhouseJobsResponse,
	type GreenhouseOfficesResponse,
} from './helpers';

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
						description: 'Search and retrieve many job postings from a board',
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
				displayName: 'Board Token',
				name: 'boardToken',
				// eslint-disable-next-line n8n-nodes-base/node-param-type-options-password-missing
				type: 'string',
				required: true,
				default: '',
				placeholder: 'grafanalabs',
				description:
					'Public Greenhouse board token (the slug in https://boards.greenhouse.io/{boardToken})',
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
				displayName: 'Include Content',
				name: 'includeContent',
				type: 'boolean',
				default: true,
				description:
					'Whether to include full HTML job descriptions from Greenhouse (also enables keyword matching on job descriptions)',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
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
				displayName: 'Keyword',
				name: 'keyword',
				type: 'string',
				default: '',
				placeholder: 'Staff',
				description: 'Optional case-insensitive keyword to match against title, description, department, or location',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Location',
				name: 'location',
				type: 'string',
				default: '',
				placeholder: 'Berlin',
				description: 'Optional case-insensitive substring filter on job location',
				displayOptions: {
					show: {
						resource: ['job'],
						operation: ['getAll'],
					},
				},
			},
			{
				displayName: 'Department',
				name: 'department',
				type: 'string',
				default: '',
				placeholder: 'Engineering',
				description: 'Optional case-insensitive substring filter on department name',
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
					},
				},
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
			const resource = this.getNodeParameter('resource', itemIndex) as string;
			const operation = this.getNodeParameter('operation', itemIndex) as string;
			const boardToken = (this.getNodeParameter('boardToken', itemIndex) as string).trim();
			let jobIdForError: string | undefined;

			try {
				if (!boardToken) {
					throw new NodeOperationError(this.getNode(), 'Board Token is required.', {
						itemIndex,
					});
				}

				if (resource === 'job' && operation === 'getAll') {
					const includeContent = this.getNodeParameter('includeContent', itemIndex, true) as boolean;
					const simplify = this.getNodeParameter('simplify', itemIndex, true) as boolean;
					const keyword = this.getNodeParameter('keyword', itemIndex, '') as string;
					const location = this.getNodeParameter('location', itemIndex, '') as string;
					const department = this.getNodeParameter('department', itemIndex, '') as string;
					const limit = this.getNodeParameter('limit', itemIndex, 0) as number;

					const response = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(boardToken, '/jobs'),
						qs: includeContent ? { content: 'true' } : {},
						json: true,
					})) as GreenhouseJobsResponse;

					const rawJobs = Array.isArray(response?.jobs) ? response.jobs : [];
					const rawByNormalized = new WeakMap<NormalizedJob, GreenhouseJob>();
					const normalizedJobs = rawJobs.map((rawJob) => {
						const normalized = normalizeGreenhouseJob(rawJob, boardToken);
						rawByNormalized.set(normalized, rawJob);
						return normalized;
					});

					const filteredJobs = filterJobs(
						normalizedJobs,
						{ keyword, location, department, limit },
						(job) => rawByNormalized.get(job)?.content,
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
						url: buildGreenhouseUrl(boardToken, `/jobs/${encodeURIComponent(jobId)}`),
						json: true,
					})) as GreenhouseJob;

					const payload: IDataObject = simplify
						? toDataObject(normalizeGreenhouseJob(rawJob, boardToken))
						: toDataObject(rawJob);

					returnData.push({
						json: payload,
						pairedItem: { item: itemIndex },
					});
				} else if (resource === 'board' && operation === 'getDepartments') {
					const response = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(boardToken, '/departments'),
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
					const response = (await this.helpers.httpRequest({
						method: 'GET',
						url: buildGreenhouseUrl(boardToken, '/offices'),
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
					boardToken,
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
