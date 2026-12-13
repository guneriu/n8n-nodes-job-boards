import type {
	IDataObject,
	IExecuteFunctions,
	IPollFunctions,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { filterJobs, parseBoardList } from '../shared/filters';
import type { JobFilterOptions, NormalizedJob } from '../shared/types';

export const ASHBY_API_BASE_URL = 'https://api.ashbyhq.com/posting-api/job-board';

export interface AshbyCompensation {
	compensationTierSummary?: string | null;
	scrapeableCompensationSalarySummary?: string | null;
	summaryComponents?: unknown[];
	compensationTiers?: unknown[];
	[key: string]: unknown;
}

export interface AshbySecondaryLocation {
	location?: string | null;
	locationName?: string | null;
	[key: string]: unknown;
}

export interface AshbyJob {
	id: string;
	title?: string | null;
	location?: string | null;
	secondaryLocations?: AshbySecondaryLocation[] | null;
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
	board: string;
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

export function getAshbyJobExtraLocations(job: AshbyJob): string[] {
	if (!Array.isArray(job.secondaryLocations)) {
		return [];
	}

	const locations: string[] = [];
	for (const secondary of job.secondaryLocations) {
		if (!secondary || typeof secondary !== 'object') {
			continue;
		}
		if (typeof secondary.location === 'string' && secondary.location.trim().length > 0) {
			locations.push(secondary.location.trim());
		}
		if (typeof secondary.locationName === 'string' && secondary.locationName.trim().length > 0) {
			locations.push(secondary.locationName.trim());
		}
	}

	return locations;
}

export function filterAshbyJobEntries(
	entries: readonly AshbyJobEntry[],
	options: JobFilterOptions = {},
): AshbyJobEntry[] {
	const entriesByNormalized = new Map<NormalizedJob, AshbyJobEntry>();
	const normalizedJobs: NormalizedJob[] = [];

	for (const entry of entries) {
		entriesByNormalized.set(entry.normalized, entry);
		normalizedJobs.push(entry.normalized);
	}

	const filtered = filterJobs(
		normalizedJobs,
		options,
		(job) => {
			const entry = entriesByNormalized.get(job);
			return entry ? getAshbyJobSearchText(entry.raw) : '';
		},
		(job) => {
			const entry = entriesByNormalized.get(job);
			return entry ? getAshbyJobExtraLocations(entry.raw) : [];
		},
	);

	return filtered
		.map((job) => entriesByNormalized.get(job))
		.filter((entry): entry is AshbyJobEntry => entry !== undefined);
}

export function filterAshbyJobs(
	rawJobs: readonly AshbyJob[],
	jobBoardName: string,
	options: JobFilterOptions = {},
): AshbyJobEntry[] {
	const entries: AshbyJobEntry[] = rawJobs.map((raw) => {
		const normalized = normalizeAshbyJob(raw, jobBoardName);
		return {
			id: normalized.id,
			board: jobBoardName,
			normalized,
			raw,
		};
	});

	return filterAshbyJobEntries(entries, options);
}

export function extractFilterOptions(filters: IDataObject | undefined): JobFilterOptions {
	if (!filters) {
		return {};
	}

	return {
		keyword: typeof filters.keyword === 'string' ? filters.keyword : undefined,
		excludeKeywords:
			typeof filters.excludeKeywords === 'string' ? filters.excludeKeywords : undefined,
		location: typeof filters.location === 'string' ? filters.location : undefined,
		department: typeof filters.department === 'string' ? filters.department : undefined,
		remoteOnly: filters.remoteOnly === true,
		searchDescriptions: filters.searchDescriptions === true,
		limit: typeof filters.limit === 'number' ? filters.limit : undefined,
	};
}

export function extractIgnoreBoardErrors(filters: IDataObject | undefined): boolean | undefined {
	if (!filters || typeof filters.ignoreBoardErrors !== 'boolean') {
		return undefined;
	}

	return filters.ignoreBoardErrors;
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
			message: `Ashby job board "${jobBoardName}" was not found (HTTP 404). This company may use another ATS (e.g. Greenhouse) or a different slug — do not retry the same slug.`,
			description:
				'Check that the Job Board Name matches a valid public Ashby board slug (e.g. "n8n", "linear", "notion", "DeepL"), or try another ATS provider such as Greenhouse.',
			httpCode: '404',
			itemIndex,
		});
	}

	rethrowNodeError(node, error, itemIndex);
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

export async function fetchAshbyBoardsJobs(
	context: IExecuteFunctions | IPollFunctions,
	rawBoardNames: string,
	includeCompensation: boolean,
	ignoreBoardErrorsOverride?: boolean,
	itemIndex?: number,
): Promise<AshbyJobEntry[]> {
	const boards = parseBoardList(rawBoardNames, { caseSensitive: true });
	if (boards.length === 0) {
		throw new NodeOperationError(context.getNode(), 'Job Board Name(s) is required', {
			itemIndex,
		});
	}

	const ignoreBoardErrors = ignoreBoardErrorsOverride ?? boards.length > 1;
	const entries: AshbyJobEntry[] = [];

	for (const board of boards) {
		try {
			const rawJobs = await fetchAshbyBoardJobs(context, board, includeCompensation, itemIndex);
			for (const raw of rawJobs) {
				const normalized = normalizeAshbyJob(raw, board);
				entries.push({
					id: normalized.id,
					board,
					normalized,
					raw,
				});
			}
		} catch (error) {
			if (ignoreBoardErrors) {
				continue;
			}
			rethrowNodeError(context.getNode(), error, itemIndex);
		}
	}

	return entries;
}
