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
	extractIgnoreBoardErrors,
	fetchAshbyBoardsJobs,
	filterAshbyJobEntries,
} from './helpers';

export class AshbyJobsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Ashby Jobs Trigger',
		name: 'ashbyJobsTrigger',
		icon: { light: 'file:ashby.svg', dark: 'file:ashby.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["jobBoardName"]}}',
		description: 'Starts the workflow when new jobs are posted to one or more Ashby job boards',
		defaults: {
			name: 'Ashby Jobs Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [],
		properties: [
			{
				displayName: 'Job Board Name(s)',
				name: 'jobBoardName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'e.g. n8n, black-forest-labs, langdock, clickhouse, DeepL',
				description:
					'Single Ashby board slug or comma-separated list of board slugs from https://jobs.ashbyhq.com/{jobBoardName} (case-sensitive, e.g. DeepL)',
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
							'Whether to skip failing or 404 boards in a multi-board batch instead of failing the poll (defaults to true when multiple boards are provided)',
					},
					{
						displayName: 'Keywords',
						name: 'keyword',
						type: 'string',
						default: '',
						placeholder: 'e.g. Staff, Principal, Platform, SRE',
						description:
							'Comma-separated keywords (case-insensitive OR match against job title, department, location, and description)',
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

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const rawBoardNames = this.getNodeParameter('jobBoardName') as string;
		const options = this.getNodeParameter('options', {}) as { includeCompensation?: boolean };
		const includeCompensation =
			options.includeCompensation ?? (this.getNodeParameter('includeCompensation', true) as boolean);
		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const rawFilters = this.getNodeParameter('filters', {}) as IDataObject;
		const filterOptions = {
			...extractFilterOptions(rawFilters),
			searchDescriptions: rawFilters.searchDescriptions === true,
		};
		const ignoreBoardErrors = extractIgnoreBoardErrors(rawFilters);
		const { limit, ...matchFilters } = filterOptions;

		const allEntries = await fetchAshbyBoardsJobs(
			this,
			rawBoardNames,
			includeCompensation,
			ignoreBoardErrors,
		);
		const matchedEntries = filterAshbyJobEntries(allEntries, matchFilters);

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

		const { newJobs, updatedSeenIds } = diffNewJobs(
			matchedEntries,
			existingSeenIds,
			undefined,
			(entry) => `${entry.board}:${entry.id}`,
		);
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
