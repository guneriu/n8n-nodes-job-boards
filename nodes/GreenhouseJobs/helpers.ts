import type { IDataObject, INode, JsonObject } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import type { NormalizedJob } from '../shared/types';

export const GREENHOUSE_API_BASE_URL = 'https://boards-api.greenhouse.io/v1/boards';

export interface GreenhouseLocation {
	name?: string | null;
}

export interface GreenhouseDepartment {
	id: number;
	name: string;
	child_ids?: number[];
	parent_id?: number | null;
	jobs?: GreenhouseJob[];
	[key: string]: unknown;
}

export interface GreenhouseOffice {
	id: number;
	name: string;
	location?: string | null;
	child_ids?: number[];
	parent_id?: number | null;
	departments?: GreenhouseDepartment[];
	[key: string]: unknown;
}

export interface GreenhouseJob {
	id: number;
	internal_job_id?: number;
	title?: string | null;
	updated_at?: string | null;
	first_published?: string | null;
	requisition_id?: string | null;
	location?: GreenhouseLocation | null;
	absolute_url?: string | null;
	content?: string | null;
	departments?: GreenhouseDepartment[] | null;
	offices?: GreenhouseOffice[] | null;
	metadata?: unknown;
	data_compliance?: unknown;
	[key: string]: unknown;
}

export interface GreenhouseJobsResponse {
	jobs?: GreenhouseJob[];
	meta?: {
		total?: number;
	};
}

export interface GreenhouseDepartmentsResponse {
	departments?: GreenhouseDepartment[];
}

export interface GreenhouseOfficesResponse {
	offices?: GreenhouseOffice[];
}

export interface GreenhouseErrorContext {
	boardToken: string;
	jobId?: string;
	itemIndex?: number;
}

const REMOTE_PATTERN = /\bremote\b|remote/i;

export function buildGreenhouseUrl(boardToken: string, path: string): string {
	const encodedBoard = encodeURIComponent(boardToken.trim());
	return `${GREENHOUSE_API_BASE_URL}/${encodedBoard}${path}`;
}

export function isGreenhouseJobRemote(job: GreenhouseJob): boolean {
	if (job.location?.name && REMOTE_PATTERN.test(job.location.name)) {
		return true;
	}

	if (job.title && REMOTE_PATTERN.test(job.title)) {
		return true;
	}

	if (Array.isArray(job.offices)) {
		for (const office of job.offices) {
			if (office.name && REMOTE_PATTERN.test(office.name)) {
				return true;
			}
			if (office.location && REMOTE_PATTERN.test(office.location)) {
				return true;
			}
		}
	}

	return false;
}

export function getGreenhouseOfficeLocations(job?: GreenhouseJob): string[] {
	if (!job || !Array.isArray(job.offices)) {
		return [];
	}

	const locations: string[] = [];
	for (const office of job.offices) {
		if (office.name) {
			locations.push(office.name);
		}
		if (office.location) {
			locations.push(office.location);
		}
	}
	return locations;
}

export function normalizeGreenhouseJob(job: GreenhouseJob, boardToken: string): NormalizedJob {
	return {
		source: 'greenhouse',
		board: boardToken,
		id: String(job.id),
		title: job.title ?? '',
		location: job.location?.name ?? '',
		isRemote: isGreenhouseJobRemote(job),
		department: job.departments?.[0]?.name ?? '',
		compensation: null,
		url: job.absolute_url ?? '',
		publishedAt: job.first_published ?? job.updated_at ?? null,
	};
}

function extractHttpStatusCode(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') {
		return undefined;
	}

	const err = error as Record<string, unknown>;
	const candidates: unknown[] = [
		err.statusCode,
		err.httpCode,
		err.status,
		(err.response as Record<string, unknown> | undefined)?.status,
		(err.response as Record<string, unknown> | undefined)?.statusCode,
		(err.cause as Record<string, unknown> | undefined)?.statusCode,
		(err.cause as Record<string, unknown> | undefined)?.httpCode,
		((err.cause as Record<string, unknown> | undefined)?.response as Record<string, unknown> | undefined)
			?.status,
	];

	for (const candidate of candidates) {
		if (typeof candidate === 'number' && Number.isFinite(candidate)) {
			return candidate;
		}
		if (typeof candidate === 'string' && /^\d{3}$/.test(candidate)) {
			return Number(candidate);
		}
	}

	return undefined;
}

export function toGreenhouseError(
	node: INode,
	error: unknown,
	context: GreenhouseErrorContext,
): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) {
		return error;
	}

	const statusCode = extractHttpStatusCode(error);
	const errorPayload: JsonObject =
		error && typeof error === 'object'
			? (error as JsonObject)
			: { message: String(error) };

	if (statusCode === 404) {
		if (context.jobId) {
			return new NodeApiError(node, errorPayload, {
				message: `Greenhouse job "${context.jobId}" was not found on board "${context.boardToken}" (404)`,
				description:
					'Verify that both the Board Token and Job ID are valid and the posting is currently public.',
				httpCode: '404',
				itemIndex: context.itemIndex,
			});
		}

		return new NodeApiError(node, errorPayload, {
			message: `Greenhouse job board "${context.boardToken}" was not found (HTTP 404). This company may use another ATS (e.g. Ashby) or a different token — do not retry the same token.`,
			description: `Greenhouse job board "${context.boardToken}" was not found (HTTP 404). This company may use another ATS (e.g. Ashby) or a different token — do not retry the same token.`,
			httpCode: '404',
			itemIndex: context.itemIndex,
		});
	}

	return new NodeApiError(node, errorPayload, {
		itemIndex: context.itemIndex,
	});
}

export function toDataObject(value: unknown): IDataObject {
	return value as IDataObject;
}
