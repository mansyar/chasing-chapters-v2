import { expect, type Locator, type Page, test } from "@playwright/test";
import {
	E2E_FIXTURE_READING_LIST_PATH,
	E2E_FIXTURE_REVIEW_PATH,
} from "../src/lib/e2e-harness";
import { expectNoAxeViolations } from "./fixtures/axe";
import { localePath } from "./fixtures/locale";

const LOCALES = ["en", "id"] as const;

/**
 * Every public page in the app (`src/app/(public)/[locale]/...`), scanned in
 * both locales (`FR-2`, AC-2). The `boom` error route is excluded per spec
 * Assumption A2; the Payload admin is out of scope.
 */
// The layout's language toggle is a client island mounted on every public
// page; gating on it (plus `main` and the helper's settled network) proves
// the layout's client region is in place before axe runs, instead of
// scanning a half-hydrated shell (`NFR-1`). The layout renders no
// `<header>` element, so the toggle is matched by its EN/ID labels.
function headerToggle(page: Page): Locator {
	return page.getByRole("button", { name: /^(EN|ID)$/ }).first();
}

const PUBLIC_PAGES: Array<{
	name: string;
	path: string;
	ready: (page: Page) => Locator | Locator[];
}> = [
	{
		name: "home",
		path: "/",
		// The genre marquee is the home page's client-rendered region.
		ready: (page) => [
			page.getByRole("main"),
			headerToggle(page),
			page.locator('[class*="overflow-hidden"]').first(),
		],
	},
	{
		name: "reviews index",
		path: "/reviews",
		ready: (page) => [page.getByRole("main"), headerToggle(page)],
	},
	{
		name: "review detail",
		path: E2E_FIXTURE_REVIEW_PATH,
		// The like button and comment form render on the client; scanning
		// before they mount would miss their markup (`NFR-1`). Both are
		// scoped to the review `article` so other buttons elsewhere on the
		// page (e.g. future comment actions) cannot satisfy the gate.
		ready: (page) => [
			page.getByRole("main"),
			headerToggle(page),
			page.locator("article").getByRole("button", { name: /like|suka/i }),
			page
				.locator("article")
				.locator("form")
				.filter({ hasText: /comment|komentar/i })
				.first(),
		],
	},
	{
		name: "reading lists index",
		path: "/reading-lists",
		ready: (page) => [page.getByRole("main"), headerToggle(page)],
	},
	{
		name: "reading list detail",
		path: E2E_FIXTURE_READING_LIST_PATH,
		ready: (page) => [page.getByRole("main"), headerToggle(page)],
	},
	{
		name: "about",
		path: "/about",
		ready: (page) => [page.getByRole("main"), headerToggle(page)],
	},
];

test.describe("accessibility (axe)", () => {
	for (const locale of LOCALES) {
		for (const publicPage of PUBLIC_PAGES) {
			test(`has no axe violations on ${publicPage.name} (${locale})`, async ({
				page,
			}) => {
				// Axe analysis plus the helper's readiness waits (including the
				// best-effort networkidle settle) can exceed the default 30s
				// test timeout on a loaded machine; the scan itself is fast,
				// the waiting is not.
				test.setTimeout(120_000);
				const response = await page.goto(localePath(publicPage.path, locale));
				expect(response?.status()).toBe(200);

				await expectNoAxeViolations(page, {
					ready: publicPage.ready(page),
				});
			});
		}
	}
});
