/**
 * Server-side cover import (FR-5) and the pure fill-empties patch builder
 * (FR-4) for the admin "Fetch by ISBN" flow (Phase 2 of
 * `20261210-isbn-book-enrichment`).
 *
 * `importCoverForUser` downloads a cover from the fixed Open Library covers
 * host and creates it as a Payload Media document through the normal upload
 * pipeline (sizes/blur derived like a manual upload). It mirrors the guard
 * in `./open-library`: no user -> 401, non admin/writer -> 403, and when a
 * review is named a writer may only act on their own review. Authorization
 * and URL validation always run before any fetch, and every outcome is a
 * typed result (never a throw): any download failure is a 502 and creates
 * no Media, so the review is left completely unchanged (FR-6, AC-5).
 *
 * `buildIsbnFillPatch` is the pure, unit-testable half of the admin button:
 * given a snapshot of the review form fields and the fetched Open Library
 * metadata, it returns the fill-empties-only FormState patch descriptor. It
 * never proposes overwriting a non-empty existing value, and title is only
 * ever filled into the default-locale entry (Assumption A2).
 */
import type { Payload, PayloadRequest } from "payload";

export const COVER_DOWNLOAD_TIMEOUT_MS = 10_000;
/** Hard cap on a downloaded cover (10 MB); enforced pre- and post-read. */
export const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_HOST = "covers.openlibrary.org";
const ARCHIVE_HOST = "archive.org";
/**
 * Maximum number of redirect responses followed while downloading a cover
 * (the initial request plus up to this many hops). Open Library serves cover
 * bytes via a short chain — `covers.openlibrary.org` 302s to `archive.org`,
 * which may 302 onward to an `ia*.us.archive.org` host — so 5 is generous
 * while still bounding loops.
 */
const MAX_COVER_REDIRECT_HOPS = 5;

export type CoverImportErrorCode =
	| "unauthorized"
	| "forbidden"
	| "invalid_request"
	| "invalid_cover_url"
	| "review_not_found"
	| "upstream_failure"
	| "server_error";

export interface CoverImportResult {
	ok: boolean;
	httpStatus: number;
	errorCode?: CoverImportErrorCode;
	error?: string;
	mediaId?: number | string;
	alt?: string;
}

export interface CoverImportUser {
	id: number;
	role?: string | null;
}

export interface ImportCoverArgs {
	payload?: Payload | null;
	/** Passed through to `payload.create` so access/transaction context matches the request. */
	req?: PayloadRequest;
	user: CoverImportUser | null | undefined;
	coverUrl: unknown;
	isbn13?: unknown;
	title?: unknown;
	author?: unknown;
	reviewId?: unknown;
	/** Injectable fetch for tests; defaults to the global fetch. */
	fetchFn?: typeof fetch;
	timeoutMs?: number;
	maxBytes?: number;
}

function errorResult(
	httpStatus: number,
	errorCode: CoverImportErrorCode,
	error: string,
): CoverImportResult {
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
		: COVER_DOWNLOAD_TIMEOUT_MS;
}

function boundedMaxBytes(maxBytes: number | undefined): number {
	return typeof maxBytes === "number" &&
		Number.isFinite(maxBytes) &&
		maxBytes > 0
		? Math.floor(maxBytes)
		: MAX_COVER_BYTES;
}

/**
 * The only URLs this module will fetch: `https:` on exactly
 * `covers.openlibrary.org`. Userinfo, lookalike hosts, other schemes, and
 * unparseable values are all rejected before any network call.
 */
function validatedCoverUrl(value: unknown): URL | null {
	if (typeof value !== "string" || value === "") {
		return null;
	}
	try {
		const url = new URL(value);
		if (url.protocol !== "https:" || url.hostname !== COVER_HOST) {
			return null;
		}
		if (url.username !== "" || url.password !== "") {
			return null;
		}
		return url;
	} catch {
		return null;
	}
}

/**
 * Whether a redirect hop may be fetched: `https:` only, no userinfo, and a
 * hostname of `covers.openlibrary.org`, `archive.org`, or a subdomain of
 * `archive.org` (e.g. `ia600603.us.archive.org`). This allowlist applies
 * ONLY to redirect hops resolved from a `Location` header — the initial,
 * request-supplied URL stays strict (`validatedCoverUrl`: covers host only),
 * so callers can never point the import directly at archive.org.
 */
function isAllowedRedirectUrl(url: URL): boolean {
	if (url.protocol !== "https:") {
		return false;
	}
	if (url.username !== "" || url.password !== "") {
		return false;
	}
	return (
		url.hostname === COVER_HOST ||
		url.hostname === ARCHIVE_HOST ||
		url.hostname.endsWith(`.${ARCHIVE_HOST}`)
	);
}

/**
 * Alt text for an imported cover: `Cover of {title} by {author}` with empty
 * parts dropped (`Cover of {title}`, bare `{author}`), falling back to
 * `Book cover` when neither is known.
 */
export function buildCoverAlt(title: unknown, author: unknown): string {
	const cleanTitle = typeof title === "string" ? title.trim() : "";
	const cleanAuthor = typeof author === "string" ? author.trim() : "";
	if (cleanTitle !== "" && cleanAuthor !== "") {
		return `Cover of ${cleanTitle} by ${cleanAuthor}`;
	}
	if (cleanTitle !== "") {
		return `Cover of ${cleanTitle}`;
	}
	if (cleanAuthor !== "") {
		return cleanAuthor;
	}
	return "Book cover";
}

/** Filename for the Media upload: derived from the validated ISBN only. */
function coverFileName(isbn13: unknown): string {
	return typeof isbn13 === "string" && /^\d+$/.test(isbn13)
		? `isbn-${isbn13}.jpg`
		: "cover.jpg";
}

function reviewAuthorId(doc: Record<string, unknown>): unknown {
	const author = doc.author;
	return isRecord(author) ? author.id : author;
}

/**
 * Authenticated cover import used by the Reviews `/import-cover` endpoint.
 * Mirrors the ISBN-lookup guard (AC-6/NFR-1): no user -> 401; only
 * admins/writers -> 403; when `reviewId` is given, a writer may only use it
 * with their own review (missing review -> 404). Authorization runs before
 * URL validation and any fetch.
 */
export async function importCoverForUser(
	args: ImportCoverArgs,
): Promise<CoverImportResult> {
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
				"Cover import is unavailable right now",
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

	if (!args.payload) {
		return errorResult(
			500,
			"server_error",
			"Cover import is unavailable right now",
		);
	}

	const url = validatedCoverUrl(args.coverUrl);
	if (url === null) {
		return errorResult(
			400,
			"invalid_cover_url",
			"Cover URL is not an allowed Open Library covers URL",
		);
	}

	const maxBytes = boundedMaxBytes(args.maxBytes);
	const fetchFn = args.fetchFn ?? fetch;
	const timeoutSignal =
		typeof AbortSignal.timeout === "function"
			? AbortSignal.timeout(boundedTimeoutMs(args.timeoutMs))
			: undefined;

	let response: Response;
	try {
		// Follow redirects manually, hop by hop: Open Library cover URLs
		// 302 from the covers host to archive.org (and onward to an
		// `ia*.us.archive.org` host), so the bytes are never served at the
		// initial URL. Each hop is validated against the redirect allowlist
		// BEFORE it is fetched; a disallowed hop, a 3xx without a Location,
		// or more than MAX_COVER_REDIRECT_HOPS followed redirects is an
		// upstream failure. The single timeout signal spans every hop.
		let currentUrl = url;
		let redirectsFollowed = 0;
		for (;;) {
			const currentResponse = await fetchFn(currentUrl, {
				signal: timeoutSignal,
				redirect: "manual",
			});
			if (!(currentResponse.status >= 300 && currentResponse.status < 400)) {
				response = currentResponse;
				break;
			}
			if (redirectsFollowed >= MAX_COVER_REDIRECT_HOPS) {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
			const location = currentResponse.headers.get("location");
			if (location === null || location === "") {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
			let nextUrl: URL;
			try {
				nextUrl = new URL(location, currentUrl);
			} catch {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
			if (!isAllowedRedirectUrl(nextUrl)) {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
			redirectsFollowed += 1;
			currentUrl = nextUrl;
		}
	} catch {
		return errorResult(
			502,
			"upstream_failure",
			"Cover download failed. Please try again later",
		);
	}
	if (!response.ok) {
		return errorResult(
			502,
			"upstream_failure",
			"Cover download failed. Please try again later",
		);
	}

	const declaredLength = Number(response.headers.get("content-length"));
	if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
		return errorResult(
			502,
			"upstream_failure",
			"Cover download failed. Please try again later",
		);
	}

	// A present content-type must be an image; a missing one falls back to
	// JPEG (the covers host always serves JPEGs).
	let mimetype = "image/jpeg";
	const declaredType = response.headers.get("content-type");
	if (declaredType !== null && declaredType.trim() !== "") {
		const parsedType = declaredType.split(";")[0]?.trim().toLowerCase() ?? "";
		if (!parsedType.startsWith("image/")) {
			return errorResult(
				502,
				"upstream_failure",
				"Cover download failed. Please try again later",
			);
		}
		mimetype = parsedType;
	}

	let bytes: Buffer;
	try {
		if (response.body !== null) {
			// Stream the body and stop as soon as the cap is exceeded, so an
			// upstream that lies about its length cannot force an unbounded
			// allocation before the post-read check runs.
			const reader = response.body.getReader();
			const chunks: Uint8Array[] = [];
			let total = 0;
			let exceeded = false;
			for (;;) {
				const { done, value } = await reader.read();
				if (done) {
					break;
				}
				if (value !== undefined && value.byteLength > 0) {
					total += value.byteLength;
					if (total > maxBytes) {
						exceeded = true;
						await reader.cancel().catch(() => undefined);
						break;
					}
					chunks.push(value);
				}
			}
			if (exceeded) {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
			bytes = Buffer.concat(chunks);
		} else {
			bytes = Buffer.from(await response.arrayBuffer());
			if (bytes.length > maxBytes) {
				return errorResult(
					502,
					"upstream_failure",
					"Cover download failed. Please try again later",
				);
			}
		}
	} catch {
		return errorResult(
			502,
			"upstream_failure",
			"Cover download failed. Please try again later",
		);
	}
	if (bytes.length === 0) {
		return errorResult(
			502,
			"upstream_failure",
			"Cover download failed. Please try again later",
		);
	}

	const alt = buildCoverAlt(args.title, args.author);
	let created: unknown;
	try {
		created = await args.payload.create({
			collection: "media",
			data: { alt },
			file: {
				data: bytes,
				size: bytes.length,
				mimetype,
				name: coverFileName(args.isbn13),
			},
			req: args.req,
		});
	} catch {
		return errorResult(
			500,
			"server_error",
			"Cover import failed. Please try again later",
		);
	}
	const mediaId = isRecord(created) ? created.id : undefined;
	if (typeof mediaId !== "number" && typeof mediaId !== "string") {
		return errorResult(
			500,
			"server_error",
			"Cover import failed. Please try again later",
		);
	}
	return { ok: true, httpStatus: 200, mediaId, alt };
}

/** Minimal request shape the Reviews `/import-cover` endpoint needs. */
export interface ImportCoverRequestLike {
	payload?: Payload | null;
	user?: CoverImportUser | null;
	json?: () => Promise<unknown>;
	body?: unknown;
}

/**
 * HTTP adapter for the Reviews `POST /import-cover` endpoint: parses the JSON
 * body (`{ coverUrl, isbn13?, title?, author?, reviewId? }`, falling back to
 * a pre-parsed `body`), then delegates to `importCoverForUser` and mirrors
 * its typed result as the HTTP response. Malformed JSON and non-object
 * bodies are `invalid_request`; every other outcome passes through with its
 * own status. Extracted from the collection config (mirrors
 * `handleIsbnLookupRequest`) so the endpoint logic is testable without
 * importing the whole Reviews collection.
 */
export async function handleImportCoverRequest(
	req: ImportCoverRequestLike,
	options: { fetchFn?: typeof fetch; timeoutMs?: number } = {},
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
			"Expected a JSON body with a coverUrl",
		);
		return Response.json(result, { status: result.httpStatus });
	}
	const result = await importCoverForUser({
		payload: req.payload,
		req: req as unknown as PayloadRequest,
		user: req.user,
		coverUrl: record.coverUrl ?? null,
		isbn13: record.isbn13 ?? undefined,
		title: record.title ?? undefined,
		author: record.author ?? undefined,
		reviewId: record.reviewId ?? record.id ?? undefined,
		fetchFn: options.fetchFn,
		timeoutMs: options.timeoutMs,
	});
	return Response.json(result, { status: result.httpStatus });
}

// ---------------------------------------------------------------------------
// Pure fill-empties patch builder (FR-4), shared by the admin button.
// ---------------------------------------------------------------------------

/** A snapshot of the review form fields the fetch flow reads at click time. */
export interface ReviewFormSnapshot {
	/** Current `title` form value (the entry for the locale being edited). */
	title: unknown;
	/** Current `bookAuthor` form value. */
	bookAuthor: unknown;
	/** Current `coverImage` form value (media id, populated doc, or empty). */
	coverImage: unknown;
	/**
	 * Whether the form's `title` entry is the default locale's. Title is
	 * only filled in the default locale (Assumption A2); other locales keep
	 * the manual/fallback flow untouched.
	 */
	titleIsDefaultLocale: boolean;
}

/** The fetched Open Library metadata the button applies (Phase 1 contract). */
export interface FetchedBookDetails {
	title: string;
	author: string;
	hasCover: boolean;
	/** Media id from a successful `/import-cover`, when a cover was imported. */
	mediaId?: number | string | null;
}

export type IsbnFillField = "title" | "bookAuthor" | "coverImage";

/** One FormState entry the button can dispatch via `UPDATE_MANY`. */
export interface IsbnFillPatchEntry {
	value: unknown;
	initialValue: unknown;
	valid: true;
}

/**
 * Fill-empties-only patch descriptor: `entries` holds a `{value,
 * initialValue, valid}` entry per field to set (initialValue is the current
 * form value, so only genuinely changed fields differ), and `filled` names
 * what was filled for the button's inline feedback. A field with a non-empty
 * current value — whitespace-only counts as empty — is never proposed.
 */
export interface IsbnFillPatch {
	entries: Partial<Record<IsbnFillField, IsbnFillPatchEntry>>;
	filled: IsbnFillField[];
}

/** Text form values count as empty when absent, non-string, or whitespace-only. */
export function isEmptyTextValue(value: unknown): boolean {
	return typeof value !== "string" || value.trim() === "";
}

/**
 * Upload form values count as empty when absent or `""`; a media id or a
 * populated document counts as filled.
 */
export function isEmptyUploadValue(value: unknown): boolean {
	return (
		value === null ||
		value === undefined ||
		(typeof value === "string" && value.trim() === "")
	);
}

function patchEntry(value: unknown, initialValue: unknown): IsbnFillPatchEntry {
	return { value, initialValue, valid: true };
}

/**
 * Build the fill-empties-only patch for one fetch. Pure: same inputs always
 * yield the same descriptor, and it never throws.
 */
export function buildIsbnFillPatch(
	snapshot: ReviewFormSnapshot,
	fetched: FetchedBookDetails,
): IsbnFillPatch {
	const entries: Partial<Record<IsbnFillField, IsbnFillPatchEntry>> = {};
	const filled: IsbnFillField[] = [];

	if (
		snapshot.titleIsDefaultLocale &&
		isEmptyTextValue(snapshot.title) &&
		fetched.title.trim() !== ""
	) {
		entries.title = patchEntry(fetched.title, snapshot.title);
		filled.push("title");
	}
	if (isEmptyTextValue(snapshot.bookAuthor) && fetched.author.trim() !== "") {
		entries.bookAuthor = patchEntry(fetched.author, snapshot.bookAuthor);
		filled.push("bookAuthor");
	}
	if (
		fetched.hasCover &&
		fetched.mediaId !== null &&
		fetched.mediaId !== undefined &&
		isEmptyUploadValue(snapshot.coverImage)
	) {
		entries.coverImage = patchEntry(fetched.mediaId, snapshot.coverImage);
		filled.push("coverImage");
	}

	return { entries, filled };
}

/**
 * Coerce a Payload document id (a number, or a digits-only string from the
 * admin route) to the numeric review id the endpoints expect.
 */
export function documentIdToReviewId(value: unknown): number | undefined {
	if (typeof value === "number") {
		return Number.isInteger(value) ? value : undefined;
	}
	if (typeof value === "string" && /^\d+$/.test(value)) {
		return Number(value);
	}
	return undefined;
}

export interface FetchIsbnBookInput {
	snapshot: Omit<ReviewFormSnapshot, "titleIsDefaultLocale"> & {
		isbn: unknown;
		/** Locale currently being edited (from `useLocale().code`). */
		localeCode?: unknown;
		/** Raw localization config (from `useConfig().config.localization`). */
		localization?: unknown;
	};
	reviewId?: number;
	/** Injectable fetch for tests; defaults to the global fetch. */
	fetchFn?: typeof fetch;
	/**
	 * Re-reads the live form fields. The snapshot above is taken at click
	 * time, but the network round-trips (lookup, then cover import) can take
	 * long enough for the editor to type into title/author/cover meanwhile;
	 * the fresh values are merged over the snapshot before the cover-import
	 * decision and again before the fill patch is built, so a value typed
	 * during the fetch is never overwritten. A throw, `null`/`undefined`,
	 * or a non-object result falls back to the click-time snapshot.
	 */
	getFreshSnapshot?: () => FetchIsbnBookSnapshotFields | null | undefined;
}

/** The form fields a fresh re-read may refresh during a fetch. */
export interface FetchIsbnBookSnapshotFields {
	title?: unknown;
	bookAuthor?: unknown;
	coverImage?: unknown;
	localeCode?: unknown;
	localization?: unknown;
}

/**
 * Outcome of the admin button's fetch flow. On success, `patch` is the
 * fill-empties descriptor to dispatch (possibly empty) and `hasCover` mirrors
 * the lookup so the button can phrase its feedback. On failure, `error` is
 * the inline message to show and NO patch is produced — in particular a
 * failed cover import applies nothing at all (FR-6).
 */
export type FetchIsbnBookResult =
	| { ok: true; patch: IsbnFillPatch; hasCover: boolean }
	| { ok: false; error: string };

async function readJsonObject(
	res: Response,
): Promise<Record<string, unknown> | null> {
	try {
		const body: unknown = await res.json();
		return isRecord(body) ? body : null;
	} catch {
		return null;
	}
}

function postJson(
	fetchFn: typeof fetch,
	path: string,
	payload: unknown,
): Promise<Response> {
	return fetchFn(path, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
}

const LOOKUP_FAILED = (status: number): FetchIsbnBookResult => ({
	ok: false,
	error: `Lookup failed (${status})`,
});

/**
 * The "Fetch by ISBN" flow, extracted from the admin button so it is
 * unit-testable with an injected fetch: look the ISBN up, import the cover
 * server-side when the book has one and the form has none, then build the
 * fill-empties patch. Never throws; every failure is an `ok: false` result
 * carrying the message to display, and no patch is returned on failure.
 */
export async function fetchIsbnBook(
	input: FetchIsbnBookInput,
): Promise<FetchIsbnBookResult> {
	const isbn =
		typeof input.snapshot.isbn === "string" ? input.snapshot.isbn : "";
	if (isbn.trim() === "") {
		return { ok: false, error: "Enter an ISBN first" };
	}
	const fetchFn = input.fetchFn ?? fetch;

	// Merge a fresh form re-read over the click-time snapshot. Only keys
	// actually present in the fresh result replace the snapshot value, so
	// a field cleared during the fetch (present but empty) wins, while a
	// partial re-read leaves the other fields at their click-time values.
	const currentSnapshot = (): typeof input.snapshot => {
		let fresh: FetchIsbnBookSnapshotFields | null | undefined;
		try {
			fresh = input.getFreshSnapshot?.();
		} catch {
			return input.snapshot;
		}
		if (!isRecord(fresh)) {
			return input.snapshot;
		}
		const merged = { ...input.snapshot };
		if ("title" in fresh) {
			merged.title = fresh.title;
		}
		if ("bookAuthor" in fresh) {
			merged.bookAuthor = fresh.bookAuthor;
		}
		if ("coverImage" in fresh) {
			merged.coverImage = fresh.coverImage;
		}
		if ("localeCode" in fresh) {
			merged.localeCode = fresh.localeCode;
		}
		if ("localization" in fresh) {
			merged.localization = fresh.localization;
		}
		return merged;
	};

	let lookupRecord: Record<string, unknown> | null;
	let lookupStatus = 0;
	try {
		const res = await postJson(fetchFn, "/api/reviews/isbn-lookup", {
			isbn,
			reviewId: input.reviewId,
		});
		lookupStatus = res.status;
		lookupRecord = await readJsonObject(res);
	} catch {
		return {
			ok: false,
			error: "Could not reach the server. Please try again.",
		};
	}
	if (lookupRecord === null) {
		return LOOKUP_FAILED(lookupStatus);
	}
	if (lookupRecord.ok !== true) {
		const serverError = lookupRecord.error;
		return typeof serverError === "string" && serverError !== ""
			? { ok: false, error: serverError }
			: LOOKUP_FAILED(lookupStatus);
	}

	const { title, author, hasCover, coverUrl } = lookupRecord;
	if (
		typeof title !== "string" ||
		typeof author !== "string" ||
		typeof hasCover !== "boolean" ||
		(hasCover && (typeof coverUrl !== "string" || coverUrl === ""))
	) {
		return {
			ok: false,
			error: "Lookup returned unexpected data. Please try again.",
		};
	}

	let mediaId: number | string | null = null;
	if (
		hasCover &&
		typeof coverUrl === "string" &&
		isEmptyUploadValue(currentSnapshot().coverImage)
	) {
		let importRecord: Record<string, unknown> | null;
		try {
			const res = await postJson(fetchFn, "/api/reviews/import-cover", {
				coverUrl,
				isbn13:
					typeof lookupRecord.isbn13 === "string"
						? lookupRecord.isbn13
						: undefined,
				title,
				author,
				reviewId: input.reviewId,
			});
			importRecord = await readJsonObject(res);
		} catch {
			importRecord = null;
		}
		const importedId = importRecord?.mediaId;
		if (
			importRecord?.ok !== true ||
			(typeof importedId !== "number" && typeof importedId !== "string") ||
			(typeof importedId === "string" && importedId.trim() === "")
		) {
			const serverError = importRecord?.error;
			return {
				ok: false,
				error:
					typeof serverError === "string" && serverError !== ""
						? serverError
						: "Cover import failed — nothing was filled. Please try again.",
			};
		}
		mediaId = importedId;
	}

	const snapshot = currentSnapshot();
	const localization = snapshot.localization;
	const defaultLocale = isRecord(localization)
		? localization.defaultLocale
		: undefined;
	const titleIsDefaultLocale =
		typeof defaultLocale !== "string" || snapshot.localeCode === defaultLocale;
	const patch = buildIsbnFillPatch(
		{ ...snapshot, titleIsDefaultLocale },
		{ title, author, hasCover, mediaId },
	);
	return { ok: true, patch, hasCover };
}
