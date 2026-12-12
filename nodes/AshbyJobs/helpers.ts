import type {
	IDataObject,
	IExecuteFunctions,
	IPollFunctions,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { filterJobs } from '../shared/filters';
import type { JobFilterOptions, NormalizedJob } from '../shared/types';

export const ASHBY_API_BASE_URL = 'https://api.ashbyhq.com/posting-api/job-board';

export interface AshbyCompensation {
	compensationTierSummary?: string | null;
	scrapeableCompensationSalarySummary?: string | null;
	summaryComponents?: unknown[];
	compensationTiers?: unknown[];
	[key: string]: unknown;
}

export interface AshbyJob {
	id: string;
	title?: string | null;
	location?: string | null;
	secondaryLocations?: Array<{ location?: string; [key: string]: unknown }>;
	isRemote?: boolean | null;
	department?: string | null;
	team?: string | null;
	employmentType?: string | null;
	workplaceType?: string | null;
	compensation?: AshbyCompensation | null;
	jobUrl?: string | null;
	applyUrl?: string | null;
	publishedAt?: string | null;
	descriptionHtml?: string | null;
	descriptionPlain?: string | null;
	[key: string]: unknown;
}

export interface AshbyBoardResponse {
	apiVersion?: string;
	jobs?: AshbyJob[];
	[key: string]: unknown;
}

export interface AshbyJobEntry {
	id: string;
	normalized: NormalizedJob;
	raw: AshbyJob;
}

export function buildAshbyBoardUrl(jobBoardName: string): string {
	return `${ASHBY_API_BASE_URL}/${encodeURIComponent(jobBoardName.trim())}`;
}

export function extractAshbyCompensation(job: AshbyJob): string | null {
	const summary =
		job.compensation?.compensationTierSummary ??
		job.compensation?.scrapeableCompensationSalarySummary ??
		null;

	if (typeof summary !== 'string') {
		return null;
	}

	const trimmed = summary.trim();
	return trimmed.length > 0 ? trimmed : null;
}

export function normalizeAshbyJob(job: AshbyJob, jobBoardName: string): NormalizedJob {
	return {
		source: 'ashby',
		board: jobBoardName,
		id: String(job.id),
		title: job.title ?? '',
		location: job.location ?? '',
		isRemote: Boolean(job.isRemote),
		department: job.department ?? job.team ?? '',
		compensation: extractAshbyCompensation(job),
		url: job.jobUrl ?? job.applyUrl ?? '',
		publishedAt: job.publishedAt ?? null,
	};
}

export function getAshbyJobSearchText(job: AshbyJob): string {
	return [job.descriptionPlain ?? '', job.descriptionHtml ?? ''].filter(Boolean).join(' ');
}

export function filterAshbyJobs(
	rawJobs: readonly AshbyJob[],
	jobBoardName: string,
	options: JobFilterOptions = {},
): AshbyJobEntry[] {
	const entriesByNormalized = new Map<NormalizedJob, AshbyJobEntry>();
	const normalizedJobs: NormalizedJob[] = [];

	for (const raw of rawJobs) {
		const normalized = normalizeAshbyJob(raw, jobBoardName);
		const entry: AshbyJobEntry = {
			id: normalized.id,
			normalized,
			raw,
		};
		entriesByNormalized.set(normalized, entry);
		normalizedJobs.push(normalized);
	}

	const filtered = filterJobs(normalizedJobs, options, (job) => {
		const entry = entriesByNormalized.get(job);
		return entry ? getAshbyJobSearchText(entry.raw) : '';
	});

	return filtered
		.map((job) => entriesByNormalized.get(job))
		.filter((entry): entry is AshbyJobEntry => entry !== undefined);
}

export function extractFilterOptions(filters: IDataObject | undefined): JobFilterOptions {
	if (!filters) {
		return {};
	}

	return {
		keyword: typeof filters.keyword === 'string' ? filters.keyword : undefined,
		location: typeof filters.location === 'string' ? filters.location : undefined,
		department: typeof filters.department === 'string' ? filters.department : undefined,
		remoteOnly: filters.remoteOnly === true,
		limit: typeof filters.limit === 'number' ? filters.limit : undefined,
	};
}

export function getHttpStatusCode(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') {
		return undefined;
	}

	const err = error as Record<string, unknown>;
	const response = err.response as Record<string, unknown> | undefined;
	const candidates = [
		err.statusCode,
		err.httpCode,
		err.status,
		response?.status,
		response?.statusCode,
	];

	for (const candidate of candidates) {
		const parsed = Number(candidate);
		if (Number.isFinite(parsed) && parsed > 0) {
			return parsed;
		}
	}

	return undefined;
}

export function rethrowNodeError(node: INode, error: unknown, itemIndex?: number): never {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) {
		throw error;
	}

	throw new NodeApiError(node, error as JsonObject, { itemIndex });
}

export function throwAshbyApiError(
	node: INode,
	error: unknown,
	jobBoardName: string,
	itemIndex?: number,
): never {
	const statusCode = getHttpStatusCode(error);

	if (statusCode === 404) {
		throw new NodeApiError(node, error as JsonObject, {
			message: `Ashby job board "${jobBoardName}" was not found (HTTP 404)`,
			description:
				'Check that the Job Board Name matches a valid public Ashby board slug (e.g. "n8n", "linear", "notion").',
			httpCode: '404',
			itemIndex,
		});
	}

	if (error instanceof NodeApiError || error instanceof NodeOperationError) {
		throw error;
	}

	throw new NodeApiError(node, error as JsonObject, { itemIndex });
}

export async function fetchAshbyBoardJobs(
	context: IExecuteFunctions | IPollFunctions,
	jobBoardName: string,
	includeCompensation: boolean,
	itemIndex?: number,
): Promise<AshbyJob[]> {
	const trimmedBoard = jobBoardName.trim();
	if (!trimmedBoard) {
		throw new NodeOperationError(context.getNode(), 'Job Board Name is required', {
			itemIndex,
		});
	}

	try {
		const response = (await context.helpers.httpRequest({
			method: 'GET',
			url: buildAshbyBoardUrl(trimmedBoard),
			qs: {
				includeCompensation,
			},
			json: true,
		})) as AshbyBoardResponse | undefined;

		return Array.isArray(response?.jobs) ? response.jobs : [];
	} catch (error) {
		throwAshbyApiError(context.getNode(), error, trimmedBoard, itemIndex);
	}
}
