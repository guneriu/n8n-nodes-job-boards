export type JobBoardSource = 'greenhouse' | 'ashby';

export interface NormalizedJob {
	source: JobBoardSource;
	board: string;
	id: string;
	title: string;
	location: string;
	isRemote: boolean;
	department: string;
	compensation: string | null;
	url: string;
	publishedAt: string | null;
}

export interface JobFilterOptions {
	keyword?: string;
	excludeKeywords?: string;
	searchDescriptions?: boolean;
	location?: string;
	department?: string;
	remoteOnly?: boolean;
	limit?: number;
}

export interface FilterableJob {
	id: string;
	title: string;
	location?: string | null;
	isRemote?: boolean;
	department?: string | null;
	content?: string | null;
}

export interface DiffNewJobsResult<T extends { id: string }> {
	newJobs: T[];
	updatedSeenIds: string[];
}
