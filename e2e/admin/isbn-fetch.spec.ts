import { expect, type Page, test } from "@playwright/test";
import {
	E2E_FIXTURE_COVER,
	E2E_FIXTURE_DRAFT_REVIEW,
	E2E_FIXTURE_REVIEW,
} from "../../src/lib/e2e-harness";
import {
	getReviewIdBySlug,
	loginAsFixtureAdmin,
	REVIEWS_ADMIN_PATH,
} from "../fixtures/admin-session";

/**
 * The admin "Fetch by ISBN" button against the real panel (`FR-1`/`FR-4`):
 * the lookup and cover-import endpoints are intercepted (`page.route`), so
 * the spec proves the button's wiring (fill-empties dispatch, save, reload)
 * without any network call to Open Library. The intercepted import returns
 * the seeded fixture cover's media id, resolved through the REST API.
 *
 * Case 1 clears the draft fixture's title/author/cover in the form (nothing
 * is saved by the clearing), clicks Fetch, saves, reloads, and asserts the
 * fetched values persisted. Case 2 opens the live fixture review whose
 * fields are already set and asserts the fetch preserves them and never
 * calls the import endpoint. The specs mutate only the draft fixture, and
 * the global setup reseeds it on the next run; this project is chained last
 * (`admin-isbn-fetch` after `admin-review-schedule`) for the same shared
 * session reason as the other admin specs.
 */

const ISBN_TYPED = "9780306406157";
const FETCHED_TITLE = "Fetched From Open Library";
const FETCHED_AUTHOR = "Open Library Author";
const FETCHED_COVER_URL =
	"https://covers.openlibrary.org/b/isbn/9780306406157-L.jpg";

/** Resolves the seeded fixture cover's media id through the REST API. */
async function getFixtureCoverMediaId(page: Page): Promise<number> {
	const params = new URLSearchParams();
	params.set("where[alt][equals]", E2E_FIXTURE_COVER.alt);
	params.set("limit", "1");
	params.set("depth", "0");
	const response = await page.request.get(`/api/media?${params.toString()}`);
	if (!response.ok()) {
		throw new Error(
			`Could not resolve the fixture cover: ${response.status()}`,
		);
	}
	const body = (await response.json()) as {
		docs?: Array<{ id?: number | string }>;
	};
	const id = body.docs?.[0]?.id;
	if (id === undefined) {
		throw new Error("The fixture cover was not found");
	}
	return Number(id);
}

/**
 * Intercepts the button's two endpoint calls. The lookup answers with the
 * fetched book; the import answers with `mediaId` and records that it ran
 * by pushing onto `importCoverCalls`.
 */
async function interceptFetchEndpoints(
	page: Page,
	mediaId: number,
	importCoverCalls: string[],
): Promise<void> {
	await page.route("**/api/reviews/isbn-lookup", async (route) => {
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({
				ok: true,
				httpStatus: 200,
				isbn13: ISBN_TYPED,
				title: FETCHED_TITLE,
				author: FETCHED_AUTHOR,
				coverUrl: FETCHED_COVER_URL,
				hasCover: true,
			}),
		});
	});
	await page.route("**/api/reviews/import-cover", async (route) => {
		importCoverCalls.push(route.request().url());
		await route.fulfill({
			status: 200,
			contentType: "application/json",
			body: JSON.stringify({ ok: true, httpStatus: 200, mediaId }),
		});
	});
}

test.describe("Fetch by ISBN in the admin", () => {
	test.describe.configure({ mode: "serial" });
	// A login plus two edit views: the admin panel is slow to hydrate on a
	// cold server, so the same room as the other admin specs.
	test.setTimeout(120_000);

	test("fills empty title, author and cover, then persists them on save", async ({
		page,
	}) => {
		await loginAsFixtureAdmin(page);
		const mediaId = await getFixtureCoverMediaId(page);
		const importCoverCalls: string[] = [];
		await interceptFetchEndpoints(page, mediaId, importCoverCalls);

		const draftId = await getReviewIdBySlug(
			page,
			E2E_FIXTURE_DRAFT_REVIEW.slug,
		);
		await page.goto(`${REVIEWS_ADMIN_PATH}/${draftId}`);

		// Empty the three fields the fetch fills. The cover's remove button
		// is server-rendered before React hydrates, so (like the schedule
		// spec's clear button) click until the field actually empties.
		// Label locators, not `#field-*` wrappers: the localized title field
		// renders under a per-locale wrapper id, so `#field-title input`
		// never resolves (CI run 48489125402 timed out on it). The labels
		// below are the ones proven against the real panel.
		const titleInput = page.getByLabel("Title").first();
		const authorInput = page.getByLabel("Book Author").first();
		const coverField = page.locator("#field-coverImage");
		await titleInput.fill("");
		await authorInput.fill("");
		await expect(async () => {
			await coverField.locator(".upload-relationship-details__remove").click();
			await expect(coverField).not.toContainText(E2E_FIXTURE_COVER.filename, {
				timeout: 1_000,
			});
		}).toPass();

		await page.getByLabel("ISBN").first().fill(ISBN_TYPED);
		await page.getByRole("button", { name: "Fetch by ISBN" }).click();

		await expect(titleInput).toHaveValue(FETCHED_TITLE);
		await expect(authorInput).toHaveValue(FETCHED_AUTHOR);
		await expect(coverField).toContainText(E2E_FIXTURE_COVER.filename);
		await expect(
			page.getByText("Filled title, bookAuthor, coverImage"),
		).toBeVisible();
		expect(importCoverCalls).toHaveLength(1);

		// Save Draft, await the update response, reload, and prove persistence.
		const saveResponse = page.waitForResponse(
			(response) =>
				response.url().includes("/api/reviews/") &&
				(response.request().method() === "PATCH" ||
					response.request().method() === "POST"),
		);
		await page.getByRole("button", { name: "Save Draft" }).click();
		const saveResult = await saveResponse;
		expect(saveResult.ok()).toBe(true);
		await page.goto(`${REVIEWS_ADMIN_PATH}/${draftId}`);
		await expect(page.getByLabel("Title").first()).toHaveValue(FETCHED_TITLE);
		await expect(page.getByLabel("Book Author").first()).toHaveValue(
			FETCHED_AUTHOR,
		);
		await expect(page.getByLabel("ISBN").first()).toHaveValue(ISBN_TYPED);
		await expect(page.locator("#field-coverImage")).toContainText(
			E2E_FIXTURE_COVER.filename,
		);
	});

	test("preserves prefilled fields and never imports a cover", async ({
		page,
	}) => {
		await loginAsFixtureAdmin(page);
		const mediaId = await getFixtureCoverMediaId(page);
		const importCoverCalls: string[] = [];
		await interceptFetchEndpoints(page, mediaId, importCoverCalls);

		const reviewId = await getReviewIdBySlug(page, E2E_FIXTURE_REVIEW.slug);
		await page.goto(`${REVIEWS_ADMIN_PATH}/${reviewId}`);

		const titleInput = page.getByLabel("Title").first();
		const authorInput = page.getByLabel("Book Author").first();
		await expect(titleInput).toHaveValue(E2E_FIXTURE_REVIEW.title);
		await expect(authorInput).toHaveValue(E2E_FIXTURE_REVIEW.bookAuthor);

		await page.getByLabel("ISBN").first().fill(ISBN_TYPED);
		await page.getByRole("button", { name: "Fetch by ISBN" }).click();

		await expect(
			page.getByText(/Nothing to fill — the book details are already set/),
		).toBeVisible();
		await expect(titleInput).toHaveValue(E2E_FIXTURE_REVIEW.title);
		await expect(authorInput).toHaveValue(E2E_FIXTURE_REVIEW.bookAuthor);
		expect(importCoverCalls).toHaveLength(0);
	});
});
