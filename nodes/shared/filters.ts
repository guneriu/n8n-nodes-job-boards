import type { DiffNewJobsResult, FilterableJob, JobFilterOptions } from './types';

export const DEFAULT_MAX_SEEN_IDS = 5000;

export interface ParseBoardListOptions {
	caseSensitive?: boolean;
}

/**
 * Splits a comma-separated string into trimmed, non-empty terms.
 */
export function parseCsvTerms(value?: string): string[] {
	if (!value) {
		return [];
	}

	return value
		.split(',')
		.map((term) => term.trim())
		.filter((term) => term.length > 0);
}

/**
 * Splits a comma-separated list of board tokens/slugs into a deduplicated array.
 *
 * When `caseSensitive` is false (default, e.g. Greenhouse), deduplication is case-insensitive.
 * When `caseSensitive` is true (e.g. Ashby slugs like `DeepL`), exact casing is preserved.
 */
export function parseBoardList(input: string, options: ParseBoardListOptions = {}): string[] {
	const caseSensitive = options.caseSensitive === true;
	const seen = new Set<string>();
	const boards: string[] = [];

	for (const term of parseCsvTerms(input)) {
		const key = caseSensitive ? term : term.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		boards.push(term);
	}

	return boards;
}

/**
 * Filters job items client-side by comma-separated keywords (OR), excludeKeywords (NOT),
 * locations (OR), departments (OR), remote status, and limit.
 *
 * By default (`searchDescriptions` false/omitted), `keyword` matches `title`, `department`,
 * `location`, and `extraLocations` only. When `searchDescriptions` is `true`, `content` and
 * `extraSearchText` are also searched. `excludeKeywords` always matches `title`, `content`,
 * and `extraSearchText` regardless of `searchDescriptions`.
 *
 * Optional `getExtraSearchText` allows callers to include raw fields (e.g. HTML/plain descriptions)
 * in `excludeKeywords` matching (and `keyword` matching when `searchDescriptions` is `true`)
 * without mutating normalized job objects.
 * Optional `getExtraLocations` allows callers to include secondary locations (e.g. Ashby
 * `secondaryLocations` or Greenhouse `offices`) in location and keyword matching.
 */
export function filterJobs<T extends FilterableJob>(
	jobs: readonly T[],
	options: JobFilterOptions = {},
	getExtraSearchText?: (job: T) => string | undefined | null,
	getExtraLocations?: (job: T) => readonly (string | undefined | null)[] | undefined | null,
): T[] {
	const keywordTerms = parseCsvTerms(options.keyword).map((term) => term.toLowerCase());
	const excludeTerms = parseCsvTerms(options.excludeKeywords).map((term) => term.toLowerCase());
	const locationTerms = parseCsvTerms(options.location).map((term) => term.toLowerCase());
	const departmentTerms = parseCsvTerms(options.department).map((term) => term.toLowerCase());
	const remoteOnly = options.remoteOnly === true;
	const searchDescriptions = options.searchDescriptions === true;
	const parsedLimit = Number(options.limit);
	const limit =
		Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : undefined;

	const filtered = jobs.filter((job) => {
		if (remoteOnly && job.isRemote !== true) {
			return false;
		}

		const extraLocations = getExtraLocations
			? (getExtraLocations(job) ?? []).filter(
					(loc): loc is string => typeof loc === 'string' && loc.trim().length > 0,
				)
			: [];

		if (locationTerms.length > 0) {
			const allLocations = [job.location ?? '', ...extraLocations].map((loc) => loc.toLowerCase());
			const matchesLocation = locationTerms.some((term) =>
				allLocations.some((loc) => loc.includes(term)),
			);
			if (!matchesLocation) {
				return false;
			}
		}

		if (departmentTerms.length > 0) {
			const jobDepartment = (job.department ?? '').toLowerCase();
			if (!departmentTerms.some((term) => jobDepartment.includes(term))) {
				return false;
			}
		}

		const needsExcludeText = excludeTerms.length > 0;
		const needsKeywordText = keywordTerms.length > 0;
		if (needsExcludeText || needsKeywordText) {
			const needsExtraSearchText = needsExcludeText || (searchDescriptions && needsKeywordText);
			const extraSearchText =
				needsExtraSearchText && getExtraSearchText ? (getExtraSearchText(job) ?? '') : '';

			if (needsExcludeText) {
				const excludeHaystack = [job.title, job.content ?? '', extraSearchText]
					.join(' ')
					.toLowerCase();
				if (excludeTerms.some((term) => excludeHaystack.includes(term))) {
					return false;
				}
			}

			if (needsKeywordText) {
				const haystackParts = [
					job.title,
					job.department ?? '',
					job.location ?? '',
					...extraLocations,
				];
				if (searchDescriptions) {
					haystackParts.push(job.content ?? '', extraSearchText);
				}
				const haystack = haystackParts.join(' ').toLowerCase();

				if (!keywordTerms.some((term) => haystack.includes(term))) {
					return false;
				}
			}
		}

		return true;
	});

	return limit !== undefined ? filtered.slice(0, limit) : filtered;
}

/**
 * Computes newly seen jobs against persisted `seenIds` for polling triggers.
 *
 * Keeps all currently active job IDs at the tail of `updatedSeenIds` before capping
 * at `maxSeenIds` so long-lived open roles are never evicted and re-emitted.
 * Optional `getId` allows callers to supply a composite key such as `${job.board}:${job.id}`.
 */
export function diffNewJobs<T extends { id: string }>(
	jobs: readonly T[],
	seenIds: readonly string[] = [],
	maxSeenIds: number = DEFAULT_MAX_SEEN_IDS,
	getId?: (job: T) => string,
): DiffNewJobsResult<T> {
	const cap = Math.max(1, Math.floor(maxSeenIds));
	const resolveId = getId ?? ((job: T) => String(job.id));
	const seenSet = new Set(seenIds.map((id) => String(id)));
	const currentBatchIds = new Set<string>();
	const newJobs: T[] = [];

	for (const job of jobs) {
		const id = String(resolveId(job));
		if (currentBatchIds.has(id)) {
			continue;
		}
		currentBatchIds.add(id);

		if (!seenSet.has(id)) {
			newJobs.push(job);
		}
	}

	const inactivePreviouslySeen = seenIds
		.map((id) => String(id))
		.filter((id) => !currentBatchIds.has(id));

	const mergedSeenIds = [...inactivePreviouslySeen, ...currentBatchIds];
	const updatedSeenIds =
		mergedSeenIds.length > cap ? mergedSeenIds.slice(mergedSeenIds.length - cap) : mergedSeenIds;

	return {
		newJobs,
		updatedSeenIds,
	};
}
