import { describe, expect, test } from "bun:test";
import type { Payload } from "payload";
import {
	buildCoverAlt,
	buildIsbnFillPatch,
	type CoverImportUser,
	documentIdToReviewId,
	fetchIsbnBook,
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

	test("passes redirect: 'manual' so each hop can be validated before following", async () => {
		const { calls, fetchFn } = coverFetch();
		const { payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result.ok).toBe(true);
		expect(calls[0]?.init?.redirect).toBe("manual");
	});

	test("a 302 to a foreign host is 502, creates nothing, and the foreign URL is never fetched", async () => {
		const { calls, fetchFn } = mockFetch(
			() =>
				new Response(null, {
					status: 302,
					headers: { location: "https://evil.example/steal.jpg" },
				}),
		);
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
		expect(calls.map((call) => call.url)).toEqual([COVER_URL]);
	});

	test("follows a covers 302 to archive.org and creates the Media (live OL chain)", async () => {
		const archiveUrl =
			"https://archive.org/download/l_covers_0015/l_covers_0015_28.zip/0015286255-L.jpg";
		const { calls, fetchFn } = mockFetch((url) => {
			if (url === COVER_URL) {
				return new Response(null, {
					status: 302,
					headers: { location: archiveUrl },
				});
			}
			if (url === archiveUrl) {
				return new Response(JPEG_BYTES, {
					status: 200,
					headers: { "content-type": "image/jpeg" },
				});
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({ ok: true, httpStatus: 200, mediaId: 42 });
		expect(calls.map((call) => call.url)).toEqual([COVER_URL, archiveUrl]);
		expect(calls[1]?.init?.redirect).toBe("manual");
		expect(calls[1]?.init?.signal).toBe(calls[0]?.init?.signal);
		expect(createCalls).toHaveLength(1);
	});

	test("follows a covers 302 to an ia*.us.archive.org host and creates the Media", async () => {
		const archiveUrl =
			"https://ia600603.us.archive.org/download/l_covers_0015/0015286255-L.jpg";
		const { calls, fetchFn } = mockFetch((url) => {
			if (url === COVER_URL) {
				return new Response(null, {
					status: 302,
					headers: { location: archiveUrl },
				});
			}
			if (url === archiveUrl) {
				return new Response(JPEG_BYTES, {
					status: 200,
					headers: { "content-type": "image/jpeg" },
				});
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({ ok: true, httpStatus: 200, mediaId: 42 });
		expect(calls.map((call) => call.url)).toEqual([COVER_URL, archiveUrl]);
		expect(createCalls).toHaveLength(1);
	});

	test("resolves a relative Location against the covers host and succeeds", async () => {
		const resolvedUrl =
			"https://covers.openlibrary.org/download/l_covers_0015/0015286255-L.jpg";
		const { calls, fetchFn } = mockFetch((url) => {
			if (url === COVER_URL) {
				return new Response(null, {
					status: 302,
					headers: {
						location: "/download/l_covers_0015/0015286255-L.jpg",
					},
				});
			}
			if (url === resolvedUrl) {
				return new Response(JPEG_BYTES, {
					status: 200,
					headers: { "content-type": "image/jpeg" },
				});
			}
			throw new Error(`unexpected fetch: ${url}`);
		});
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			fetchFn,
		});
		expect(result).toMatchObject({ ok: true, httpStatus: 200, mediaId: 42 });
		expect(calls.map((call) => call.url)).toEqual([COVER_URL, resolvedUrl]);
		expect(createCalls).toHaveLength(1);
	});

	test("a redirect loop exceeds the hop bound: 502 after the initial fetch plus 5 follows", async () => {
		const loopUrl =
			"https://ia600603.us.archive.org/download/l_covers_0015/loop.jpg";
		const { calls, fetchFn } = mockFetch(
			() =>
				new Response(null, {
					status: 302,
					headers: { location: loopUrl },
				}),
		);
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
		expect(calls.map((call) => call.url)).toEqual([
			COVER_URL,
			loopUrl,
			loopUrl,
			loopUrl,
			loopUrl,
			loopUrl,
		]);
	});

	test("a non-https Location to archive.org is 502 and is never fetched", async () => {
		const { calls, fetchFn } = mockFetch((url) => {
			if (url === COVER_URL) {
				return new Response(null, {
					status: 302,
					headers: {
						location:
							"http://archive.org/download/l_covers_0015/0015286255-L.jpg",
					},
				});
			}
			return new Response(JPEG_BYTES, {
				status: 200,
				headers: { "content-type": "image/jpeg" },
			});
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
		expect(calls.map((call) => call.url)).toEqual([COVER_URL]);
	});

	test("a Location with userinfo on an archive.org host is 502 and is never fetched", async () => {
		const { calls, fetchFn } = mockFetch((url) => {
			if (url === COVER_URL) {
				return new Response(null, {
					status: 302,
					headers: {
						location:
							"https://user:secret@archive.org/download/l_covers_0015/0015286255-L.jpg",
					},
				});
			}
			return new Response(JPEG_BYTES, {
				status: 200,
				headers: { "content-type": "image/jpeg" },
			});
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
		expect(calls.map((call) => call.url)).toEqual([COVER_URL]);
	});

	test("a 3xx without a Location is 502 and creates nothing", async () => {
		const { calls, fetchFn } = mockFetch(
			() => new Response(null, { status: 302 }),
		);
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
		expect(calls.map((call) => call.url)).toEqual([COVER_URL]);
	});

	test("a 3xx with an unparseable Location is 502 and creates nothing", async () => {
		const { calls, fetchFn } = mockFetch(
			() =>
				new Response(null, {
					status: 302,
					headers: { location: "http://[invalid" },
				}),
		);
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
		expect(calls.map((call) => call.url)).toEqual([COVER_URL]);
	});

	test("a chunked body over the cap is cancelled mid-stream and creates nothing", async () => {
		let cancelled = false;
		const chunk = new Uint8Array([1, 2, 3, 4, 5, 6]);
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.enqueue(chunk);
			},
			cancel() {
				cancelled = true;
			},
		});
		const { fetchFn } = mockFetch(
			() =>
				new Response(stream, {
					status: 200,
					headers: { "content-type": "image/jpeg" },
				}),
		);
		const { createCalls, payload } = mockPayload({});
		const result = await importCoverForUser({
			payload,
			user: ADMIN,
			coverUrl: COVER_URL,
			maxBytes: 10,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(createCalls).toHaveLength(0);
		expect(cancelled).toBe(true);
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

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function routedFetch(
	routes: Record<string, () => Response | Promise<Response>>,
) {
	return mockFetch((url) => {
		for (const [needle, handler] of Object.entries(routes)) {
			if (url.includes(needle)) {
				return handler();
			}
		}
		throw new Error(`unexpected fetch: ${url}`);
	});
}

function requestBody(call: CapturedCall): Record<string, unknown> {
	return JSON.parse(String(call.init?.body)) as Record<string, unknown>;
}

const LOOKUP_OK = {
	ok: true,
	httpStatus: 200,
	isbn13: ISBN13,
	title: "A Test Book",
	author: "Jane Doe",
	coverUrl: COVER_URL,
	hasCover: true,
};

const baseSnapshot = {
	isbn: ISBN13,
	title: "",
	bookAuthor: "",
	coverImage: null,
	localeCode: "en",
	localization: { defaultLocale: "en" },
};

describe("fetchIsbnBook", () => {
	test("fills title, author and cover; asserts lookup and import request bodies", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			reviewId: 7,
			fetchFn,
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.hasCover).toBe(true);
		expect(result.patch.filled).toEqual(["title", "bookAuthor", "coverImage"]);
		expect(result.patch.entries.coverImage?.value).toBe(42);
		expect(calls.map((call) => call.url)).toEqual([
			"/api/reviews/isbn-lookup",
			"/api/reviews/import-cover",
		]);
		expect(requestBody(calls[0])).toEqual({ isbn: ISBN13, reviewId: 7 });
		expect(requestBody(calls[1])).toEqual({
			coverUrl: COVER_URL,
			isbn13: ISBN13,
			title: "A Test Book",
			author: "Jane Doe",
			reviewId: 7,
		});
	});

	test("preserves prefilled fields and does not import a cover when one is set", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: {
				...baseSnapshot,
				title: "Mine",
				bookAuthor: "Someone Else",
				coverImage: 9,
			},
			fetchFn,
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.patch.filled).toEqual([]);
		expect(calls).toHaveLength(1);
	});

	test("skips the title outside the default locale but fills author and cover", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: { ...baseSnapshot, localeCode: "de" },
			fetchFn,
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.patch.filled).toEqual(["bookAuthor", "coverImage"]);
		expect(result.patch.entries.title).toBeUndefined();
	});

	test("lookup HTTP failure surfaces the server error and makes no patch", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () =>
				jsonResponse({ ok: false, error: "Book not found" }, 404),
		});
		const result = await fetchIsbnBook({ snapshot: baseSnapshot, fetchFn });
		expect(result).toEqual({ ok: false, error: "Book not found" });
		expect(calls).toHaveLength(1);
	});

	test("malformed lookup results are rejected", async () => {
		const wrongTypes = routedFetch({
			"isbn-lookup": () =>
				jsonResponse({
					ok: true,
					title: 42,
					author: "Jane Doe",
					hasCover: false,
				}),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn: wrongTypes.fetchFn,
		});
		expect(result.ok).toBe(false);
		if (result.ok) {
			throw new Error("expected failure");
		}
		expect(result.error).toContain("unexpected data");

		const notJson = routedFetch({
			"isbn-lookup": () => new Response("not json", { status: 200 }),
		});
		const second = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn: notJson.fetchFn,
		});
		expect(second).toEqual({ ok: false, error: "Lookup failed (200)" });
	});

	test("a thrown lookup fetch reports an unreachable server", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () => {
				throw new Error("network down");
			},
		});
		const result = await fetchIsbnBook({ snapshot: baseSnapshot, fetchFn });
		expect(result).toEqual({
			ok: false,
			error: "Could not reach the server. Please try again.",
		});
	});

	test("cover import failure after a good lookup returns NO patch (FR-6)", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse(
					{ ok: false, error: "Cover download failed. Please try again later" },
					502,
				),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			reviewId: 7,
			fetchFn,
		});
		expect(result).toEqual({
			ok: false,
			error: "Cover download failed. Please try again later",
		});
		expect("patch" in result).toBe(false);
		expect(calls).toHaveLength(2);
		expect(requestBody(calls[1])).toEqual({
			coverUrl: COVER_URL,
			isbn13: ISBN13,
			title: "A Test Book",
			author: "Jane Doe",
			reviewId: 7,
		});
	});

	test("a thrown import fetch fails with the FR-6 message and no patch", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () => {
				throw new Error("network down");
			},
		});
		const result = await fetchIsbnBook({ snapshot: baseSnapshot, fetchFn });
		expect(result).toEqual({
			ok: false,
			error: "Cover import failed — nothing was filled. Please try again.",
		});
		expect("patch" in result).toBe(false);
	});

	test("no-cover success fills text fields and flags hasCover false", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () =>
				jsonResponse({ ...LOOKUP_OK, hasCover: false, coverUrl: null }),
		});
		const result = await fetchIsbnBook({ snapshot: baseSnapshot, fetchFn });
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.hasCover).toBe(false);
		expect(result.patch.filled).toEqual(["title", "bookAuthor"]);
		expect(calls).toHaveLength(1);
	});

	test("nothing-to-fill when every field is already set and there is no cover", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () =>
				jsonResponse({ ...LOOKUP_OK, hasCover: false, coverUrl: null }),
		});
		const result = await fetchIsbnBook({
			snapshot: {
				...baseSnapshot,
				title: "Mine",
				bookAuthor: "Someone Else",
				coverImage: 9,
			},
			fetchFn,
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.patch.filled).toEqual([]);
		expect(result.patch.entries).toEqual({});
	});

	test("empty ISBN short-circuits before any request", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
		});
		const result = await fetchIsbnBook({
			snapshot: { ...baseSnapshot, isbn: "   " },
			fetchFn,
		});
		expect(result).toEqual({ ok: false, error: "Enter an ISBN first" });
		expect(calls).toHaveLength(0);
	});

	test("a title typed during the lookup is preserved by the fresh re-read", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn,
			getFreshSnapshot: () => ({ title: "Typed during fetch" }),
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.patch.filled).toEqual(["bookAuthor", "coverImage"]);
		expect(result.patch.entries.title).toBeUndefined();
	});

	test("a cover picked during the fetch is not overwritten by the imported cover", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		let reads = 0;
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn,
			getFreshSnapshot: () => {
				reads += 1;
				// Empty at the pre-import re-read (import proceeds), then
				// the editor picks a cover while the import is in flight.
				return reads === 1 ? {} : { coverImage: 9 };
			},
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(calls.map((call) => call.url)).toContain(
			"/api/reviews/import-cover",
		);
		expect(result.patch.filled).toEqual(["title", "bookAuthor"]);
		expect(result.patch.entries.coverImage).toBeUndefined();
	});

	test("a cover already picked by the fresh re-read skips the import entirely", async () => {
		const { calls, fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn,
			getFreshSnapshot: () => ({ coverImage: 9 }),
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(calls).toHaveLength(1);
		expect(result.patch.filled).toEqual(["title", "bookAuthor"]);
		expect(result.patch.entries.coverImage).toBeUndefined();
	});

	test("a throwing fresh re-read falls back to the click-time snapshot", async () => {
		const { fetchFn } = routedFetch({
			"isbn-lookup": () => jsonResponse(LOOKUP_OK),
			"import-cover": () =>
				jsonResponse({ ok: true, httpStatus: 200, mediaId: 42 }),
		});
		const result = await fetchIsbnBook({
			snapshot: baseSnapshot,
			fetchFn,
			getFreshSnapshot: () => {
				throw new Error("form gone");
			},
		});
		if (!result.ok) {
			throw new Error(`expected success, got: ${result.error}`);
		}
		expect(result.patch.filled).toEqual(["title", "bookAuthor", "coverImage"]);
	});
});

describe("documentIdToReviewId", () => {
	test("accepts integers and digits-only strings, rejects everything else", () => {
		expect(documentIdToReviewId(7)).toBe(7);
		expect(documentIdToReviewId("7")).toBe(7);
		expect(documentIdToReviewId("7x")).toBeUndefined();
		expect(documentIdToReviewId(1.5)).toBeUndefined();
		expect(documentIdToReviewId(null)).toBeUndefined();
		expect(documentIdToReviewId(undefined)).toBeUndefined();
		expect(documentIdToReviewId({ id: 7 })).toBeUndefined();
	});
});
