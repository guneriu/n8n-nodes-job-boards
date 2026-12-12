import { describe, expect, it } from 'vitest';
import { diffNewJobs, filterJobs } from '../nodes/shared/filters';
import type { FilterableJob } from '../nodes/shared/types';

const sampleJobs: FilterableJob[] = [
	{
		id: '1',
		title: 'Staff Platform Engineer, Agentic Engineering',
		location: 'Berlin, Germany (Remote)',
		isRemote: true,
		department: 'Engineering',
		content: 'Build distributed TypeScript workflows and AI agent tooling.',
	},
	{
		id: '2',
		title: 'Senior Product Designer',
		location: 'New York, NY',
		isRemote: false,
		department: 'Design',
		content: 'Own the core design system and workflow builder UX.',
	},
	{
		id: '3',
		title: 'Backend Engineer',
		location: 'Remote - Europe',
		isRemote: true,
		department: 'Core Engineering',
		content: 'Work on Go microservices and observability pipelines.',
	},
	{
		id: '4',
		title: 'Account Executive',
		location: 'London, UK',
		isRemote: false,
		department: 'Sales',
		content: 'Partner with enterprise engineering leaders.',
	},
];

describe('filterJobs', () => {
	it('returns all jobs when no filters are provided', () => {
		expect(filterJobs(sampleJobs)).toHaveLength(4);
		expect(filterJobs(sampleJobs, {})).toHaveLength(4);
	});

	it('filters by keyword case-insensitively across title, content, department, and location', () => {
		expect(filterJobs(sampleJobs, { keyword: 'AGENTIC' }).map((j) => j.id)).toEqual(['1']);
		expect(filterJobs(sampleJobs, { keyword: 'observability' }).map((j) => j.id)).toEqual(['3']);
		expect(filterJobs(sampleJobs, { keyword: 'design' }).map((j) => j.id)).toEqual(['2']);
		expect(filterJobs(sampleJobs, { keyword: 'london' }).map((j) => j.id)).toEqual(['4']);
	});

	it('includes extra searchable text when getExtraSearchText is provided', () => {
		const result = filterJobs(sampleJobs, { keyword: 'rust' }, (job) =>
			job.id === '3' ? 'Bonus experience with Rust and Kubernetes' : '',
		);
		expect(result.map((j) => j.id)).toEqual(['3']);
	});

	it('filters by location substring case-insensitively', () => {
		expect(filterJobs(sampleJobs, { location: 'berlin' }).map((j) => j.id)).toEqual(['1']);
		expect(filterJobs(sampleJobs, { location: 'REMOTE' }).map((j) => j.id)).toEqual(['1', '3']);
	});

	it('filters by department case-insensitively', () => {
		expect(filterJobs(sampleJobs, { department: 'engineering' }).map((j) => j.id)).toEqual([
			'1',
			'3',
		]);
		expect(filterJobs(sampleJobs, { department: 'SALES' }).map((j) => j.id)).toEqual(['4']);
	});

	it('filters by remoteOnly', () => {
		expect(filterJobs(sampleJobs, { remoteOnly: true }).map((j) => j.id)).toEqual(['1', '3']);
		expect(filterJobs(sampleJobs, { remoteOnly: false })).toHaveLength(4);
	});

	it('applies limit after filtering', () => {
		expect(filterJobs(sampleJobs, { remoteOnly: true, limit: 1 }).map((j) => j.id)).toEqual(['1']);
		expect(filterJobs(sampleJobs, { limit: 2 }).map((j) => j.id)).toEqual(['1', '2']);
		expect(filterJobs(sampleJobs, { limit: 0 })).toHaveLength(4);
	});

	it('ignores whitespace-only filter strings', () => {
		expect(
			filterJobs(sampleJobs, { keyword: '   ', location: ' ', department: '\t' }),
		).toHaveLength(4);
	});

	it('combines multiple filters with AND semantics', () => {
		const result = filterJobs(sampleJobs, {
			keyword: 'engineer',
			department: 'engineering',
			location: 'europe',
			remoteOnly: true,
		});
		expect(result.map((j) => j.id)).toEqual(['3']);
	});
});

describe('diffNewJobs', () => {
	it('treats all jobs as new on initial poll with empty seenIds', () => {
		const { newJobs, updatedSeenIds } = diffNewJobs(sampleJobs.slice(0, 2), []);
		expect(newJobs.map((j) => j.id)).toEqual(['1', '2']);
		expect(updatedSeenIds).toEqual(['1', '2']);
	});

	it('returns only unseen jobs on subsequent polls', () => {
		const { newJobs, updatedSeenIds } = diffNewJobs(sampleJobs.slice(0, 3), ['1', '2']);
		expect(newJobs.map((j) => j.id)).toEqual(['3']);
		expect(updatedSeenIds).toEqual(['1', '2', '3']);
	});

	it('returns empty newJobs when all jobs have already been seen', () => {
		const { newJobs, updatedSeenIds } = diffNewJobs(sampleJobs.slice(0, 2), ['1', '2', '99']);
		expect(newJobs).toEqual([]);
		expect(updatedSeenIds).toEqual(['99', '1', '2']);
	});

	it('deduplicates duplicate job IDs within a single poll batch', () => {
		const duplicated = [sampleJobs[0], sampleJobs[0], sampleJobs[1]];
		const { newJobs, updatedSeenIds } = diffNewJobs(duplicated, []);
		expect(newJobs.map((j) => j.id)).toEqual(['1', '2']);
		expect(updatedSeenIds).toEqual(['1', '2']);
	});

	it('caps updatedSeenIds at maxSeenIds while keeping currently active job IDs', () => {
		const activeJobs = [
			{ id: 'active-1', title: 'Job 1' },
			{ id: 'active-2', title: 'Job 2' },
		];
		const oldSeenIds = ['old-1', 'old-2', 'old-3', 'active-1'];

		const { newJobs, updatedSeenIds } = diffNewJobs(activeJobs, oldSeenIds, 3);
		expect(newJobs.map((j) => j.id)).toEqual(['active-2']);
		expect(updatedSeenIds).toEqual(['old-3', 'active-1', 'active-2']);
	});
});
