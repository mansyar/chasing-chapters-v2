import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	computeDiffCoverage,
	formatMarkdownSummary,
	formatTextSummary,
	isExcludedPath,
	isLogicBearingSourcePath,
	parseLcov,
	parseUnifiedDiff,
	runGate,
} from "../coverage-gate";

function diffFor(body: string): string {
	return `diff --git a/src/lib/example.ts b/src/lib/example.ts
--- a/src/lib/example.ts
+++ b/src/lib/example.ts
${body}`;
}

function lcovFor(
	entries: Array<[number, number]>,
	path = "src/lib/example.ts",
): string {
	const das = entries.map(([line, hits]) => `DA:${line},${hits}`).join("\n");
	return `TN:
SF:${path}
${das}
LF:${entries.length}
end_of_record
`;
}

describe("computeDiffCoverage", () => {
	test("fails when diff-coverage is below the 80% threshold (AC-1)", () => {
		const diff = diffFor(`@@ -1,1 +1,4 @@
 const a = 1;
+const b = 2;
+const c = 3;
+const d = 4;`);
		const result = computeDiffCoverage(
			diff,
			lcovFor([
				[3, 1],
				[4, 0],
			]),
		);
		expect(result.totalChangedExecutableLines).toBe(2);
		expect(result.totalCoveredExecutableLines).toBe(1);
		expect(result.overallCoveragePercent).toBe(50);
		expect(result.passed).toBe(false);
		expect(result.belowThresholdFiles).toEqual(["src/lib/example.ts"]);
	});

	test("passes at exactly the 80% threshold (AC-1)", () => {
		const diff = diffFor(`@@ -1,1 +1,6 @@
 const a = 1;
+const b = 2;
+const c = 3;
+const d = 4;
+const e = 5;
+const f = 6;`);
		const result = computeDiffCoverage(
			diff,
			lcovFor([
				[2, 1],
				[3, 1],
				[4, 1],
				[5, 1],
				[6, 0],
			]),
		);
		expect(result.overallCoveragePercent).toBe(80);
		expect(result.passed).toBe(true);
	});

	test("passes above the threshold (AC-1)", () => {
		const diff = diffFor(`@@ -1,1 +1,3 @@
 const a = 1;
+const b = 2;
+const c = 3;`);
		const result = computeDiffCoverage(
			diff,
			lcovFor([
				[2, 1],
				[3, 1],
			]),
		);
		expect(result.overallCoveragePercent).toBe(100);
		expect(result.passed).toBe(true);
	});

	test("docs-only change passes vacuously with 0 changed lines (AC-1)", () => {
		const diff = `diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,1 +1,3 @@
 # Title
+New paragraph line.
+Another docs line.`;
		const result = computeDiffCoverage(diff, lcovFor([[1, 1]]));
		expect(result.totalChangedExecutableLines).toBe(0);
		expect(result.overallCoveragePercent).toBeNull();
		expect(result.passed).toBe(true);
		expect(formatMarkdownSummary(result)).toContain("0 changed lines");
	});

	test("deletions-only change passes (AC-1)", () => {
		const diff = diffFor(`@@ -1,3 +1,1 @@
 const a = 1;
-const b = 2;
-const c = 3;`);
		const result = computeDiffCoverage(diff, lcovFor([[1, 1]]));
		expect(result.totalChangedExecutableLines).toBe(0);
		expect(result.passed).toBe(true);
	});

	test("renamed file maps added lines to the new path only (AC-1)", () => {
		const diff = `diff --git a/src/lib/old-name.ts b/src/lib/new-name.ts
similarity index 80%
rename from src/lib/old-name.ts
rename to src/lib/new-name.ts
--- a/src/lib/old-name.ts
+++ b/src/lib/new-name.ts
@@ -1,2 +1,3 @@
 const a = 1;
+const b = 2;
 const c = 3;`;
		const parsed = parseUnifiedDiff(diff);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].path).toBe("src/lib/new-name.ts");
		expect(parsed[0].addedLines).toEqual([2]);

		const result = computeDiffCoverage(
			diff,
			lcovFor([[2, 1]], "src/lib/new-name.ts"),
		);
		expect(result.files[0].path).toBe("src/lib/new-name.ts");
		expect(result.totalChangedExecutableLines).toBe(1);
		expect(result.passed).toBe(true);
	});

	test("added lines absent from coverage data are not executable and do not count", () => {
		const diff = diffFor(`@@ -1,1 +1,4 @@
 const a = 1;
+
+// a comment
+const b = 2;`);
		// Only line 4 (the real statement) is executable per coverage data.
		const result = computeDiffCoverage(diff, lcovFor([[4, 0]]));
		expect(result.totalChangedExecutableLines).toBe(1);
		expect(result.totalCoveredExecutableLines).toBe(0);
		expect(result.passed).toBe(false);
	});

	test("generated files are excluded from the denominator (A3)", () => {
		expect(isExcludedPath("src/payload-types.ts")).toBe(true);
		expect(isExcludedPath("src/migrations/20260101_init.ts")).toBe(true);
		expect(isExcludedPath("src/lib/example.ts")).toBe(false);

		const diff = `diff --git a/src/payload-types.ts b/src/payload-types.ts
--- a/src/payload-types.ts
+++ b/src/payload-types.ts
@@ -1,1 +1,2 @@
 export const x = 1;
+export const generated = 2;`;
		const result = computeDiffCoverage(
			diff,
			lcovFor([[2, 0]], "src/payload-types.ts"),
		);
		expect(result.totalChangedExecutableLines).toBe(0);
		expect(result.passed).toBe(true);
	});

	test("missing coverage data fails closed (AC-4, NFR-3)", () => {
		const diff = diffFor(`@@ -1,1 +1,2 @@
 const a = 1;
+const b = 2;`);
		expect(() => computeDiffCoverage(diff, "")).toThrow("no file records");
		expect(() => parseLcov("TN:\nend_of_record\n")).toThrow();
	});

	test("malformed coverage data fails closed (AC-4, NFR-3)", () => {
		expect(() => parseLcov("SF:src/lib/example.ts\nDA:oops\n")).toThrow(
			"malformed coverage data",
		);
		expect(() => parseLcov("DA:1,1\n")).toThrow(
			"DA record outside a file record",
		);
	});

	test("unparsable diff fails closed (NFR-3)", () => {
		expect(() =>
			parseUnifiedDiff(
				diffFor(`@@ -1,1 +1,5 @@
 const a = 1;`),
			),
		).toThrow("unparsable diff");
		expect(() => parseUnifiedDiff(diffFor("@@ not-a-hunk @@"))).toThrow(
			"malformed hunk header",
		);
	});

	test("windows-style lcov paths suffix-match diff paths", () => {
		const diff = diffFor(`@@ -1,1 +1,2 @@
 const a = 1;
+const b = 2;`);
		const result = computeDiffCoverage(
			diff,
			lcovFor([[2, 1]], "src\\lib\\example.ts"),
		);
		expect(result.totalCoveredExecutableLines).toBe(1);
		expect(result.passed).toBe(true);
	});

	test("markdown summary lists per-file counts and overall percentage (AC-4)", () => {
		const diff = diffFor(`@@ -1,1 +1,3 @@
 const a = 1;
+const b = 2;
+const c = 3;`);
		const result = computeDiffCoverage(
			diff,
			lcovFor([
				[2, 1],
				[3, 0],
			]),
		);
		const markdown = formatMarkdownSummary(result);
		expect(markdown).toContain("src/lib/example.ts");
		expect(markdown).toContain("| 2 | 1 | 50.0% |");
		expect(markdown).toContain("1/2 changed executable lines covered");
	});
});

const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "coverage-gate-"));
	tempDirs.push(dir);
	return dir;
}

function writeTemp(dir: string, name: string, content: string): string {
	const path = join(dir, name);
	writeFileSync(path, content);
	return path;
}

interface GateRun {
	code: number;
	stdout: string;
	stderr: string;
}

function runGateCaptured(
	argv: string[],
	env: Record<string, string | undefined> = {},
): GateRun {
	const stdoutLines: string[] = [];
	const stderrLines: string[] = [];
	const originalLog = console.log;
	const originalError = console.error;
	console.log = (...args: unknown[]) => {
		stdoutLines.push(args.map(String).join(" "));
	};
	console.error = (...args: unknown[]) => {
		stderrLines.push(args.map(String).join(" "));
	};
	try {
		return {
			code: runGate(argv, env),
			stdout: stdoutLines.join("\n"),
			stderr: stderrLines.join("\n"),
		};
	} finally {
		console.log = originalLog;
		console.error = originalError;
	}
}

const PASS_DIFF = diffFor(`@@ -1,1 +1,3 @@
 const a = 1;
+const b = 2;
+const c = 3;`);
const PASS_LCOV = lcovFor([
	[2, 1],
	[3, 1],
]);
const FAIL_DIFF = diffFor(`@@ -1,1 +1,4 @@
 const a = 1;
+const b = 2;
+const c = 3;
+const d = 4;`);
const FAIL_LCOV = lcovFor([
	[2, 1],
	[3, 0],
	[4, 1],
]);

describe("runGate (CLI flow in-process)", () => {
	test("passing fixture exits 0 with spaced flag forms", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--diff-file",
			writeTemp(dir, "pass.diff", PASS_DIFF),
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(0);
		expect(run.stdout).toContain("PASS");
		expect(run.stdout).toContain("100.0%");
		expect(run.stderr).toBe("");
	});

	test("passing fixture exits 0 with --flag=value forms and a lower threshold", () => {
		const dir = tempDir();
		const diffPath = writeTemp(dir, "fail.diff", FAIL_DIFF);
		const lcovPath = writeTemp(dir, "fail.lcov", FAIL_LCOV);
		const run = runGateCaptured([
			`--diff-file=${diffPath}`,
			`--coverage=${lcovPath}`,
			"--threshold=50",
		]);
		expect(run.code).toBe(0);
		expect(run.stdout).toContain("PASS");
	});

	test("--base HEAD is accepted when --diff-file supplies the diff", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--base",
			"HEAD",
			"--diff-file",
			writeTemp(dir, "pass.diff", PASS_DIFF),
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(0);
	});

	test("below-threshold fixture exits 1 and names the file below gate", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--diff-file",
			writeTemp(dir, "fail.diff", FAIL_DIFF),
			"--coverage",
			writeTemp(dir, "fail.lcov", FAIL_LCOV),
		]);
		expect(run.code).toBe(1);
		expect(run.stdout).toContain("FAIL");
		expect(run.stdout).toContain("Files below gate: src/lib/example.ts");
		expect(run.stderr).toContain("below the 80% threshold");
	});

	test("missing coverage file fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--diff-file",
			writeTemp(dir, "pass.diff", PASS_DIFF),
			"--coverage",
			join(dir, "does-not-exist.lcov"),
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("coverage data not found");
	});

	test("missing diff file fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--diff-file",
			join(dir, "does-not-exist.diff"),
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("diff file not found");
	});

	test("no --base and no --diff-file fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("no base ref given");
	});

	test("unavailable base ref (spaced form) fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--base",
			"definitely-not-a-real-ref-coverage-gate",
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("base ref unavailable");
	});

	test("unavailable base ref (--flag=value form) fails closed with exit 1", () => {
		const dir = tempDir();
		const lcovPath = writeTemp(dir, "pass.lcov", PASS_LCOV);
		const run = runGateCaptured([
			"--base=definitely-not-a-real-ref-coverage-gate",
			`--coverage=${lcovPath}`,
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("base ref unavailable");
	});

	test("unknown argument fails closed with exit 1", () => {
		const run = runGateCaptured(["--bogus-flag"]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("unknown argument");
	});

	test("missing flag value at end of argv fails closed with exit 1", () => {
		const run = runGateCaptured(["--base"]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("missing value for --base");
	});

	test("missing flag value before another flag fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--base",
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("missing value for --base");
	});

	test("invalid --threshold fails closed with exit 1", () => {
		const dir = tempDir();
		const run = runGateCaptured([
			"--diff-file",
			writeTemp(dir, "pass.diff", PASS_DIFF),
			"--coverage",
			writeTemp(dir, "pass.lcov", PASS_LCOV),
			"--threshold",
			"101",
		]);
		expect(run.code).toBe(1);
		expect(run.stderr).toContain("invalid threshold");
	});

	test("appends the markdown summary to $GITHUB_STEP_SUMMARY on success", () => {
		const dir = tempDir();
		const summaryPath = join(dir, "step-summary.md");
		const run = runGateCaptured(
			[
				"--diff-file",
				writeTemp(dir, "pass.diff", PASS_DIFF),
				"--coverage",
				writeTemp(dir, "pass.lcov", PASS_LCOV),
			],
			{ GITHUB_STEP_SUMMARY: summaryPath },
		);
		expect(run.code).toBe(0);
		const summary = readFileSync(summaryPath, "utf8");
		expect(summary).toContain("### Coverage gate: PASS");
		expect(summary).toContain("`src/lib/example.ts`");
		expect(summary).toContain("2/2 changed executable lines covered");
	});

	test("appends FAILED TO RUN to $GITHUB_STEP_SUMMARY on error", () => {
		const dir = tempDir();
		const summaryPath = join(dir, "step-summary.md");
		const run = runGateCaptured(
			[
				"--diff-file",
				writeTemp(dir, "pass.diff", PASS_DIFF),
				"--coverage",
				join(dir, "does-not-exist.lcov"),
			],
			{ GITHUB_STEP_SUMMARY: summaryPath },
		);
		expect(run.code).toBe(1);
		const summary = readFileSync(summaryPath, "utf8");
		expect(summary).toContain("### Coverage gate: FAILED TO RUN");
		expect(summary).toContain("coverage data not found");
	});
});

describe("formatTextSummary", () => {
	test("pass summary shows the table and overall percentage", () => {
		const result = computeDiffCoverage(PASS_DIFF, PASS_LCOV);
		const text = formatTextSummary(result);
		expect(text).toContain("PASS");
		expect(text).toContain("src/lib/example.ts");
		expect(text).toContain("Overall");
		expect(text).toContain("100.0%");
	});

	test("fail summary lists files below gate in text and markdown", () => {
		const result = computeDiffCoverage(FAIL_DIFF, FAIL_LCOV);
		expect(formatTextSummary(result)).toContain(
			"Files below gate: src/lib/example.ts",
		);
		expect(formatMarkdownSummary(result)).toContain(
			"Files below gate: `src/lib/example.ts`",
		);
	});

	test("vacuous summary states 0 changed lines", () => {
		const result = computeDiffCoverage(
			`diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,1 +1,2 @@
 # Title
+Docs line.`,
			lcovFor([[1, 1]]),
		);
		const text = formatTextSummary(result);
		expect(text).toContain("vacuous pass (0 changed lines)");
		expect(text).not.toContain("src/lib/example.ts");
	});
});

describe("parser edge cases", () => {
	test("empty SF record fails closed", () => {
		expect(() => parseLcov("SF:\nDA:1,1\nend_of_record\n")).toThrow(
			"empty SF record",
		);
	});

	test("DA record with a checksum suffix parses", () => {
		const coverage = parseLcov(
			"SF:src/lib/example.ts\nDA:2,3,abc123checksum\nend_of_record\n",
		);
		expect(coverage.get("src/lib/example.ts")?.get(2)).toBe(3);
	});

	test("hunk header outside a file diff fails closed", () => {
		expect(() => parseUnifiedDiff("@@ -1,1 +1,1 @@\n+const b = 2;")).toThrow(
			"hunk header outside a file diff",
		);
	});

	test("hunk body overrunning its header fails closed", () => {
		expect(() =>
			parseUnifiedDiff(
				diffFor(`@@ -1,2 +1,2 @@
 const a = 1;
+const b = 2;
+const c = 3;`),
			),
		).toThrow("more lines than its header declares");
	});

	test("/dev/null deletion records no added lines", () => {
		const parsed =
			parseUnifiedDiff(`diff --git a/src/lib/example.ts b/src/lib/example.ts
--- a/src/lib/example.ts
+++ /dev/null
@@ -1,2 +0,0 @@
-const a = 1;
-const b = 2;`);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].path).toBe("src/lib/example.ts");
		expect(parsed[0].addedLines).toEqual([]);
	});

	test("new file from /dev/null without a diff --git header parses", () => {
		const parsed = parseUnifiedDiff(`--- /dev/null
+++ b/src/lib/example.ts
@@ -0,0 +1,1 @@
+const b = 2;`);
		expect(parsed[0].path).toBe("src/lib/example.ts");
		expect(parsed[0].addedLines).toEqual([1]);
	});

	test("file diff without a diff --git header takes paths from ---/+++", () => {
		const parsed = parseUnifiedDiff(`--- a/src/lib/example.ts
+++ b/src/lib/example.ts
@@ -1,1 +1,2 @@
 const a = 1;
+const b = 2;`);
		expect(parsed[0].path).toBe("src/lib/example.ts");
		expect(parsed[0].addedLines).toEqual([2]);
	});

	test("malformed diff --git line recovers the path from +++", () => {
		const parsed = parseUnifiedDiff(`diff --git nonsense
+++ b/src/lib/example.ts
@@ -0,0 +1,1 @@
+const b = 2;`);
		expect(parsed[0].path).toBe("src/lib/example.ts");
		expect(parsed[0].addedLines).toEqual([1]);
	});

	test("rename to outside a file diff is ignored", () => {
		expect(parseUnifiedDiff("rename to src/lib/x.ts\n")).toEqual([]);
	});

	test("no-newline marker inside a hunk is skipped", () => {
		const parsed = parseUnifiedDiff(
			diffFor(`@@ -1,1 +1,2 @@
 const a = 1;
\\ No newline at end of file
+const b = 2;`),
		);
		expect(parsed[0].addedLines).toEqual([2]);
	});

	test("quoted diff paths are unquoted", () => {
		const parsed =
			parseUnifiedDiff(`diff --git a/src/lib/example.ts b/src/lib/example.ts
--- "a/src/lib/example.ts"
+++ "b/src/lib/example.ts"
@@ -1,1 +1,2 @@
 const a = 1;
+const b = 2;`);
		expect(parsed[0].path).toBe("src/lib/example.ts");
		expect(parsed[0].addedLines).toEqual([2]);
	});

	test("invalid thresholds fail closed in computeDiffCoverage", () => {
		expect(() => computeDiffCoverage(PASS_DIFF, PASS_LCOV, -1)).toThrow(
			"invalid threshold",
		);
		expect(() => computeDiffCoverage(PASS_DIFF, PASS_LCOV, 101)).toThrow(
			"invalid threshold",
		);
		expect(() => computeDiffCoverage(PASS_DIFF, PASS_LCOV, Number.NaN)).toThrow(
			"invalid threshold",
		);
	});

	test("path normalization strips leading ./ and / for exclusions", () => {
		expect(isExcludedPath("./src/payload-types.ts")).toBe(true);
		expect(isExcludedPath("/src/payload-types.ts")).toBe(true);
	});

	test("partial-directory lcov paths suffix-match diff paths", () => {
		const result = computeDiffCoverage(
			PASS_DIFF,
			lcovFor(
				[
					[2, 1],
					[3, 1],
				],
				"lib/example.ts",
			),
		);
		expect(result.totalCoveredExecutableLines).toBe(2);
		expect(result.passed).toBe(true);
	});

	test("logic-bearing source file absent from coverage counts added lines as uncovered (F2)", () => {
		const result = computeDiffCoverage(
			PASS_DIFF,
			lcovFor([[1, 1]], "src/lib/other.ts"),
		);
		expect(result.totalChangedExecutableLines).toBe(2);
		expect(result.totalCoveredExecutableLines).toBe(0);
		expect(result.overallCoveragePercent).toBe(0);
		expect(result.files[0].coveragePercent).toBe(0);
		expect(result.passed).toBe(false);
		expect(result.belowThresholdFiles).toEqual(["src/lib/example.ts"]);
	});

	test("non-logic-bearing changed files absent from coverage stay vacuous (F2)", () => {
		const docsDiff = `diff --git a/docs/guide.md b/docs/guide.md
--- a/docs/guide.md
+++ b/docs/guide.md
@@ -1,1 +1,2 @@
 # Guide
+New paragraph.`;
		const docsResult = computeDiffCoverage(
			docsDiff,
			lcovFor([[1, 1]], "src/lib/other.ts"),
		);
		expect(docsResult.totalChangedExecutableLines).toBe(0);
		expect(docsResult.passed).toBe(true);

		const testFileDiff = `diff --git a/src/scripts/__tests__/example.test.ts b/src/scripts/__tests__/example.test.ts
--- a/src/scripts/__tests__/example.test.ts
+++ b/src/scripts/__tests__/example.test.ts
@@ -0,0 +1,2 @@
+const answer = 42;
+expect(answer).toBe(42);`;
		const testResult = computeDiffCoverage(
			testFileDiff,
			lcovFor([[1, 1]], "src/lib/other.ts"),
		);
		expect(testResult.totalChangedExecutableLines).toBe(0);
		expect(testResult.passed).toBe(true);
	});
});

describe("review fix round 1 (F2/F4)", () => {
	test("parseLcov rejects an SF record not terminated by end_of_record (F2)", () => {
		expect(() => parseLcov("SF:src/lib/example.ts\nDA:1,1\n")).toThrow(
			"not terminated by end_of_record",
		);
		expect(() =>
			parseLcov("SF:a.ts\nDA:1,1\nSF:b.ts\nDA:1,1\nend_of_record\n"),
		).toThrow("not terminated by end_of_record");
	});

	test("isLogicBearingSourcePath classifies F2 paths", () => {
		expect(isLogicBearingSourcePath("src/lib/x.ts")).toBe(true);
		expect(isLogicBearingSourcePath("src/hooks/useX.tsx")).toBe(true);
		expect(isLogicBearingSourcePath("src/app/actions/a.js")).toBe(true);
		expect(isLogicBearingSourcePath("src/collections/users.ts")).toBe(true);
		expect(isLogicBearingSourcePath("src/scripts/tool.ts")).toBe(true);
		expect(
			isLogicBearingSourcePath("src/scripts/__tests__/coverage-gate.test.ts"),
		).toBe(false);
		expect(isLogicBearingSourcePath("src/lib/x.test.ts")).toBe(false);
		expect(isLogicBearingSourcePath("src/payload-types.ts")).toBe(false);
		expect(isLogicBearingSourcePath("src/migrations/2024_x.ts")).toBe(false);
		expect(isLogicBearingSourcePath("src/components/widget.tsx")).toBe(false);
		expect(isLogicBearingSourcePath("docs/guide.md")).toBe(false);
		expect(isLogicBearingSourcePath("src/lib/style.css")).toBe(false);
	});

	test("runGate rejects empty flag values (F4)", () => {
		const dir = tempDir();
		const passDiff = writeTemp(dir, "pass.diff", PASS_DIFF);
		const passLcov = writeTemp(dir, "pass.lcov", PASS_LCOV);

		const inlineThreshold = runGateCaptured([
			"--threshold=",
			"--diff-file",
			passDiff,
			"--coverage",
			passLcov,
		]);
		expect(inlineThreshold.code).toBe(1);
		expect(inlineThreshold.stderr).toContain("missing value for --threshold");

		const inlineBase = runGateCaptured(["--base=", "--coverage", passLcov]);
		expect(inlineBase.code).toBe(1);
		expect(inlineBase.stderr).toContain("missing value for --base");

		const spacedThreshold = runGateCaptured([
			"--threshold",
			"",
			"--diff-file",
			passDiff,
			"--coverage",
			passLcov,
		]);
		expect(spacedThreshold.code).toBe(1);
		expect(spacedThreshold.stderr).toContain("missing value for --threshold");
	});
});

function gitIn(repo: string, args: string[]): string {
	return execFileSync("git", args, {
		cwd: repo,
		encoding: "utf8",
		stdio: "pipe",
	});
}

describe("merge-base diff (F3)", () => {
	test("only branch changes count when main advanced after branching", () => {
		const repo = tempDir();
		const originalCwd = process.cwd();
		const libDir = join(repo, "src", "lib");
		mkdirSync(libDir, { recursive: true });
		const examplePath = join(libDir, "example.ts");
		const common =
			"export const a = 1;\nexport const b = 2;\nexport const c = 3;\nexport const d = 4;\n";
		try {
			gitIn(repo, ["init"]);
			gitIn(repo, ["config", "user.email", "test@example.com"]);
			gitIn(repo, ["config", "user.name", "Coverage Gate Test"]);
			gitIn(repo, ["symbolic-ref", "HEAD", "refs/heads/main"]);
			writeFileSync(examplePath, common);
			gitIn(repo, ["add", "-A"]);
			gitIn(repo, ["commit", "-m", "common base"]);

			gitIn(repo, ["checkout", "-b", "feature"]);
			writeFileSync(examplePath, `${common}export const branchOnly = 5;\n`);
			gitIn(repo, ["add", "-A"]);
			gitIn(repo, ["commit", "-m", "branch change"]);

			gitIn(repo, ["checkout", "main"]);
			writeFileSync(examplePath, "export const a = 1;\nexport const d = 4;\n");
			gitIn(repo, ["add", "-A"]);
			gitIn(repo, ["commit", "-m", "main deletes b and c"]);

			gitIn(repo, ["checkout", "feature"]);
			const lcovUncovered = writeTemp(
				repo,
				"uncovered.lcov",
				lcovFor([
					[1, 1],
					[2, 1],
					[3, 1],
					[4, 1],
					[5, 0],
				]),
			);
			const lcovCovered = writeTemp(
				repo,
				"covered.lcov",
				lcovFor([
					[1, 1],
					[2, 1],
					[3, 1],
					[4, 1],
					[5, 1],
				]),
			);

			process.chdir(repo);
			const failing = runGateCaptured([
				"--base",
				"main",
				"--coverage",
				lcovUncovered,
			]);
			expect(failing.code).toBe(1);
			expect(failing.stdout).toMatch(/src\/lib\/example\.ts\s+1\s+0\s+0\.0%/);

			const passing = runGateCaptured([
				"--base",
				"main",
				"--coverage",
				lcovCovered,
			]);
			expect(passing.code).toBe(0);
			expect(passing.stderr).toBe("");
			expect(passing.stdout).toMatch(/src\/lib\/example\.ts\s+1\s+1\s+100\.0%/);
		} finally {
			process.chdir(originalCwd);
		}
	}, 60_000);

	test("runGate fails closed when no merge base can be resolved", () => {
		const repo = tempDir();
		const originalCwd = process.cwd();
		try {
			gitIn(repo, ["init"]);
			gitIn(repo, ["config", "user.email", "test@example.com"]);
			gitIn(repo, ["config", "user.name", "Coverage Gate Test"]);
			gitIn(repo, ["symbolic-ref", "HEAD", "refs/heads/main"]);
			writeFileSync(join(repo, "file.txt"), "hello\n");
			gitIn(repo, ["add", "-A"]);
			gitIn(repo, ["commit", "-m", "initial"]);
			gitIn(repo, ["symbolic-ref", "HEAD", "refs/heads/unborn"]);

			const lcov = writeTemp(repo, "cov.lcov", lcovFor([[1, 1]]));
			process.chdir(repo);
			const run = runGateCaptured(["--base", "main", "--coverage", lcov]);
			expect(run.code).toBe(1);
			expect(run.stderr).toContain("merge base");
		} finally {
			process.chdir(originalCwd);
		}
	}, 30_000);
});
