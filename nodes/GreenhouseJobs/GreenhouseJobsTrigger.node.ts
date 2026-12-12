import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { diffNewJobs, filterJobs } from '../shared/filters';
import type { NormalizedJob } from '../shared/types';
import {
	buildGreenhouseUrl,
	normalizeGreenhouseJob,
	toDataObject,
	toGreenhouseError,
	type GreenhouseJob,
	type GreenhouseJobsResponse,
} from './helpers';

export class GreenhouseJobsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Greenhouse Jobs Trigger',
		name: 'greenhouseJobsTrigger',
		icon: { light: 'file:greenhouse.svg', dark: 'file:greenhouse.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["boardToken"]}}',
		description: 'Polls a public Greenhouse job board and emits newly posted jobs',
		defaults: {
			name: 'Greenhouse Jobs Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		polling: true,
		credentials: [],
		properties: [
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
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description:
					'Whether to return a simplified normalized job schema instead of the raw Greenhouse response',
			},
			{
				displayName: 'Keyword',
				name: 'keyword',
				type: 'string',
				default: '',
				placeholder: 'Staff',
				description: 'Optional case-insensitive keyword to match against title, description, department, or location',
			},
			{
				displayName: 'Location',
				name: 'location',
				type: 'string',
				default: '',
				placeholder: 'Berlin',
				description: 'Optional case-insensitive substring filter on job location',
			},
			{
				displayName: 'Department',
				name: 'department',
				type: 'string',
				default: '',
				placeholder: 'Engineering',
				description: 'Optional case-insensitive substring filter on department name',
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
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const boardToken = (this.getNodeParameter('boardToken') as string).trim();
		const simplify = this.getNodeParameter('simplify', true) as boolean;
		const keyword = this.getNodeParameter('keyword', '') as string;
		const location = this.getNodeParameter('location', '') as string;
		const department = this.getNodeParameter('department', '') as string;
		const limit = this.getNodeParameter('limit', 0) as number;

		if (!boardToken) {
			throw new NodeOperationError(this.getNode(), 'Board Token is required.');
		}

		let response: GreenhouseJobsResponse;
		try {
			response = (await this.helpers.httpRequest({
				method: 'GET',
				url: buildGreenhouseUrl(boardToken, '/jobs'),
				qs: { content: 'true' },
				json: true,
			})) as GreenhouseJobsResponse;
		} catch (error) {
			throw toGreenhouseError(this.getNode(), error, { boardToken });
		}

		const rawJobs = Array.isArray(response?.jobs) ? response.jobs : [];
		const rawByNormalized = new WeakMap<NormalizedJob, GreenhouseJob>();
		const normalizedJobs = rawJobs.map((rawJob) => {
			const normalized = normalizeGreenhouseJob(rawJob, boardToken);
			rawByNormalized.set(normalized, rawJob);
			return normalized;
		});

		const matchingJobs = filterJobs(
			normalizedJobs,
			{ keyword, location, department },
			(job) => rawByNormalized.get(job)?.content,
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

		const { newJobs, updatedSeenIds } = diffNewJobs(matchingJobs, seenIds);
		staticData.seenIds = updatedSeenIds;

		return toOutput(applyLimit(newJobs));
	}
}
