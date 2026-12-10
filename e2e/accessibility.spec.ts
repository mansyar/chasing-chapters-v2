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
const PUBLIC_PAGES: Array<{
	name: string;
	path: string;
	ready: (page: Page) => Locator | Locator[];
}> = [
	{
		name: "home",
		path: "/",
		ready: (page) => page.getByRole("main"),
	},
	{
		name: "reviews index",
		path: "/reviews",
		ready: (page) => page.getByRole("main"),
	},
	{
		name: "review detail",
		path: E2E_FIXTURE_REVIEW_PATH,
		// The like button and comment form render on the client; scanning
		// before they mount would miss their markup (`NFR-1`).
		ready: (page) => [
			page.getByRole("main"),
			page.getByRole("button", { name: /heart|like|suka/i }),
			page
				.locator("form")
				.filter({ hasText: /comment|komentar/i })
				.first(),
		],
	},
	{
		name: "reading lists index",
		path: "/reading-lists",
		ready: (page) => page.getByRole("main"),
	},
	{
		name: "reading list detail",
		path: E2E_FIXTURE_READING_LIST_PATH,
		ready: (page) => page.getByRole("main"),
	},
	{
		name: "about",
		path: "/about",
		ready: (page) => page.getByRole("main"),
	},
];

test.describe("accessibility (axe)", () => {
	for (const locale of LOCALES) {
		for (const publicPage of PUBLIC_PAGES) {
			test(`has no axe violations on ${publicPage.name} (${locale})`, async ({
				page,
			}) => {
				const response = await page.goto(localePath(publicPage.path, locale));
				expect(response?.status()).toBe(200);

				await expectNoAxeViolations(page, {
					ready: publicPage.ready(page),
				});
			});
		}
	}
});
