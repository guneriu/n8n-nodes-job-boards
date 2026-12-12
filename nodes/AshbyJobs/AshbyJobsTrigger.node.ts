import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { diffNewJobs } from '../shared/filters';
import {
	extractFilterOptions,
	fetchAshbyBoardJobs,
	filterAshbyJobs,
} from './helpers';

export class AshbyJobsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Ashby Jobs Trigger',
		name: 'ashbyJobsTrigger',
		icon: { light: 'file:ashby.svg', dark: 'file:ashby.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["jobBoardName"]}}',
		description: 'Starts the workflow when new jobs are posted to an Ashby job board',
		defaults: {
			name: 'Ashby Jobs Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [],
		properties: [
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
				displayName: 'Include Compensation',
				name: 'includeCompensation',
				type: 'boolean',
				default: true,
				description: 'Whether to include compensation details in the Ashby API response',
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified normalized job object instead of the raw Ashby API payload',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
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

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const jobBoardName = (this.getNodeParameter('jobBoardName') as string).trim();
		const includeCompensation = this.getNodeParameter('includeCompensation', true) as boolean;
		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const rawFilters = this.getNodeParameter('filters', {}) as IDataObject;
		const filterOptions = extractFilterOptions(rawFilters);
		const { limit, ...matchFilters } = filterOptions;

		const rawJobs = await fetchAshbyBoardJobs(this, jobBoardName, includeCompensation);
		const matchedEntries = filterAshbyJobs(rawJobs, jobBoardName, matchFilters);

		const normalizedLimit =
			typeof limit === 'number' && Number.isFinite(limit) && limit > 0
				? Math.floor(limit)
				: undefined;

		if (this.getMode() === 'manual') {
			const limited =
				normalizedLimit !== undefined ? matchedEntries.slice(0, normalizedLimit) : matchedEntries;
			if (limited.length === 0) {
				return null;
			}
			const payload = limited.map(
				(entry) => (simplify ? entry.normalized : entry.raw) as unknown as IDataObject,
			);
			return [this.helpers.returnJsonArray(payload)];
		}

		const staticData = this.getWorkflowStaticData('node') as { seenIds?: string[] };
		const existingSeenIds = Array.isArray(staticData.seenIds)
			? staticData.seenIds.map((id) => String(id))
			: [];

		const { newJobs, updatedSeenIds } = diffNewJobs(matchedEntries, existingSeenIds);
		staticData.seenIds = updatedSeenIds;

		if (newJobs.length === 0) {
			return null;
		}

		const limitedNew =
			normalizedLimit !== undefined ? newJobs.slice(0, normalizedLimit) : newJobs;
		const payload = limitedNew.map(
			(entry) => (simplify ? entry.normalized : entry.raw) as unknown as IDataObject,
		);

		return [this.helpers.returnJsonArray(payload)];
	}
}
