import { describe, expect, test } from "bun:test";
import type { Payload } from "payload";
import {
	handleIsbnLookupRequest,
	type IsbnLookupRequestLike,
	type LookupUser,
	lookupBookByIsbn,
	lookupBookForUser,
} from "../open-library";

const ISBN13 = "9780306406157";
const LARGE_COVER = "https://covers.openlibrary.org/b/id/12345-L.jpg";
const MEDIUM_COVER = "https://covers.openlibrary.org/b/id/12345-M.jpg";

function bookRecord(overrides: Record<string, unknown> = {}) {
	return {
		title: "A Test Book",
		authors: [{ name: "Jane Doe" }, { name: "John Smith" }],
		cover: { small: LARGE_COVER, medium: MEDIUM_COVER, large: LARGE_COVER },
		...overrides,
	};
}

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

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
		const url = String(input);
		calls.push({ url, init });
		return handler(url);
	};
	return { calls, fetchFn: impl as unknown as typeof fetch };
}

function bookFetch(overrides: Record<string, unknown> = {}) {
	return mockFetch(() =>
		jsonResponse({ [`ISBN:${ISBN13}`]: bookRecord(overrides) }),
	);
}

function mockPayload(reviews: Record<number, { author: number }>) {
	const calls: Array<{ id: number }> = [];
	const impl = {
		findByID: async (args: { id: number }) => {
			calls.push({ id: args.id });
			const review = reviews[args.id];
			if (review === undefined) {
				throw new Error("not found");
			}
			return { id: args.id, author: review.author };
		},
	};
	return { calls, payload: impl as unknown as Payload };
}

const ADMIN: LookupUser = { id: 1, role: "admin" };
const WRITER: LookupUser = { id: 2, role: "writer" };

describe("lookupBookByIsbn success mapping", () => {
	test("maps title, joined authors, and the largest cover (AC-4)", async () => {
		const { calls, fetchFn } = bookFetch();
		const result = await lookupBookByIsbn("978-0-306-40615-7", { fetchFn });

		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toBe(
			`https://openlibrary.org/api/books?bibkeys=ISBN:${ISBN13}&jscmd=data&format=json`,
		);
		expect(result).toMatchObject({
			ok: true,
			httpStatus: 200,
			isbn13: ISBN13,
			normalizedIsbn: ISBN13,
			title: "A Test Book",
			authors: ["Jane Doe", "John Smith"],
			author: "Jane Doe, John Smith",
			coverUrl: LARGE_COVER,
			coverId: 12345,
			hasCover: true,
		});
		expect(result.warningCode).toBeUndefined();
		expect(result.book?.title).toBe("A Test Book");
	});

	test("converts ISBN-10 input to an ISBN-13 lookup", async () => {
		const { calls, fetchFn } = bookFetch();
		const result = await lookupBookByIsbn("0-306-40615-2", { fetchFn });

		expect(calls[0]?.url).toContain(`bibkeys=ISBN:${ISBN13}`);
		expect(result.normalizedIsbn).toBe("0306406152");
		expect(result.isbn13).toBe(ISBN13);
		expect(result.ok).toBe(true);
	});

	test("passes an abort signal so the fetch is time-bounded", async () => {
		const { calls, fetchFn } = bookFetch();
		await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(calls[0]?.init?.signal).toBeInstanceOf(AbortSignal);
	});

	test("falls back to smaller covers when larger ones are missing or off-host", async () => {
		const { fetchFn } = bookFetch({
			cover: {
				large: "https://evil.example/b/id/999-L.jpg",
				medium: MEDIUM_COVER,
			},
		});
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result.coverUrl).toBe(MEDIUM_COVER);
		expect(result.coverId).toBe(12345);
		expect(result.hasCover).toBe(true);
	});

	test("falls back past userinfo-bearing covers to a clean smaller one", async () => {
		const { fetchFn } = bookFetch({
			cover: {
				large:
					"https://attacker:covers.openlibrary.org@covers.openlibrary.org/b/id/999-L.jpg",
				medium: MEDIUM_COVER,
			},
		});
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result.coverUrl).toBe(MEDIUM_COVER);

		const onlyUserinfo = bookFetch({
			cover: {
				large: "https://user@covers.openlibrary.org/b/id/999-L.jpg",
			},
		});
		const rejected = await lookupBookByIsbn(ISBN13, {
			fetchFn: onlyUserinfo.fetchFn,
		});
		expect(rejected.coverUrl).toBeNull();
		expect(rejected.warningCode).toBe("no_cover");
	});

	test("returns metadata with a no_cover warning when the record has no cover", async () => {
		const { fetchFn } = bookFetch({ cover: undefined });
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });

		expect(result.ok).toBe(true);
		expect(result.warningCode).toBe("no_cover");
		expect(result.title).toBe("A Test Book");
		expect(result.author).toBe("Jane Doe, John Smith");
		expect(result.coverUrl).toBeNull();
		expect(result.coverId).toBeNull();
		expect(result.hasCover).toBe(false);
	});

	test("treats only off-host covers as no cover", async () => {
		const { fetchFn } = bookFetch({
			cover: { large: "https://evil.example/b/id/999-L.jpg" },
		});
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result.ok).toBe(true);
		expect(result.warningCode).toBe("no_cover");
		expect(result.coverUrl).toBeNull();
	});

	test("tolerates records without authors", async () => {
		const { fetchFn } = bookFetch({ authors: undefined });
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result.ok).toBe(true);
		expect(result.authors).toEqual([]);
		expect(result.author).toBe("");
	});
});

describe("lookupBookByIsbn typed failures", () => {
	test("rejects an invalid ISBN before any fetch", async () => {
		const { calls, fetchFn } = bookFetch();
		for (const bad of ["9780306406158", "nonsense", "", null, 42]) {
			const result = await lookupBookByIsbn(bad, { fetchFn });
			expect(result).toMatchObject({
				ok: false,
				httpStatus: 400,
				errorCode: "invalid_isbn",
			});
		}
		expect(calls).toHaveLength(0);
	});

	test("reports not_found for an empty Books API response", async () => {
		const { fetchFn } = mockFetch(() => jsonResponse({}));
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 404,
			errorCode: "not_found",
		});
	});

	test("reports not_found on an upstream 404", async () => {
		const { fetchFn } = mockFetch(() => jsonResponse({}, 404));
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 404,
			errorCode: "not_found",
		});
	});

	test("reports upstream_failure on a non-OK upstream status", async () => {
		const { fetchFn } = mockFetch(() => jsonResponse({}, 500));
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
	});

	test("reports upstream_failure when fetch throws (including timeout)", async () => {
		const { fetchFn } = mockFetch(async () => {
			throw new Error("The operation timed out");
		});
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
		expect(result.error).toContain("Open Library lookup failed");
	});

	test("reports upstream_failure for unreadable JSON", async () => {
		const { fetchFn } = mockFetch(() => new Response("not json"));
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
	});

	test("reports upstream_failure when the record has no title", async () => {
		const { fetchFn } = bookFetch({ title: undefined });
		const result = await lookupBookByIsbn(ISBN13, { fetchFn });
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 502,
			errorCode: "upstream_failure",
		});
	});
});

describe("lookupBookForUser authorization (AC-6)", () => {
	test("rejects unauthenticated callers before validating or fetching", async () => {
		const { calls, fetchFn } = bookFetch();
		const result = await lookupBookForUser({
			user: null,
			isbn: "garbage",
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 401,
			errorCode: "unauthorized",
		});
		expect(calls).toHaveLength(0);
	});

	test("rejects roles other than admin/writer", async () => {
		const { calls, fetchFn } = bookFetch();
		const result = await lookupBookForUser({
			user: { id: 9, role: "reader" },
			isbn: ISBN13,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 403,
			errorCode: "forbidden",
		});
		expect(calls).toHaveLength(0);
	});

	test("allows admin and writer lookups without a review (create flow)", async () => {
		for (const user of [ADMIN, WRITER]) {
			const { fetchFn } = bookFetch();
			const result = await lookupBookForUser({ user, isbn: ISBN13, fetchFn });
			expect(result.ok).toBe(true);
		}
	});

	test("a writer may look up against their own review only", async () => {
		const { payload, calls: payloadCalls } = mockPayload({
			7: { author: WRITER.id },
			8: { author: 999 },
		});
		const own = bookFetch();
		const ownResult = await lookupBookForUser({
			payload,
			user: WRITER,
			isbn: ISBN13,
			reviewId: 7,
			fetchFn: own.fetchFn,
		});
		expect(ownResult.ok).toBe(true);
		expect(payloadCalls).toEqual([{ id: 7 }]);

		const other = bookFetch();
		const otherResult = await lookupBookForUser({
			payload,
			user: WRITER,
			isbn: ISBN13,
			reviewId: 8,
			fetchFn: other.fetchFn,
		});
		expect(otherResult).toMatchObject({
			ok: false,
			httpStatus: 403,
			errorCode: "forbidden",
		});
		expect(other.calls).toHaveLength(0);
	});

	test("an admin may look up against any review", async () => {
		const { payload } = mockPayload({ 8: { author: 999 } });
		const { fetchFn } = bookFetch();
		const result = await lookupBookForUser({
			payload,
			user: ADMIN,
			isbn: ISBN13,
			reviewId: 8,
			fetchFn,
		});
		expect(result.ok).toBe(true);
	});

	test("reports a missing review as review_not_found without fetching", async () => {
		const { payload } = mockPayload({});
		const { calls, fetchFn } = bookFetch();
		const result = await lookupBookForUser({
			payload,
			user: ADMIN,
			isbn: ISBN13,
			reviewId: 99,
			fetchFn,
		});
		expect(result).toMatchObject({
			ok: false,
			httpStatus: 404,
			errorCode: "review_not_found",
		});
		expect(calls).toHaveLength(0);
	});

	test.each(["7", 0, -1, 1.5])(
		"rejects a malformed reviewId %j without touching payload or fetch",
		async (reviewId) => {
			const { payload, calls: payloadCalls } = mockPayload({
				7: { author: WRITER.id },
			});
			const { calls, fetchFn } = bookFetch();
			const result = await lookupBookForUser({
				payload,
				user: ADMIN,
				isbn: ISBN13,
				reviewId,
				fetchFn,
			});
			expect(result).toMatchObject({
				ok: false,
				httpStatus: 400,
				errorCode: "invalid_request",
			});
			expect(payloadCalls).toHaveLength(0);
			expect(calls).toHaveLength(0);
		},
	);
});

describe("handleIsbnLookupRequest (Reviews endpoint adapter)", () => {
	function lookupRequest(
		overrides: Partial<IsbnLookupRequestLike> = {},
	): IsbnLookupRequestLike {
		return {
			user: ADMIN,
			json: async () => ({ isbn: ISBN13 }),
			...overrides,
		};
	}

	test("rejects an invalid JSON body without fetching", async () => {
		const { calls, fetchFn } = bookFetch();
		const response = await handleIsbnLookupRequest(
			lookupRequest({
				json: async () => {
					throw new Error("Unexpected token");
				},
			}),
			{ fetchFn },
		);
		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			ok: false,
			httpStatus: 400,
			errorCode: "invalid_request",
			error: "Invalid JSON body",
		});
		expect(calls).toHaveLength(0);
	});

	test("rejects non-object bodies without fetching", async () => {
		const bodies: unknown[] = ["text", 42, null, [1, 2], undefined];
		for (const body of bodies) {
			const { calls, fetchFn } = bookFetch();
			const response = await handleIsbnLookupRequest(
				lookupRequest({ json: async () => body }),
				{ fetchFn },
			);
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({
				ok: false,
				httpStatus: 400,
				errorCode: "invalid_request",
				error: "Expected a JSON body with an isbn",
			});
			expect(calls).toHaveLength(0);
		}
	});

	test("delegates a successful lookup and mirrors the result as HTTP 200", async () => {
		const { calls, fetchFn } = bookFetch();
		const response = await handleIsbnLookupRequest(
			lookupRequest({ json: async () => ({ isbn: "978-0-306-40615-7" }) }),
			{ fetchFn },
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			ok: true,
			httpStatus: 200,
			isbn13: ISBN13,
			title: "A Test Book",
			authors: ["Jane Doe", "John Smith"],
			author: "Jane Doe, John Smith",
			coverUrl: LARGE_COVER,
			coverId: 12345,
			hasCover: true,
		});
		expect(calls).toHaveLength(1);
		expect(calls[0]?.url).toContain(`bibkeys=ISBN:${ISBN13}`);
	});

	test("falls back to a pre-parsed body and the isbn13 alias", async () => {
		const { fetchFn } = bookFetch();
		const response = await handleIsbnLookupRequest(
			lookupRequest({ json: undefined, body: { isbn13: ISBN13 } }),
			{ fetchFn },
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			ok: true,
			title: "A Test Book",
		});
	});

	test("passes reviewId through (id alias) for the writer-own-review guard", async () => {
		const { payload, calls: payloadCalls } = mockPayload({
			7: { author: WRITER.id },
		});
		const { fetchFn } = bookFetch();
		const response = await handleIsbnLookupRequest(
			lookupRequest({
				payload,
				user: WRITER,
				json: async () => ({ isbn: ISBN13, id: 7 }),
			}),
			{ fetchFn },
		);
		expect(response.status).toBe(200);
		expect(payloadCalls).toEqual([{ id: 7 }]);
	});

	test("passes auth and validation errors through without fetching", async () => {
		const unauthenticated = bookFetch();
		const unauthorized = await handleIsbnLookupRequest(
			lookupRequest({ user: null }),
			{ fetchFn: unauthenticated.fetchFn },
		);
		expect(unauthorized.status).toBe(401);
		expect(await unauthorized.json()).toMatchObject({
			ok: false,
			httpStatus: 401,
			errorCode: "unauthorized",
		});
		expect(unauthenticated.calls).toHaveLength(0);

		const { payload } = mockPayload({ 8: { author: 999 } });
		const forbiddenFetch = bookFetch();
		const forbidden = await handleIsbnLookupRequest(
			lookupRequest({
				payload,
				user: WRITER,
				json: async () => ({ isbn: ISBN13, reviewId: 8 }),
			}),
			{ fetchFn: forbiddenFetch.fetchFn },
		);
		expect(forbidden.status).toBe(403);
		expect(await forbidden.json()).toMatchObject({
			ok: false,
			httpStatus: 403,
			errorCode: "forbidden",
		});
		expect(forbiddenFetch.calls).toHaveLength(0);

		const invalidFetch = bookFetch();
		const invalid = await handleIsbnLookupRequest(
			lookupRequest({ json: async () => ({ isbn: "9780306406158" }) }),
			{ fetchFn: invalidFetch.fetchFn },
		);
		expect(invalid.status).toBe(400);
		expect(await invalid.json()).toMatchObject({
			ok: false,
			httpStatus: 400,
			errorCode: "invalid_isbn",
		});
		expect(invalidFetch.calls).toHaveLength(0);
	});
});
