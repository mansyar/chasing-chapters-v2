import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

/**
 * Diff-coverage gate (FR-1..FR-4).
 *
 * Computes the share of *executable* lines added relative to a base ref
 * that the test suite covered, using Bun's lcov coverage report, and fails
 * (exit 1) when the overall diff-coverage is below the threshold (80%).
 *
 * A changed line counts only when the coverage data has a `DA:` entry for
 * that exact line in that file; added lines absent from the `DA:` records
 * of a covered file (comments, blanks) are not executable and do not
 * count. One fail-closed exception (review F2): a logic-bearing source
 * file (see `isLogicBearingSourcePath`) with NO coverage entry at all was
 * never loaded by the suite, so all of its added lines count as changed
 * and uncovered instead of passing vacuously. Zero changed executable
 * lines (docs-only, deletions-only) passes vacuously. Generated files are
 * excluded from the denominator: `src/payload-types.ts` and
 * `src/migrations/**` (Assumption A3).
 *
 * The gate fails closed (FR/NFR-3): missing or malformed coverage data, an
 * unavailable base ref, or an unparsable diff all exit non-zero with an
 * actionable message on stderr. It never exits 0 on an error path.
 *
 * Usage:
 *   bun run src/scripts/coverage-gate.ts --base <ref-or-sha>
 *       [--coverage <lcov-path>] [--threshold <0-100>]
 *       [--diff-file <path>]
 *
 * `--base` is required unless `--diff-file` supplies the unified diff
 * directly (used by the fixtures/tests). The diff is taken from
 * `git diff --find-renames <merge-base>` where the merge base is
 * `git merge-base <base> HEAD` (review F3), so a moving base branch cannot
 * pollute the count with lines this branch never touched; renames are
 * followed and a renamed file's added lines map to its new path.
 * `--coverage` defaults to `coverage/lcov.info`, produced by
 * `bun test --coverage --coverage-reporter=lcov`.
 *
 * Prints a per-file/overall summary table to stdout and, when
 * `$GITHUB_STEP_SUMMARY` is set, appends the same summary as markdown.
 */

export const DEFAULT_THRESHOLD_PERCENT = 80;
export const DEFAULT_COVERAGE_PATH = "coverage/lcov.info";

const EXCLUDED_EXACT_PATHS = new Set(["src/payload-types.ts"]);
const EXCLUDED_PATH_PREFIXES = ["src/migrations/"];

const LOGIC_BEARING_PATH_PREFIXES = [
	"src/lib/",
	"src/hooks/",
	"src/app/actions/",
	"src/collections/",
	"src/scripts/",
];
const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx"];

export interface ChangedFile {
	path: string;
	addedLines: number[];
}

export interface FileDiffCoverage {
	path: string;
	changedExecutableLines: number;
	coveredExecutableLines: number;
	coveragePercent: number | null;
}

export interface DiffCoverageResult {
	files: FileDiffCoverage[];
	totalChangedExecutableLines: number;
	totalCoveredExecutableLines: number;
	overallCoveragePercent: number | null;
	thresholdPercent: number;
	passed: boolean;
	belowThresholdFiles: string[];
}

/** Generated files never count toward the denominator (Assumption A3). */
export function isExcludedPath(path: string): boolean {
	const normalized = normalizePath(path);
	if (EXCLUDED_EXACT_PATHS.has(normalized)) return true;
	return EXCLUDED_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

/** Test files (`*.test.*` or under `__tests__/`) are never diff-counted as logic. */
export function isTestPath(path: string): boolean {
	const normalized = normalizePath(path);
	const baseName = normalized.split("/").pop() ?? normalized;
	return /(?:^|\/)__tests__\//.test(normalized) || baseName.includes(".test.");
}

/**
 * Logic-bearing source files (review F2): `.ts/.tsx/.js/.jsx` under
 * `src/lib`, `src/hooks`, `src/app/actions`, `src/collections`, or
 * non-test `src/scripts`, excluding generated files (A3). For these, a
 * missing coverage entry means the suite never loaded the file, so its
 * added lines must count as changed and uncovered rather than passing
 * vacuously.
 */
export function isLogicBearingSourcePath(path: string): boolean {
	const normalized = normalizePath(path);
	if (isExcludedPath(normalized) || isTestPath(normalized)) return false;
	if (!SOURCE_EXTENSIONS.some((ext) => normalized.endsWith(ext))) {
		return false;
	}
	return LOGIC_BEARING_PATH_PREFIXES.some((prefix) =>
		normalized.startsWith(prefix),
	);
}

function normalizePath(path: string): string {
	let normalized = path.replaceAll("\\", "/");
	while (normalized.startsWith("./")) normalized = normalized.slice(2);
	if (normalized.startsWith("/")) normalized = normalized.slice(1);
	return normalized;
}

function stripDiffPrefix(path: string, prefix: "a" | "b"): string {
	let cleaned = path.trim();
	if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
		cleaned = cleaned.slice(1, -1);
	}
	if (cleaned.startsWith(`${prefix}/`)) cleaned = cleaned.slice(2);
	return normalizePath(cleaned);
}

const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Parse a unified diff into, per new file path, the 1-based line numbers
 * that were added. Renamed files map to their new path and only genuinely
 * added lines are recorded — the whole renamed file is not treated as new.
 * Throws on a malformed hunk header or a hunk whose line counts disagree
 * with its header, so an unparsable diff fails closed instead of silently
 * undercounting.
 */
export function parseUnifiedDiff(diffText: string): ChangedFile[] {
	const files: ChangedFile[] = [];
	let current: ChangedFile | null = null;
	let inHunk = false;
	let oldLinesRemaining = 0;
	let newLinesRemaining = 0;
	let newLineNumber = 0;

	const finishHunk = (): void => {
		if (inHunk && (oldLinesRemaining > 0 || newLinesRemaining > 0)) {
			throw new Error(
				"unparsable diff: hunk line counts do not match the hunk header",
			);
		}
		inHunk = false;
	};

	const finishFile = (): void => {
		finishHunk();
		if (current !== null && current.path !== "") files.push(current);
		current = null;
	};

	for (const line of diffText.split(/\r?\n/)) {
		if (line.startsWith("diff --git ")) {
			finishFile();
			const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
			current = {
				path: match === null ? "" : normalizePath(match[2]),
				addedLines: [],
			};
			continue;
		}
		if (line.startsWith("rename to ")) {
			if (current !== null) {
				current.path = normalizePath(line.slice("rename to ".length));
			}
			continue;
		}
		if (line.startsWith("+++ ")) {
			const target = line.slice(4).trim();
			if (current === null) {
				current = { path: "", addedLines: [] };
			}
			// `/dev/null` marks a deletion: keep the old path, no added lines.
			if (target !== "/dev/null") {
				current.path = stripDiffPrefix(target, "b");
			}
			continue;
		}
		if (line.startsWith("--- ")) {
			if (current === null) {
				const source = line.slice(4).trim();
				current = {
					path: source === "/dev/null" ? "" : stripDiffPrefix(source, "a"),
					addedLines: [],
				};
			}
			continue;
		}
		if (line.startsWith("@@")) {
			finishHunk();
			const match = HUNK_HEADER_PATTERN.exec(line);
			if (match === null) {
				throw new Error(`unparsable diff: malformed hunk header: ${line}`);
			}
			if (current === null) {
				throw new Error("unparsable diff: hunk header outside a file diff");
			}
			oldLinesRemaining = Number(match[2] ?? "1");
			newLinesRemaining = Number(match[4] ?? "1");
			newLineNumber = Number(match[3]);
			inHunk = true;
			continue;
		}
		if (!inHunk || current === null) continue;
		if (line.startsWith("\\")) continue;
		if (line.startsWith("+")) {
			current.addedLines.push(newLineNumber);
			newLineNumber += 1;
			newLinesRemaining -= 1;
		} else if (line.startsWith("-")) {
			oldLinesRemaining -= 1;
		} else {
			// Context line (including a bare empty line inside a hunk).
			newLineNumber += 1;
			newLinesRemaining -= 1;
			oldLinesRemaining -= 1;
		}
		if (oldLinesRemaining < 0 || newLinesRemaining < 0) {
			throw new Error(
				"unparsable diff: hunk body has more lines than its header declares",
			);
		}
		if (oldLinesRemaining === 0 && newLinesRemaining === 0) {
			// Hunk complete: trailing lines (e.g. the diff's final newline)
			// must not be consumed as hunk body.
			inHunk = false;
		}
	}

	finishFile();
	return files;
}

const DA_LINE_PATTERN = /^DA:(\d+),(\d+)(?:,.*)?$/;

/**
 * Parse Bun's lcov report into normalized path -> (line -> hit count).
 * Throws on malformed `DA:` records, `DA:` records outside a file record,
 * or a report with no file records at all, so missing/malformed coverage
 * data fails closed (NFR-3, AC-4).
 */
export function parseLcov(lcovText: string): Map<string, Map<number, number>> {
	const coverage = new Map<string, Map<number, number>>();
	let currentPath: string | null = null;
	let inRecord = false;

	for (const rawLine of lcovText.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (line.startsWith("SF:")) {
			if (inRecord) {
				throw new Error(
					`malformed coverage data: truncated lcov: SF record for ${currentPath ?? ""} is not terminated by end_of_record`,
				);
			}
			const sfPath = line.slice("SF:".length).trim();
			if (sfPath === "") {
				throw new Error("malformed coverage data: empty SF record");
			}
			currentPath = normalizePath(sfPath);
			inRecord = true;
			if (!coverage.has(currentPath)) {
				coverage.set(currentPath, new Map());
			}
			continue;
		}
		if (line.startsWith("DA:")) {
			if (currentPath === null) {
				throw new Error(
					"malformed coverage data: DA record outside a file record",
				);
			}
			const match = DA_LINE_PATTERN.exec(line);
			if (match === null) {
				throw new Error(
					`malformed coverage data: unparseable DA record: ${line}`,
				);
			}
			const hits = coverage.get(currentPath);
			if (hits !== undefined) hits.set(Number(match[1]), Number(match[2]));
			continue;
		}
		if (line === "end_of_record") {
			currentPath = null;
			inRecord = false;
		}
	}

	if (inRecord) {
		throw new Error(
			`malformed coverage data: truncated lcov: SF record for ${currentPath ?? ""} is not terminated by end_of_record`,
		);
	}
	if (coverage.size === 0) {
		throw new Error(
			"malformed coverage data: no file records found (expected lcov `SF:` records)",
		);
	}
	return coverage;
}

/**
 * Find the coverage entry for a diff path. Bun writes `SF:` paths relative
 * to the working directory (with platform separators), so an exact match
 * is tried first and then the longest suffix-compatible key.
 */
function findCoverageEntry(
	path: string,
	coverage: Map<string, Map<number, number>>,
): Map<number, number> | null {
	const normalized = normalizePath(path);
	const exact = coverage.get(normalized);
	if (exact !== undefined) return exact;
	let bestKey: string | null = null;
	for (const key of coverage.keys()) {
		const suffixCompatible =
			normalized.endsWith(`/${key}`) || key.endsWith(`/${normalized}`);
		if (suffixCompatible && (bestKey === null || key.length > bestKey.length)) {
			bestKey = key;
		}
	}
	return bestKey === null ? null : (coverage.get(bestKey) ?? null);
}

/**
 * Join a unified diff with lcov coverage text and compute per-file and
 * overall diff-coverage. Pure over its inputs so the computation is
 * testable without depending on live git state. Throws (fails closed) on
 * malformed coverage data or an unparsable diff.
 */
export function computeDiffCoverage(
	diffText: string,
	lcovText: string,
	thresholdPercent: number = DEFAULT_THRESHOLD_PERCENT,
): DiffCoverageResult {
	if (
		Number.isNaN(thresholdPercent) ||
		thresholdPercent < 0 ||
		thresholdPercent > 100
	) {
		throw new Error(
			`invalid threshold ${thresholdPercent}: expected a number between 0 and 100`,
		);
	}
	const changedFiles = parseUnifiedDiff(diffText);
	const coverage = parseLcov(lcovText);

	const files: FileDiffCoverage[] = [];
	let totalChanged = 0;
	let totalCovered = 0;

	for (const changedFile of changedFiles) {
		if (isExcludedPath(changedFile.path)) continue;
		if (changedFile.addedLines.length === 0) continue;
		const entry = findCoverageEntry(changedFile.path, coverage);
		let changedExecutable = 0;
		let coveredExecutable = 0;
		if (entry !== null) {
			for (const lineNumber of changedFile.addedLines) {
				const hits = entry.get(lineNumber);
				if (hits === undefined) continue;
				changedExecutable += 1;
				if (hits > 0) coveredExecutable += 1;
			}
		} else if (isLogicBearingSourcePath(changedFile.path)) {
			// Review F2: the suite never loaded this logic-bearing source
			// file, so every added line counts as changed and uncovered
			// (fail closed) instead of passing vacuously.
			changedExecutable = changedFile.addedLines.length;
		}
		totalChanged += changedExecutable;
		totalCovered += coveredExecutable;
		files.push({
			path: changedFile.path,
			changedExecutableLines: changedExecutable,
			coveredExecutableLines: coveredExecutable,
			coveragePercent:
				changedExecutable === 0
					? null
					: (coveredExecutable / changedExecutable) * 100,
		});
	}

	const overallCoveragePercent =
		totalChanged === 0 ? null : (totalCovered / totalChanged) * 100;
	const belowThresholdFiles = files
		.filter(
			(file) =>
				file.coveragePercent !== null &&
				file.coveragePercent < thresholdPercent,
		)
		.map((file) => file.path);

	return {
		files,
		totalChangedExecutableLines: totalChanged,
		totalCoveredExecutableLines: totalCovered,
		overallCoveragePercent,
		thresholdPercent,
		passed:
			overallCoveragePercent === null ||
			overallCoveragePercent >= thresholdPercent,
		belowThresholdFiles,
	};
}

function formatPercent(percent: number | null): string {
	return percent === null ? "—" : `${percent.toFixed(1)}%`;
}

/** Plain-text summary table printed to stdout. */
export function formatTextSummary(result: DiffCoverageResult): string {
	const verdict = result.passed ? "PASS" : "FAIL";
	const lines: string[] = [
		`Coverage gate (threshold ${result.thresholdPercent}%): ${verdict}`,
	];
	if (result.totalChangedExecutableLines === 0) {
		lines.push("No changed executable lines — vacuous pass (0 changed lines).");
		return lines.join("\n");
	}
	const pathWidth = Math.max(
		"File".length,
		...result.files.map((file) => file.path.length),
	);
	lines.push(`${"File".padEnd(pathWidth)}  Changed  Covered  Coverage`);
	for (const file of result.files) {
		lines.push(
			`${file.path.padEnd(pathWidth)}  ${String(file.changedExecutableLines).padStart(7)}  ${String(file.coveredExecutableLines).padStart(7)}  ${formatPercent(file.coveragePercent).padStart(8)}`,
		);
	}
	lines.push(
		`${"Overall".padEnd(pathWidth)}  ${String(result.totalChangedExecutableLines).padStart(7)}  ${String(result.totalCoveredExecutableLines).padStart(7)}  ${formatPercent(result.overallCoveragePercent).padStart(8)}`,
	);
	if (!result.passed && result.belowThresholdFiles.length > 0) {
		lines.push(`Files below gate: ${result.belowThresholdFiles.join(", ")}`);
	}
	return lines.join("\n");
}

/** Markdown summary appended to `$GITHUB_STEP_SUMMARY` (FR-4). */
export function formatMarkdownSummary(result: DiffCoverageResult): string {
	const verdict = result.passed ? "PASS" : "FAIL";
	const lines: string[] = [
		`### Coverage gate: ${verdict} (threshold ${result.thresholdPercent}%)`,
		"",
	];
	if (result.totalChangedExecutableLines === 0) {
		lines.push(
			"No changed executable lines — vacuous pass (0 changed lines).",
			"",
		);
		return lines.join("\n");
	}
	lines.push(
		"| File | Changed executable lines | Covered | Coverage |",
		"| --- | ---: | ---: | ---: |",
	);
	for (const file of result.files) {
		lines.push(
			`| \`${file.path}\` | ${file.changedExecutableLines} | ${file.coveredExecutableLines} | ${formatPercent(file.coveragePercent)} |`,
		);
	}
	lines.push(
		"",
		`**Overall:** ${result.totalCoveredExecutableLines}/${result.totalChangedExecutableLines} changed executable lines covered (${formatPercent(result.overallCoveragePercent)})`,
	);
	if (!result.passed && result.belowThresholdFiles.length > 0) {
		lines.push(
			"",
			`Files below gate: ${result.belowThresholdFiles
				.map((path) => `\`${path}\``)
				.join(", ")}`,
		);
	}
	lines.push("");
	return lines.join("\n");
}

interface GateOptions {
	base: string | null;
	coveragePath: string;
	diffFile: string | null;
	thresholdPercent: number;
}

function parseArgs(argv: string[]): GateOptions {
	const options: GateOptions = {
		base: null,
		coveragePath: DEFAULT_COVERAGE_PATH,
		diffFile: null,
		thresholdPercent: DEFAULT_THRESHOLD_PERCENT,
	};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		const [flag, inlineValue] = arg.split("=", 2);
		const value = (): string => {
			const resolved = inlineValue ?? argv[index + 1];
			if (
				resolved === undefined ||
				resolved === "" ||
				resolved.startsWith("--")
			) {
				throw new Error(`missing value for ${flag}`);
			}
			if (inlineValue === undefined) index += 1;
			return resolved;
		};
		switch (flag) {
			case "--base":
				options.base = value();
				break;
			case "--coverage":
				options.coveragePath = value();
				break;
			case "--diff-file":
				options.diffFile = value();
				break;
			case "--threshold":
				options.thresholdPercent = Number(value());
				break;
			default:
				throw new Error(
					`unknown argument: ${arg} (expected --base, --coverage, --diff-file, or --threshold)`,
				);
		}
	}
	return options;
}

function readCoverageText(coveragePath: string): string {
	try {
		return readFileSync(coveragePath, "utf8");
	} catch {
		throw new Error(
			`coverage data not found at ${coveragePath}; run \`bun test --coverage --coverage-reporter=lcov\` first (see P1.T1.1 probe in the phase evidence)`,
		);
	}
}

function readDiffText(options: GateOptions): string {
	if (options.diffFile !== null) {
		try {
			return readFileSync(options.diffFile, "utf8");
		} catch {
			throw new Error(`diff file not found at ${options.diffFile}`);
		}
	}
	if (options.base === null) {
		throw new Error(
			"no base ref given; pass --base <ref-or-sha> (or --diff-file <path> for a fixture diff)",
		);
	}
	try {
		execFileSync("git", ["rev-parse", "--verify", `${options.base}^{commit}`], {
			stdio: "pipe",
		});
	} catch {
		throw new Error(
			`base ref unavailable: ${options.base} (fetch the base branch, e.g. actions/checkout with fetch-depth: 0 in CI)`,
		);
	}
	// Review F3: diff against the merge base of <base> and HEAD, not the
	// (possibly advanced) base tip, so changes that landed on the base
	// branch after this branch diverged cannot pollute the count. In CI
	// the merge base of the PR base sha and the merge commit is the base
	// sha itself, so behavior there is unchanged.
	let mergeBase = "";
	try {
		mergeBase = execFileSync("git", ["merge-base", options.base, "HEAD"], {
			encoding: "utf8",
		}).trim();
	} catch {
		mergeBase = "";
	}
	if (mergeBase === "") {
		throw new Error(
			`could not resolve merge base for base ref ${options.base} against HEAD (no common ancestor? is HEAD checked out?)`,
		);
	}
	try {
		return execFileSync(
			"git",
			["diff", "--no-color", "--find-renames", "-U3", mergeBase],
			{ encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
		);
	} catch {
		throw new Error(
			`could not compute the diff against base ref ${options.base}; is this a git checkout?`,
		);
	}
}

function appendStepSummary(
	markdown: string,
	env: Record<string, string | undefined>,
): void {
	const summaryPath = env.GITHUB_STEP_SUMMARY;
	if (summaryPath === undefined || summaryPath === "") return;
	appendFileSync(summaryPath, `${markdown}\n`, "utf8");
}

/**
 * Run the gate CLI flow in-process and return the exit code (0 = pass,
 * 1 = fail or error) instead of calling `process.exit`, so tests can
 * exercise the argument parsing, file reading, `$GITHUB_STEP_SUMMARY`
 * append, and stdout/stderr output directly. `main()` below delegates
 * here with `process.argv`/`process.env`, preserving identical
 * observable behavior.
 */
export function runGate(
	argv: string[],
	env: Record<string, string | undefined>,
): number {
	try {
		const options = parseArgs(argv);
		const lcovText = readCoverageText(options.coveragePath);
		const diffText = readDiffText(options);
		const result = computeDiffCoverage(
			diffText,
			lcovText,
			options.thresholdPercent,
		);
		console.log(formatTextSummary(result));
		appendStepSummary(formatMarkdownSummary(result), env);
		if (!result.passed) {
			console.error(
				`coverage-gate: FAIL — diff-coverage ${formatPercent(result.overallCoveragePercent)} is below the ${result.thresholdPercent}% threshold. Files below gate: ${result.belowThresholdFiles.join(", ") || "(overall below threshold)"}. Add tests covering the changed executable lines listed above.`,
			);
			return 1;
		}
		return 0;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error(`coverage-gate: error: ${message}`);
		try {
			appendStepSummary(
				`### Coverage gate: FAILED TO RUN\n\n\`${message}\`\n`,
				env,
			);
		} catch {
			// The non-zero return below is the fail-closed signal regardless.
		}
		return 1;
	}
}

function main(): void {
	process.exit(runGate(process.argv.slice(2), process.env));
}

if (import.meta.main) {
	main();
}
