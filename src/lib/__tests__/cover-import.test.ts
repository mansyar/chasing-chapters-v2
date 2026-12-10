import { describe, expect, test } from "bun:test";
import type { Payload } from "payload";
import {
	buildCoverAlt,
	buildIsbnFillPatch,
	type CoverImportUser,
	handleImportCoverRequest,
	importCoverForUser,
	isEmptyUploadValue,
} from "../cover-import";

const ISBN13 = "9780306406157";
const COVER_URL = "https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg";
const JPEG_BYTES: Uint8Array<ArrayBuffer> = new Uint8Array([
	0xff, 0xd8, 0xff, 0xe0, 1, 2, 3,
]);

interface CapturedCall {
	url: string;
	init?: RequestInit;
}

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
	const calls: CapturedCall[] = [];
	const impl = async (
		input: RequestInfo | URL,
		init?: RequestInit,
	): Promise<Response> => {
		const callsUrl = String(input);
		calls.push({ url: callsUrl, init });
		return handler(callsUrl);
	};
	return { calls, fetchFn: impl as unknown as typeof fetch };
}

function coverFetch(
	overrides: {
		status?: number;
		contentType?: string | null;
		body?: Uint8Array<ArrayBuffer>;
		contentLength?: string;
	} = {},
) {
	return mockFetch(() => {
		const headers: Record<string, string> = {};
		if (overrides.contentType !== null) {
			headers["content-type"] = overrides.contentType ?? "image/jpeg";
		}
		if (overrides.contentLength !== undefined) {
			headers["content-length"] = overrides.contentLength;
		}
		return new Response(overrides.body ?? JPEG_BYTES, {
			status: overrides.status ?? 200,
			headers,
		});
	});
}

interface CreateArgs {
	collection: string;
	data: { alt: string };
	file: { data: Buffer; size: number; mimetype: string; name: string };
}

function mockPayload(
	reviews: Record<number, { author: number }>,
	options: { createThrows?: boolean } = {},
) {
	const findCalls: Array<{ id: number }> = [];
	const createCalls: CreateArgs[] = [];
	const impl = {
		findByID: async (args: { id: number }) => {
			findCalls.push({ id: args.id });
			const review = reviews[args.id];
			if (review === undefined) {
				throw new Error("not found");
			}
			return { id: args.id, author: review.author };
		},
		create: async (args: CreateArgs) => {
			createCalls.push(args);
			if (options.createThrows) {
				throw new Error("storage down");
			}
			return { id: 42 };
		},
	};
	return {
		findCalls,
		createCalls,
		payload: impl as unknown as Payload,
	};
}

const ADMIN: CoverImportUser = { id: 1, role: "admin" };
const WRITER: CoverImportUser = { id: 2, role: "writer" };
const READER: CoverImportUser = { id: 3, role: "reader" };

describe("importCoverForUser guards", () => {
	test("rejects unauthenticated users before any fetch (401)", async () => {
		const { calls, fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: null,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 401,
			errorCode: "unauthorized",
		});
		expect(calls).toHaveLength(0);
		expect(createCalls).toHaveLength(0);
	});

	test("rejects non admin/writer roles before any fetch (403)", async () => {
		const { calls, fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: READER,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 403,
			errorCode: "forbidden",
		});
		expect(calls).toHaveLength(0);
		expect(createCalls).toHaveLength(0);
	});

	test("a writer may import for their own review", async () => {
		const { calls, fetchFn } = coverFetch();
		const { findCalls, createCalls, payload } = mockPayload({
			7: { author: WRITER.id },
		});
		const result = await importCoverForUser({
			payload,
			user: WRITER,
			coverUrl: COVER_URL,
			reviewId: 7,
			fetchFn,
		});
		expect(result).toMatchObject({ ok: true, httpStatus: 200, mediaId: 42 });
		expect(findCalls).toEqual([{ id: 7 }]);
		expect(calls).toHaveLength(1);
		expect(createCalls).toHaveLength(1);
	});

	test("a writer importing for another writer's review is forbidden, before fetch", async () => {
		const { calls, fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({
			7: { author: 99 },
		});
		const result = await importCoverForUser({
			payload,
			user: WRITER,
			coverUrl: COVER_URL,
			reviewId: 7,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 403,
			errorCode: "forbidden",
		});
		expect(calls).toHaveLength(0);
		expect(createCalls).toHaveLength(0);
	});

	test("an admin may import for any review", async () => {
		const { fetchFn } = coverFetch();
		const { payload } = mockPayload({ 7: { author: 99 } });
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			reviewId: 7,
			fetchFn,
		});
		expect(result.ok).toBe(true);
	});

	test("a missing review is 404 review_not_found, before fetch", async () => {
		const { calls, fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			reviewId: 404,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 404,
			errorCode: "review_not_found",
		});
		expect(calls).toHaveLength(0);
		expect(createCalls).toHaveLength(0);
	});

	test("rejects malformed reviewId values (400)", async () => {
		const { calls, fetchFn } = coverFetch();
		const { payload } = mockPayload({ 7: { author: WRITER.id } });
		for (const reviewId of ["7", 0, -1, 1.5, Number.NaN]) {
			const result = await importCoverForUser({
				payload,
				user: ADMIN,
				coverUrl: COVER_URL,
				reviewId,
				fetchFn,
			});
			expect(result).toMatchObject({
				ok: false,
				httpStatus: 400,
				errorCode: "invalid_request",
			});
		}
		expect(calls).toHaveLength(0);
	});

	test("fails closed without a payload (500), with or without reviewId", async () => {
		const { calls, fetchFn } = coverFetch();
		const withReview = await importCoverForUser({
			payload: null,
			user: ADMIN,
			coverUrl: COVER_URL,
			reviewId: 7,
			fetchFn,
		});
		const withoutReview = await importCoverForUser({
			payload: null,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(withReview).toMatchObject({
			ok: false,
			httpStatus: 500,
			errorCode: "server_error",
		});
		expect(withoutReview).toMatchObject({
			ok: false,
			httpStatus: 500,
			errorCode: "server_error",
		});
		expect(calls).toHaveLength(0);
	});
});

describe("importCoverForUser URL validation", () => {
	const invalidUrls: Array<[string, unknown]> = [
		["non-https scheme", "http://covers.openlibrary.org/b/id/1-L.jpg"],
		["wrong host", "https://example.com/b/id/1-L.jpg"],
		[
			"lookalike subdomain host",
			"https://covers.openlibrary.org.evil.com/b/id/1-L.jpg",
		],
		["userinfo in URL", "https://user@covers.openlibrary.org/b/id/1-L.jpg"],
		["unparseable", "not a url"],
		["empty string", ""],
		["non-string", 12345],
		["null", null],
	];

	for (const [label, coverUrl] of invalidUrls) {
		test(`rejects ${label} before any fetch (400 invalid_cover_url)`, async () => {
			const { calls, fetchFn } = coverFetch();
			const { createCalls, payload } = mockPayload({});
			const result = await importCoverForUser({
				payload,
				user: ADMIN,
				coverUrl,
				fetchFn,
			});
			expect(result).toMatchObject({
				ok: false,
				httpStatus: 400,
				errorCode: "invalid_cover_url",
			});
			expect(calls).toHaveLength(0);
			expect(createCalls).toHaveLength(0);
		});
	}
});

describe("importCoverForUser download and Media creation", () => {
	test("downloads and creates the Media with ISBN filename and alt (FR-5)", async () => {
		const { calls, fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			isbn13: ISBN13,
			title: "A Test Book",
			author: "Jane Doe",
			fetchFn,
		});

		expect(result).toMatchObject({
			ok: true,
			httpStatus: 200,
			mediaId: 42,
			alt: "Cover of A Test Book by Jane Doe",
		});
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe(COVER_URL);
		expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
		expect(createCalls).toHaveLength(1);
		const created = createCalls[0];
		expect(created?.collection).toBe("media");
		expect(created?.data.alt).toBe("Cover of A Test Book by Jane Doe");
		expect(created?.file.name).toBe(`isbn-${ISBN13}.jpg`);
		expect(created?.file.mimetype).toBe("image/jpeg");
		expect(created?.file.size).toBe(JPEG_BYTES.length);
		expect(created?.file.data.equals(Buffer.from(JPEG_BYTES))).toBe(true);
	});

	test("falls back to a generic filename when isbn13 is not digits-only", async () => {
		const { fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			isbn13: "978-0-306-40615-7",
			fetchFn,
		});
		expect(result.ok).toBe(true);
		expect(createCalls[0]?.file.name).toBe("cover.jpg");
	});

	test("defaults an absent content-type to image/jpeg", async () => {
		const { fetchFn } = coverFetch({ contentType: null });
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result.ok).toBe(true);
		expect(createCalls[0]?.file.mimetype).toBe("image/jpeg");
	});

	test("keeps a declared image content-type (parameters stripped)", async () => {
		const { fetchFn } = coverFetch({
			contentType: "image/png; charset=binary",
		});
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result.ok).toBe(true);
		expect(createCalls[0]?.file.mimetype).toBe("image/png");
	});

	test("a non-image content-type is an upstream failure, creating nothing", async () => {
		const { fetchFn } = coverFetch({ contentType: "text/html" });
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("a non-ok cover response is 502 and creates nothing", async () => {
		const { fetchFn } = coverFetch({ status: 404 });
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("a throwing fetch is 502 and creates nothing", async () => {
		const { fetchFn } = mockFetch(() => {
			throw new Error("network down");
		});
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("an empty body is 502 and creates nothing", async () => {
		const { fetchFn } = coverFetch({ body: new Uint8Array([]) });
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("an over-cap declared content-length is 502 before reading the body", async () => {
		const { fetchFn } = coverFetch({ contentLength: "999999999" });
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("an over-cap actual body is 502 and creates nothing", async () => {
		const { fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			maxBytes: 4,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
	});

	test("a Media create failure is 500 server_error", async () => {
		const { fetchFn } = coverFetch();
		const { payload } = mockPayload({}, { createThrows: true });
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 500,
			errorCode: "server_error",
		});
	});
});

describe("buildCoverAlt", () => {
	test("joins title and author", () => {
		expect(buildCoverAlt("A Test Book", "Jane Doe")).toBe(
			"Cover of A Test Book by Jane Doe",
		);
	});

	test("title only", () => {
		expect(buildCoverAlt("A Test Book", "")).toBe("Cover of A Test Book");
		expect(buildCoverAlt("A Test Book", undefined)).toBe(
			"Cover of A Test Book",
		);
	});

	test("author only", () => {
		expect(buildCoverAlt("", "Jane Doe")).toBe("Jane Doe");
		expect(buildCoverAlt(null, "Jane Doe")).toBe("Jane Doe");
	});

	test("neither falls back to Book cover", () => {
		expect(buildCoverAlt(undefined, undefined)).toBe("Book cover");
		expect(buildCoverAlt("  ", "   ")).toBe("Book cover");
	});

	test("trims whitespace around parts", () => {
		expect(buildCoverAlt("  A Test Book ", " Jane Doe ")).toBe(
			"Cover of A Test Book by Jane Doe",
		);
	});
});

describe("handleImportCoverRequest", () => {
	test("imports via the JSON body and mirrors the 200 result", async () => {
		const { fetchFn } = coverFetch();
		const { createCalls, payload } = mockPayload({});
		const response = await handleImportCoverRequest(
			{
				payload,
				user: ADMIN,
				json: async () => ({
					coverUrl: COVER_URL,
					isbn13: ISBN13,
					title: "A Test Book",
					author: "Jane Doe",
				}),
			},
			{ fetchFn },
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as Record<string, unknown>;
		expect(body).toMatchObject({ ok: true, mediaId: 42 });
		expect(createCalls).toHaveLength(1);
	});

	test("falls back to a pre-parsed body when json() is absent", async () => {
		const { fetchFn } = coverFetch();
		const { payload } = mockPayload({});
		const response = await handleImportCoverRequest(
			{
				payload,
				user: ADMIN,
				body: { coverUrl: COVER_URL },
			},
			{ fetchFn },
		);
		expect(response.status).toBe(200);
	});

	test("malformed JSON is 400 invalid_request, with no fetch", async () => {
		const { calls, fetchFn } = coverFetch();
		const { payload } = mockPayload({});
		const response = await handleImportCoverRequest(
			{
				payload,
				user: ADMIN,
				json: async () => {
					throw new Error("unexpected token");
				},
			},
			{ fetchFn },
		);
		expect(response.status).toBe(400);
		const body = (await response.json()) as Record<string, unknown>;
		expect(body).toMatchObject({
			ok: false,
			errorCode: "invalid_request",
		});
		expect(calls).toHaveLength(0);
	});

	test("a non-object body is 400 invalid_request", async () => {
		const { fetchFn } = coverFetch();
		const { payload } = mockPayload({});
		for (const bodyValue of ["nope", 42, null, [1, 2]]) {
			const response = await handleImportCoverRequest(
				{
					payload,
					user: ADMIN,
					json: async () => bodyValue,
				},
				{ fetchFn },
			);
			expect(response.status).toBe(400);
			const body = (await response.json()) as Record<string, unknown>;
			expect(body.errorCode).toBe("invalid_request");
		}
	});

	test("passes the user guard through (401 without a user)", async () => {
		const { calls, fetchFn } = coverFetch();
		const { payload } = mockPayload({});
		const response = await handleImportCoverRequest(
			{
				payload,
				user: null,
				json: async () => ({ coverUrl: COVER_URL }),
			},
			{ fetchFn },
		);
		expect(response.status).toBe(401);
		expect(calls).toHaveLength(0);
	});
});

describe("buildIsbnFillPatch", () => {
	const fetchedAll = {
		title: "A Test Book",
		author: "Jane Doe",
		hasCover: true,
		mediaId: 42,
	};

	test("fills every empty field, keeping initialValue as the current value", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: null,
				coverImage: null,
				titleIsDefaultLocale: true,
			},
			fetchedAll,
		);
		expect(patch.filled).toEqual(["title", "bookAuthor", "coverImage"]);
		expect(patch.entries.title).toEqual({
			value: "A Test Book",
			initialValue: "",
			valid: true,
		});
		expect(patch.entries.bookAuthor).toEqual({
			value: "Jane Doe",
			initialValue: null,
			valid: true,
		});
		expect(patch.entries.coverImage).toEqual({
			value: 42,
			initialValue: null,
			valid: true,
		});
	});

	test("never overwrites non-empty existing values (AC-1)", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "Existing Title",
				bookAuthor: "Existing Author",
				coverImage: 7,
				titleIsDefaultLocale: true,
			},
			fetchedAll,
		);
		expect(patch.filled).toEqual([]);
		expect(patch.entries).toEqual({});
	});

	test("whitespace-only values count as empty", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "   ",
				bookAuthor: "\t\n",
				coverImage: "  ",
				titleIsDefaultLocale: true,
			},
			fetchedAll,
		);
		expect(patch.filled).toEqual(["title", "bookAuthor", "coverImage"]);
	});

	test("title is only filled in the default locale (A2)", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: "",
				coverImage: null,
				titleIsDefaultLocale: false,
			},
			fetchedAll,
		);
		expect(patch.filled).toEqual(["bookAuthor", "coverImage"]);
		expect(patch.entries.title).toBeUndefined();
	});

	test("no cover patch when the book has no cover or no media was imported", () => {
		const noCover = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: "",
				coverImage: null,
				titleIsDefaultLocale: true,
			},
			{ title: "A Test Book", author: "Jane Doe", hasCover: false },
		);
		expect(noCover.entries.coverImage).toBeUndefined();

		const noMedia = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: "",
				coverImage: null,
				titleIsDefaultLocale: true,
			},
			{
				title: "A Test Book",
				author: "Jane Doe",
				hasCover: true,
				mediaId: null,
			},
		);
		expect(noMedia.entries.coverImage).toBeUndefined();
	});

	test("empty fetched title/author are never filled", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: "",
				coverImage: null,
				titleIsDefaultLocale: true,
			},
			{ title: "  ", author: "", hasCover: false },
		);
		expect(patch.filled).toEqual([]);
		expect(patch.entries).toEqual({});
	});

	test("an already-set cover is left alone even when a cover was imported", () => {
		const patch = buildIsbnFillPatch(
			{
				title: "",
				bookAuthor: "",
				coverImage: { id: 9 },
				titleIsDefaultLocale: true,
			},
			fetchedAll,
		);
		expect(patch.filled).toEqual(["title", "bookAuthor"]);
		expect(patch.entries.coverImage).toBeUndefined();
	});

	test("isEmptyUploadValue treats absent and blank as empty, ids as filled", () => {
		expect(isEmptyUploadValue(null)).toBe(true);
		expect(isEmptyUploadValue(undefined)).toBe(true);
		expect(isEmptyUploadValue("")).toBe(true);
		expect(isEmptyUploadValue("   ")).toBe(true);
		expect(isEmptyUploadValue(42)).toBe(false);
		expect(isEmptyUploadValue({ id: 42 })).toBe(false);
	});
});
