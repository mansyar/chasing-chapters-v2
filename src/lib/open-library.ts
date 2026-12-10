/**
 * Open Library ISBN lookup (FR-3, FR-6).
 *
 * Resolves a validated ISBN-10/13 (see `./isbn`) to title, authors, and the
 * largest available cover via the public Open Library Books API (no key):
 *
 *   GET https://openlibrary.org/api/books?bibkeys=ISBN:{isbn13}&jscmd=data&format=json
 *
 * The host is fixed and the ISBN placed in the query is validated digits
 * only, so user input can never steer the request elsewhere. The fetch is
 * bounded by a timeout. Every outcome is a typed result (never a throw):
 * invalid ISBN, unauthenticated/forbidden callers, no matching record,
 * upstream failure — plus a `no_cover` warning on otherwise-successful
 * lookups whose record has no usable cover, so metadata is never lost just
 * because a cover is missing (Spec Edge Cases).
 *
 * `lookupBookForUser` applies the same guard as the retranslate endpoint
 * (see `./retranslate`): no user -> 401, non admin/writer -> 403, and when a
 * review is named a writer may only look up against their own review.
 */
import type { Payload } from "payload";
import { parseIsbn } from "./isbn";

export const OPEN_LIBRARY_TIMEOUT_MS = 10_000;
const OPEN_LIBRARY_BOOKS_URL = "https://openlibrary.org/api/books";

export type OpenLibraryErrorCode =
	| "unauthorized"
	| "forbidden"
	| "invalid_request"
	| "invalid_isbn"
	| "not_found"
	| "review_not_found"
	| "upstream_failure"
	| "server_error";

export type OpenLibraryWarningCode = "no_cover";

export interface OpenLibraryBook {
	/** ISBN-13 used for the lookup (ISBN-10 input is converted). */
	isbn13: string;
	/** Canonical form of the caller's input (ISBN-10 stays ISBN-10). */
	normalizedIsbn: string;
	title: string;
	/** Author names in Open Library order; empty when the record has none. */
	authors: string[];
	/** Authors joined for display (`", "`-separated); `""` when none. */
	author: string;
	/** Largest cover URL on the fixed covers host, or `null` when none. */
	coverUrl: string | null;
	coverId: number | null;
	hasCover: boolean;
}

export interface OpenLibraryResult {
	ok: boolean;
	httpStatus: number;
	errorCode?: OpenLibraryErrorCode;
	error?: string;
	warningCode?: OpenLibraryWarningCode;
	book?: OpenLibraryBook;
	// Flattened view of `book` for the Reviews endpoint response (Phase 2 UI
	// consumes title/authors/cover directly off the JSON body).
	isbn13?: string;
	normalizedIsbn?: string;
	title?: string;
	authors?: string[];
	author?: string;
	coverUrl?: string | null;
	coverId?: number | null;
	hasCover?: boolean;
}

export interface OpenLibraryLookupOptions {
	/** Injectable fetch for tests; defaults to the global fetch. */
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}

export interface LookupUser {
	id: number;
	role?: string | null;
}

function errorResult(
	httpStatus: number,
	errorCode: OpenLibraryErrorCode,
	error: string,
): OpenLibraryResult {
	return { ok: false, httpStatus, errorCode, error };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedTimeoutMs(timeoutMs: number | undefined): number {
	return typeof timeoutMs === "number" &&
		Number.isFinite(timeoutMs) &&
		timeoutMs > 0
		? timeoutMs
		: OPEN_LIBRARY_TIMEOUT_MS;
}

function isAllowedCoverUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return (
			url.protocol === "https:" &&
			url.hostname === "covers.openlibrary.org" &&
			// A userinfo-bearing URL (`https://user@host/…`) is not a cover
			// URL we fetched from the API: credentials in a URL we later
			// hand to the cover importer must never be accepted here.
			url.username === "" &&
			url.password === ""
		);
	} catch {
		return false;
	}
}

/** Largest usable cover: large first, then medium, then small. */
function pickCoverUrl(record: Record<string, unknown>): string | null {
	const cover = record.cover;
	if (!isRecord(cover)) {
		return null;
	}
	for (const size of ["large", "medium", "small"] as const) {
		const candidate = cover[size];
		if (typeof candidate === "string" && isAllowedCoverUrl(candidate)) {
			return candidate;
		}
	}
	return null;
}

function extractCoverId(coverUrl: string | null): number | null {
	if (coverUrl === null) {
		return null;
	}
	const match = /\/b\/id\/(\d+)-[A-Za-z]\.jpg(?:\?.*)?$/.exec(coverUrl);
	if (match === null) {
		return null;
	}
	const coverId = Number(match[1]);
	return Number.isInteger(coverId) ? coverId : null;
}

function extractAuthors(record: Record<string, unknown>): string[] {
	const rawAuthors = record.authors;
	if (!Array.isArray(rawAuthors)) {
		return [];
	}
	const names: string[] = [];
	for (const entry of rawAuthors) {
		if (typeof entry === "string" && entry.trim() !== "") {
			names.push(entry.trim());
		} else if (isRecord(entry) && typeof entry.name === "string") {
			const name = entry.name.trim();
			if (name !== "") {
				names.push(name);
			}
		}
	}
	return names;
}

/**
 * Pure ISBN -> book lookup core. Validates the ISBN before any network call
 * and never throws: every failure is a typed `OpenLibraryResult`.
 */
export async function lookupBookByIsbn(
	isbn: unknown,
	options: OpenLibraryLookupOptions = {},
): Promise<OpenLibraryResult> {
	const parsed = parseIsbn(isbn);
	if (parsed === null) {
		return errorResult(
			400,
			"invalid_isbn",
			"Enter a valid ISBN-10 or ISBN-13 before looking up book details",
		);
	}

	const { isbn13 } = parsed;
	// `isbn13` is validated digits only, so it cannot alter the URL shape.
	const url = `${OPEN_LIBRARY_BOOKS_URL}?bibkeys=ISBN:${isbn13}&jscmd=data&format=json`;
	const fetchFn = options.fetchFn ?? fetch;
	const timeoutSignal =
		typeof AbortSignal.timeout === "function"
			? AbortSignal.timeout(boundedTimeoutMs(options.timeoutMs))
			: undefined;

	let response: Response;
	try {
		response = await fetchFn(url, {
			headers: { accept: "application/json" },
			signal: timeoutSignal,
		});
	} catch {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library lookup failed. Please try again later",
		);
	}

	if (response.status === 404) {
		return errorResult(
			404,
			"not_found",
			"No book found for that ISBN on Open Library",
		);
	}
	if (!response.ok) {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library lookup failed. Please try again later",
		);
	}

	let data: unknown;
	try {
		data = await response.json();
	} catch {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library returned an unreadable response",
		);
	}
	if (!isRecord(data)) {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library returned an unreadable response",
		);
	}

	const record = data[`ISBN:${isbn13}`];
	if (record === undefined || record === null) {
		return errorResult(
			404,
			"not_found",
			"No book found for that ISBN on Open Library",
		);
	}
	if (!isRecord(record)) {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library returned an unreadable response",
		);
	}

	const title = typeof record.title === "string" ? record.title.trim() : "";
	if (title === "") {
		return errorResult(
			502,
			"upstream_failure",
			"Open Library returned an unreadable response",
		);
	}

	const authors = extractAuthors(record);
	const coverUrl = pickCoverUrl(record);
	const book: OpenLibraryBook = {
		isbn13,
		normalizedIsbn: parsed.normalized,
		title,
		authors,
		author: authors.join(", "),
		coverUrl,
		coverId: extractCoverId(coverUrl),
		hasCover: coverUrl !== null,
	};

	return {
		ok: true,
		httpStatus: 200,
		...(book.hasCover ? {} : { warningCode: "no_cover" as const }),
		book,
		isbn13: book.isbn13,
		normalizedIsbn: book.normalizedIsbn,
		title: book.title,
		authors: book.authors,
		author: book.author,
		coverUrl: book.coverUrl,
		coverId: book.coverId,
		hasCover: book.hasCover,
	};
}

function reviewAuthorId(doc: Record<string, unknown>): unknown {
	const author = doc.author;
	return isRecord(author) ? author.id : author;
}

/**
 * Authenticated lookup used by the Reviews endpoint. Mirrors the retranslate
 * guard (AC-6): no user -> 401; only admins/writers -> 403; when `reviewId`
 * is given, a writer may only use it with their own review. Authorization is
 * checked before the ISBN is validated or any fetch happens.
 */
export async function lookupBookForUser(args: {
	payload?: Payload | null;
	user: LookupUser | null | undefined;
	isbn: unknown;
	reviewId?: unknown;
	fetchFn?: typeof fetch;
	timeoutMs?: number;
}): Promise<OpenLibraryResult> {
	const { user } = args;
	if (!user) {
		return errorResult(401, "unauthorized", "Authentication required");
	}
	if (user.role !== "admin" && user.role !== "writer") {
		return errorResult(403, "forbidden", "Not authorized");
	}

	if (args.reviewId !== undefined && args.reviewId !== null) {
		const reviewId = args.reviewId;
		if (
			typeof reviewId !== "number" ||
			!Number.isInteger(reviewId) ||
			reviewId <= 0
		) {
			return errorResult(
				400,
				"invalid_request",
				"reviewId must be a positive integer",
			);
		}
		if (!args.payload) {
			return errorResult(
				500,
				"server_error",
				"Book lookup is unavailable right now",
			);
		}
		let doc: unknown;
		try {
			doc = await args.payload.findByID({
				collection: "reviews",
				id: reviewId,
				depth: 0,
			});
		} catch {
			return errorResult(404, "review_not_found", "Review not found");
		}
		if (!isRecord(doc)) {
			return errorResult(404, "review_not_found", "Review not found");
		}
		if (user.role !== "admin" && reviewAuthorId(doc) !== user.id) {
			return errorResult(403, "forbidden", "Not authorized");
		}
	}

	return lookupBookByIsbn(args.isbn, {
		fetchFn: args.fetchFn,
		timeoutMs: args.timeoutMs,
	});
}

/** Minimal request shape the Reviews `/isbn-lookup` endpoint needs. */
export interface IsbnLookupRequestLike {
	payload?: Payload | null;
	user?: LookupUser | null;
	json?: () => Promise<unknown>;
	body?: unknown;
}

/**
 * HTTP adapter for the Reviews `POST /isbn-lookup` endpoint: parses the JSON
 * body (`{ isbn, reviewId? }`, falling back to a pre-parsed `body`), then
 * delegates to `lookupBookForUser` and mirrors its typed result as the HTTP
 * response. Malformed JSON and non-object bodies are `invalid_request`;
 * every other outcome (auth, lookup success/failure) passes through with its
 * own status. Extracted from the collection config so the endpoint logic is
 * testable without importing the whole Reviews collection.
 */
export async function handleIsbnLookupRequest(
	req: IsbnLookupRequestLike,
	options: OpenLibraryLookupOptions = {},
): Promise<Response> {
	let body: unknown;
	try {
		body = typeof req.json === "function" ? await req.json() : req.body;
	} catch {
		const result = errorResult(400, "invalid_request", "Invalid JSON body");
		return Response.json(result, { status: result.httpStatus });
	}
	const record = isRecord(body) ? body : null;
	if (record === null) {
		const result = errorResult(
			400,
			"invalid_request",
			"Expected a JSON body with an isbn",
		);
		return Response.json(result, { status: result.httpStatus });
	}
	const result = await lookupBookForUser({
		payload: req.payload,
		user: req.user,
		isbn: record.isbn ?? record.isbn13 ?? null,
		reviewId: record.reviewId ?? record.id ?? null,
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
	});
	return Response.json(result, { status: result.httpStatus });
}
