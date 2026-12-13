import { describe, expect, it } from 'vitest';
import { diffNewJobs, filterJobs, parseBoardList, parseCsvTerms } from '../nodes/shared/filters';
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
		content: 'Partner with enterprise engineering leaders. Fluent C1 German required.',
	},
	{
		id: '5',
		title: 'Platform Engineering Intern',
		location: 'Berlin, Germany',
		isRemote: false,
		department: 'Engineering',
		content: 'Summer internship working on cloud infrastructure.',
	},
];

describe('parseCsvTerms', () => {
	it('returns empty array for undefined, empty, or comma/whitespace-only input', () => {
		expect(parseCsvTerms(undefined)).toEqual([]);
		expect(parseCsvTerms('')).toEqual([]);
		expect(parseCsvTerms('  , , \t , ')).toEqual([]);
	});

	it('splits by comma, trims whitespace, and strips empty entries', () => {
		expect(parseCsvTerms(' Staff, Principal , , SRE, ')).toEqual(['Staff', 'Principal', 'SRE']);
	});
});

describe('parseBoardList', () => {
	it('parses single and comma-separated boards with whitespace and trailing commas', () => {
		expect(parseBoardList('grafanalabs')).toEqual(['grafanalabs']);
		expect(parseBoardList(' grafanalabs, mozilla , elastic, , ')).toEqual([
			'grafanalabs',
			'mozilla',
			'elastic',
		]);
	});

	it('deduplicates case-insensitively by default', () => {
		expect(parseBoardList('grafanalabs, GrafanaLabs, MOZILLA, mozilla')).toEqual([
			'grafanalabs',
			'MOZILLA',
		]);
	});

	it('preserves exact casing and deduplicates case-sensitively when caseSensitive is true', () => {
		expect(
			parseBoardList('n8n, DeepL, deepl, DeepL, black-forest-labs', { caseSensitive: true }),
		).toEqual(['n8n', 'DeepL', 'deepl', 'black-forest-labs']);
	});
});

describe('filterJobs', () => {
	it('returns all jobs when no filters are provided', () => {
		expect(filterJobs(sampleJobs)).toHaveLength(5);
		expect(filterJobs(sampleJobs, {})).toHaveLength(5);
	});

	it('filters by single keyword case-insensitively across title, department, and location by default', () => {
		expect(filterJobs(sampleJobs, { keyword: 'AGENTIC' }).map((j) => j.id)).toEqual(['1']);
		expect(filterJobs(sampleJobs, { keyword: 'design' }).map((j) => j.id)).toEqual(['2']);
		expect(filterJobs(sampleJobs, { keyword: 'london' }).map((j) => j.id)).toEqual(['4']);
	});

	it('ignores description content and extraSearchText when searchDescriptions is omitted or false', () => {
		expect(filterJobs(sampleJobs, { keyword: 'observability' })).toEqual([]);
		expect(
			filterJobs(sampleJobs, { keyword: 'observability', searchDescriptions: false }),
		).toEqual([]);

		const byExtraTextWhenDisabled = filterJobs(
			sampleJobs,
			{ keyword: 'rust, kubernetes', searchDescriptions: false },
			(job) => (job.id === '3' ? 'Bonus experience with Rust and Kubernetes' : ''),
		);
		expect(byExtraTextWhenDisabled).toEqual([]);

		const byExtraLocWhenDisabled = filterJobs(
			sampleJobs,
			{ keyword: 'munich', searchDescriptions: false },
			undefined,
			(job) => (job.id === '2' ? ['Munich, Germany'] : []),
		);
		expect(byExtraLocWhenDisabled.map((j) => j.id)).toEqual(['2']);
	});

	it('matches description content and extraSearchText when searchDescriptions is true', () => {
		expect(
			filterJobs(sampleJobs, { keyword: 'observability', searchDescriptions: true }).map(
				(j) => j.id,
			),
		).toEqual(['3']);

		const byExtraText = filterJobs(
			sampleJobs,
			{ keyword: 'rust, kubernetes', searchDescriptions: true },
			(job) => (job.id === '3' ? 'Bonus experience with Rust and Kubernetes' : ''),
		);
		expect(byExtraText.map((j) => j.id)).toEqual(['3']);
	});

	it('supports comma-separated multi-keyword OR matching', () => {
		expect(filterJobs(sampleJobs, { keyword: 'agentic, designer, london' }).map((j) => j.id)).toEqual(
			['1', '2', '4'],
		);
	});

	it('includes extra locations in keyword matching', () => {
		const byExtraLoc = filterJobs(
			sampleJobs,
			{ keyword: 'munich' },
			undefined,
			(job) => (job.id === '2' ? ['Munich, Germany'] : []),
		);
		expect(byExtraLoc.map((j) => j.id)).toEqual(['2']);
	});

	it('excludes jobs matching any comma-separated excludeKeywords in title, content, or extra search text even when searchDescriptions is false', () => {
		expect(
			filterJobs(sampleJobs, {
				keyword: 'platform',
				excludeKeywords: 'intern, working student',
				searchDescriptions: false,
			}).map((j) => j.id),
		).toEqual(['1']);

		expect(
			filterJobs(sampleJobs, { excludeKeywords: 'C1 German, INTERN', searchDescriptions: false }).map(
				(j) => j.id,
			),
		).toEqual(['1', '2', '3']);

		expect(
			filterJobs(
				sampleJobs,
				{ excludeKeywords: 'clearance', searchDescriptions: false },
				(job) => (job.id === '3' ? 'Requires security clearance' : ''),
			).map((j) => j.id),
		).toEqual(['1', '2', '4', '5']);
	});

	it('filters by comma-separated location substrings (OR) including extra locations', () => {
		expect(filterJobs(sampleJobs, { location: 'berlin' }).map((j) => j.id)).toEqual(['1', '5']);
		expect(filterJobs(sampleJobs, { location: 'london, new york' }).map((j) => j.id)).toEqual([
			'2',
			'4',
		]);

		const withSecondaryLocations = filterJobs(
			sampleJobs,
			{ location: 'amsterdam, zurich' },
			undefined,
			(job) => (job.id === '2' ? ['Amsterdam, Netherlands', null] : undefined),
		);
		expect(withSecondaryLocations.map((j) => j.id)).toEqual(['2']);
	});

	it('filters by comma-separated department substrings (OR) case-insensitively', () => {
		expect(filterJobs(sampleJobs, { department: 'engineering' }).map((j) => j.id)).toEqual([
			'1',
			'3',
			'5',
		]);
		expect(filterJobs(sampleJobs, { department: 'SALES, design' }).map((j) => j.id)).toEqual([
			'2',
			'4',
		]);
	});

	it('filters by remoteOnly', () => {
		expect(filterJobs(sampleJobs, { remoteOnly: true }).map((j) => j.id)).toEqual(['1', '3']);
		expect(filterJobs(sampleJobs, { remoteOnly: false })).toHaveLength(5);
	});

	it('applies limit after filtering and coerces numeric string limits safely', () => {
		expect(filterJobs(sampleJobs, { remoteOnly: true, limit: 1 }).map((j) => j.id)).toEqual(['1']);
		expect(filterJobs(sampleJobs, { limit: 2 }).map((j) => j.id)).toEqual(['1', '2']);
		expect(filterJobs(sampleJobs, { limit: 0 })).toHaveLength(5);
		expect(filterJobs(sampleJobs, { limit: '2' as unknown as number }).map((j) => j.id)).toEqual([
			'1',
			'2',
		]);
		expect(filterJobs(sampleJobs, { limit: '2.9' as unknown as number }).map((j) => j.id)).toEqual([
			'1',
			'2',
		]);
		expect(filterJobs(sampleJobs, { limit: '' as unknown as number })).toHaveLength(5);
		expect(filterJobs(sampleJobs, { limit: '0' as unknown as number })).toHaveLength(5);
		expect(filterJobs(sampleJobs, { limit: '-1' as unknown as number })).toHaveLength(5);
		expect(filterJobs(sampleJobs, { limit: 'abc' as unknown as number })).toHaveLength(5);
		expect(filterJobs(sampleJobs, { limit: null as unknown as number })).toHaveLength(5);
	});

	it('ignores whitespace-only and comma-only filter strings', () => {
		expect(
			filterJobs(sampleJobs, {
				keyword: ' ,  ',
				excludeKeywords: ' , ',
				location: ' ',
				department: '\t',
			}),
		).toHaveLength(5);
	});

	it('combines multiple filters with AND semantics across fields and OR within each field', () => {
		const result = filterJobs(sampleJobs, {
			keyword: 'engineer, platform',
			excludeKeywords: 'intern',
			department: 'engineering, product',
			location: 'berlin, europe',
			remoteOnly: true,
		});
		expect(result.map((j) => j.id)).toEqual(['1', '3']);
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

	it('supports custom getId for multi-board composite keys (${board}:${id})', () => {
		const multiBoardJobs = [
			{ board: 'grafanalabs', id: '100', title: 'Staff SRE' },
			{ board: 'mozilla', id: '100', title: 'Staff Platform Engineer' },
			{ board: 'mozilla', id: '200', title: 'Security Engineer' },
		];

		const { newJobs, updatedSeenIds } = diffNewJobs(
			multiBoardJobs,
			['grafanalabs:100'],
			5000,
			(job) => `${job.board}:${job.id}`,
		);

		expect(newJobs).toEqual([multiBoardJobs[1], multiBoardJobs[2]]);
		expect(updatedSeenIds).toEqual(['grafanalabs:100', 'mozilla:100', 'mozilla:200']);
	});
});
