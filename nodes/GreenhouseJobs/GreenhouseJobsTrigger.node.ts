import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { diffNewJobs, filterJobs, parseBoardList } from '../shared/filters';
import type { NormalizedJob } from '../shared/types';
import {
	buildGreenhouseUrl,
	getGreenhouseOfficeLocations,
	normalizeGreenhouseJob,
	toDataObject,
	toGreenhouseError,
	type GreenhouseJob,
	type GreenhouseJobsResponse,
} from './helpers';

interface GreenhouseTriggerFilterParams {
	keyword?: string;
	excludeKeywords?: string;
	location?: string;
	department?: string;
	remoteOnly?: boolean;
	searchDescriptions?: boolean;
	limit?: number;
	ignoreBoardErrors?: boolean;
}

export class GreenhouseJobsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Greenhouse Jobs Trigger',
		name: 'greenhouseJobsTrigger',
		icon: { light: 'file:greenhouse.svg', dark: 'file:greenhouse.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["boardSlug"]}}',
		description: 'Polls one or more public Greenhouse job boards and emits newly posted jobs',
		defaults: {
			name: 'Greenhouse Jobs Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		polling: true,
		credentials: [],
		properties: [
			{
				displayName: 'Board Token(s)',
				name: 'boardSlug',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'grafanalabs, mozilla, elastic, nebius',
				description:
					'Single public Greenhouse board token or comma-separated list of board tokens (the slug in https://boards.greenhouse.io/{boardToken})',
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified normalized job schema instead of the raw Greenhouse response',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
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
							'Whether to skip failing or 404 boards in a multi-board batch instead of failing the poll (defaults to true for multiple boards and false for a single board when unset)',
					},
					{
						displayName: 'Keywords',
						name: 'keyword',
						type: 'string',
						default: '',
						placeholder: 'Staff, Principal, Platform, SRE',
						description:
							'Comma-separated case-insensitive OR keywords to match against job title, description, department, or location',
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
						description: 'Whether to emit only jobs detected as remote',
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
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const rawBoardToken = (
			(this.getNodeParameter('boardSlug', '') as string) ||
			(this.getNodeParameter('boardToken', '') as string)
		).trim();
		const boards = parseBoardList(rawBoardToken, { caseSensitive: false });
		if (boards.length === 0) {
			throw new NodeOperationError(this.getNode(), 'Board Token is required.');
		}

		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const filters = this.getNodeParameter('filters', {}) as GreenhouseTriggerFilterParams;

		const keyword = filters.keyword ?? (this.getNodeParameter('keyword', '') as string);
		const excludeKeywords = filters.excludeKeywords ?? '';
		const location = filters.location ?? (this.getNodeParameter('location', '') as string);
		const department = filters.department ?? (this.getNodeParameter('department', '') as string);
		const remoteOnly = filters.remoteOnly === true;
		const searchDescriptions = filters.searchDescriptions === true;
		const limit = filters.limit ?? (this.getNodeParameter('limit', 0) as number);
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
					qs: { content: 'true' },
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
				throw toGreenhouseError(this.getNode(), error, { boardToken: board });
			}
		}

		const matchingJobs = filterJobs(
			normalizedJobs,
			{ keyword, excludeKeywords, location, department, remoteOnly, searchDescriptions },
			(job) => rawByNormalized.get(job)?.content,
			(job) => getGreenhouseOfficeLocations(rawByNormalized.get(job)),
		);

		const applyLimit = (jobs: NormalizedJob[]): NormalizedJob[] =>
			typeof limit === 'number' && Number.isFinite(limit) && limit > 0
				? jobs.slice(0, Math.floor(limit))
				: jobs;

		const toOutput = (jobs: NormalizedJob[]): INodeExecutionData[][] | null => {
			if (jobs.length === 0) {
				return null;
			}
			const payload: IDataObject[] = jobs.map((job) =>
				simplify ? toDataObject(job) : toDataObject(rawByNormalized.get(job)),
			);
			return [this.helpers.returnJsonArray(payload)];
		};

		if (this.getMode() === 'manual') {
			return toOutput(applyLimit(matchingJobs));
		}

		const staticData = this.getWorkflowStaticData('node');
		const seenIds = Array.isArray(staticData.seenIds)
			? staticData.seenIds.map((id) => String(id))
			: [];

		const { newJobs, updatedSeenIds } = diffNewJobs(
			matchingJobs,
			seenIds,
			undefined,
			(job) => `${job.board}:${job.id}`,
		);
		staticData.seenIds = updatedSeenIds;

		return toOutput(applyLimit(newJobs));
	}
}
