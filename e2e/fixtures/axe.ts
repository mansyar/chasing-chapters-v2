import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Shared axe scanning for the public-page accessibility specs (`FR-1`, AC-1).
 *
 * Every scan runs the WCAG 2.0/2.1 A+AA rule sets and asserts zero
 * violations, so any regression fails the E2E job like the hand-checked
 * accessibility specs before it (`FR-3`). Violations are formatted as rule
 * id, impact, and element targets so a failure names what to fix without
 * re-running axe by hand.
 */
export const AXE_TAGS: string[] = ["wcag2a", "wcag2aa"];

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;
type AxeViolation = AxeResults["violations"][number];
type AxeTarget = AxeViolation["nodes"][number]["target"];

export type AxeScanOptions = {
	/**
	 * Locators that must be visible before axe runs. Pages with
	 * client-rendered content (the review detail like button and comment
	 * form) pass theirs here, so axe never scans a half-rendered page and
	 * reports false negatives (`NFR-1`).
	 */
	ready?: Locator | Locator[];
};

/** One selector per frame the violating node lives in, joined for shadow DOM. */
function formatTarget(target: AxeTarget): string {
	return target
		.map((selector) =>
			Array.isArray(selector) ? selector.join(" ") : selector,
		)
		.join(" ");
}

/** A readable one-line-per-node report: rule id, impact, and element targets. */
export function formatViolations(violations: AxeViolation[]): string {
	if (violations.length === 0) {
		return "No axe violations.";
	}

	const lines: string[] = [];

	for (const violation of violations) {
		const impact = violation.impact ?? "unknown";
		lines.push(
			`[${impact}] ${violation.id}: ${violation.help} (${violation.helpUrl})`,
		);
		for (const node of violation.nodes) {
			lines.push(`  - ${formatTarget(node.target)}`);
		}
	}

	return lines.join("\n");
}

/**
 * Waits for the rendered page the sibling specs wait for: DOM ready, network
 * settled (best effort - long-lived connections must not stall the scan),
 * and any caller-supplied client-rendered locators visible.
 */
async function waitForPageReadiness(
	page: Page,
	options: AxeScanOptions = {},
): Promise<void> {
	await page.waitForLoadState("domcontentloaded");
	await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {
		// A page that keeps a connection open never reaches network idle; the
		// readiness locators below are the real gate for its rendered content.
	});

	const ready: Locator[] = options.ready
		? Array.isArray(options.ready)
			? options.ready
			: [options.ready]
		: [];
	for (const locator of ready) {
		await expect(locator).toBeVisible();
	}
}

/** Runs axe over the rendered page with the WCAG A+AA tags. */
export async function analyzePage(
	page: Page,
	options: AxeScanOptions = {},
): Promise<AxeResults> {
	await waitForPageReadiness(page, options);

	return new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
}

/** Asserts the rendered page has no axe violations (`FR-3`, AC-3). */
export async function expectNoAxeViolations(
	page: Page,
	options: AxeScanOptions = {},
): Promise<void> {
	const results = await analyzePage(page, options);

	expect(results.violations, formatViolations(results.violations)).toEqual([]);
}
