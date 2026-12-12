import type { DiffNewJobsResult, FilterableJob, JobFilterOptions } from './types';

export const DEFAULT_MAX_SEEN_IDS = 5000;

/**
 * Filters job items client-side by keyword, location, department, remote status, and limit.
 * Optional `getExtraSearchText` allows callers to include raw fields (e.g. HTML/plain descriptions)
 * in the case-insensitive keyword match without mutating normalized job objects.
 */
export function filterJobs<T extends FilterableJob>(
	jobs: readonly T[],
	options: JobFilterOptions = {},
	getExtraSearchText?: (job: T) => string | undefined | null,
): T[] {
	const keyword = options.keyword?.trim().toLowerCase() ?? '';
	const location = options.location?.trim().toLowerCase() ?? '';
	const department = options.department?.trim().toLowerCase() ?? '';
	const remoteOnly = options.remoteOnly === true;
	const limit =
		typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
			? Math.floor(options.limit)
			: undefined;

	const filtered = jobs.filter((job) => {
		if (remoteOnly && job.isRemote !== true) {
			return false;
		}

		if (location) {
			const jobLocation = (job.location ?? '').toLowerCase();
			if (!jobLocation.includes(location)) {
				return false;
			}
		}

		if (department) {
			const jobDepartment = (job.department ?? '').toLowerCase();
			if (!jobDepartment.includes(department)) {
				return false;
			}
		}

		if (keyword) {
			const haystack = [
				job.title,
				job.content ?? '',
				job.department ?? '',
				job.location ?? '',
				getExtraSearchText ? (getExtraSearchText(job) ?? '') : '',
			]
				.join(' ')
				.toLowerCase();

			if (!haystack.includes(keyword)) {
				return false;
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
 */
export function diffNewJobs<T extends { id: string }>(
	jobs: readonly T[],
	seenIds: readonly string[] = [],
	maxSeenIds: number = DEFAULT_MAX_SEEN_IDS,
): DiffNewJobsResult<T> {
	const cap = Math.max(1, Math.floor(maxSeenIds));
	const seenSet = new Set(seenIds.map((id) => String(id)));
	const currentBatchIds = new Set<string>();
	const newJobs: T[] = [];

	for (const job of jobs) {
		const id = String(job.id);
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
