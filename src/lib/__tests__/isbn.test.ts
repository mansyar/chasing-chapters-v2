import { describe, expect, test } from "bun:test";
import {
	convertIsbn10ToIsbn13,
	INVALID_ISBN_MESSAGE,
	isValidIsbn,
	normalizeIsbn,
	normalizeStoredIsbn,
	parseIsbn,
	toIsbn13,
	validateIsbnField,
} from "../isbn";

// Fixtures (AC-3): 0306406152 is a checksum-valid ISBN-10 whose ISBN-13 form
// is 9780306406157; 080442957X exercises the "X" check digit.
describe("parseIsbn ISBN-13", () => {
	test("accepts a plain ISBN-13", () => {
		expect(parseIsbn("9780306406157")).toEqual({
			format: "isbn13",
			normalized: "9780306406157",
			isbn13: "9780306406157",
		});
	});

	test("accepts hyphenated and spaced ISBN-13 input", () => {
		expect(parseIsbn("978-0-306-40615-7")?.isbn13).toBe("9780306406157");
		expect(parseIsbn("978 0 306 40615 7")?.normalized).toBe("9780306406157");
		expect(parseIsbn(" 9780306406157 ")?.normalized).toBe("9780306406157");
	});

	test("rejects an ISBN-13 with a bad check digit", () => {
		expect(parseIsbn("9780306406158")).toBeNull();
	});
});

describe("parseIsbn ISBN-10", () => {
	test("accepts a plain ISBN-10 and converts it to ISBN-13", () => {
		expect(parseIsbn("0306406152")).toEqual({
			format: "isbn10",
			normalized: "0306406152",
			isbn13: "9780306406157",
			isbn10: "0306406152",
		});
	});

	test("accepts hyphenated ISBN-10 input", () => {
		const parsed = parseIsbn("0-306-40615-2");
		expect(parsed?.normalized).toBe("0306406152");
		expect(parsed?.isbn13).toBe("9780306406157");
	});

	test("accepts the X check digit and uppercases a lowercase x", () => {
		expect(parseIsbn("080442957X")).toEqual({
			format: "isbn10",
			normalized: "080442957X",
			isbn13: "9780804429573",
			isbn10: "080442957X",
		});
		expect(parseIsbn("080442957x")?.normalized).toBe("080442957X");
	});

	test("rejects ISBN-10s with bad check digits", () => {
		expect(parseIsbn("0306406153")).toBeNull();
		expect(parseIsbn("0804429579")).toBeNull();
		expect(parseIsbn("0804429570")).toBeNull();
	});
});

describe("parseIsbn rejects malformed input", () => {
	test.each([
		"",
		"   ",
		"123",
		"978030640615",
		"97803064061570",
		"97803064061A7",
		"030640615A",
		"X306406152",
		"---",
	])("rejects %j", (value) => {
		expect(parseIsbn(value)).toBeNull();
	});

	test("rejects non-string values", () => {
		const values: unknown[] = [null, undefined, 9780306406157, true, {}, []];
		for (const value of values) {
			expect(parseIsbn(value)).toBeNull();
		}
	});
});

describe("isbn helpers", () => {
	test("normalizeIsbn returns the canonical stored form", () => {
		expect(normalizeIsbn("978-0-306-40615-7")).toBe("9780306406157");
		expect(normalizeIsbn("0-306-40615-2")).toBe("0306406152");
		expect(normalizeIsbn("080442957x")).toBe("080442957X");
		expect(normalizeIsbn("9780306406158")).toBeNull();
		expect(normalizeIsbn(null)).toBeNull();
	});

	test("toIsbn13 returns the lookup form for both formats", () => {
		expect(toIsbn13("9780306406157")).toBe("9780306406157");
		expect(toIsbn13("0306406152")).toBe("9780306406157");
		expect(toIsbn13("nonsense")).toBeNull();
	});

	test("convertIsbn10ToIsbn13 only converts ISBN-10 input", () => {
		expect(convertIsbn10ToIsbn13("0306406152")).toBe("9780306406157");
		expect(convertIsbn10ToIsbn13("9780306406157")).toBeNull();
		expect(convertIsbn10ToIsbn13("0306406153")).toBeNull();
	});

	test("isValidIsbn agrees with parseIsbn", () => {
		expect(isValidIsbn("978-0-306-40615-7")).toBe(true);
		expect(isValidIsbn("9780306406158")).toBe(false);
		expect(isValidIsbn(undefined)).toBe(false);
	});
});

describe("normalizeStoredIsbn", () => {
	test("passes empty values through untouched", () => {
		expect(normalizeStoredIsbn("")).toBe("");
		expect(normalizeStoredIsbn(null)).toBeNull();
		expect(normalizeStoredIsbn(undefined)).toBeUndefined();
	});

	test("normalizes valid input and leaves invalid input unchanged", () => {
		expect(normalizeStoredIsbn("978-0-306-40615-7")).toBe("9780306406157");
		expect(normalizeStoredIsbn("0-306-40615-2")).toBe("0306406152");
		expect(normalizeStoredIsbn("not-an-isbn")).toBe("not-an-isbn");
	});

	test("drops non-string garbage to undefined", () => {
		expect(normalizeStoredIsbn(9780306406157)).toBeUndefined();
		expect(normalizeStoredIsbn({})).toBeUndefined();
	});

	test("treats whitespace-only input as empty", () => {
		expect(normalizeStoredIsbn("   ")).toBe("");
		expect(normalizeStoredIsbn("\t \n")).toBe("");
	});
});

describe("validateIsbnField", () => {
	test("empty values pass because the field is optional", () => {
		expect(validateIsbnField("")).toBe(true);
		expect(validateIsbnField(null)).toBe(true);
		expect(validateIsbnField(undefined)).toBe(true);
	});

	test("whitespace-only values pass because they are empty", () => {
		expect(validateIsbnField("   ")).toBe(true);
		expect(validateIsbnField("\t\n ")).toBe(true);
	});

	test("valid hyphenated/plain ISBNs pass", () => {
		expect(validateIsbnField("978-0-306-40615-7")).toBe(true);
		expect(validateIsbnField("0-306-40615-2")).toBe(true);
		expect(validateIsbnField("080442957X")).toBe(true);
	});

	test("invalid values return the error message", () => {
		expect(validateIsbnField("9780306406158")).toBe(INVALID_ISBN_MESSAGE);
		expect(validateIsbnField("12345")).toBe(INVALID_ISBN_MESSAGE);
		expect(validateIsbnField(9780306406157)).toBe(INVALID_ISBN_MESSAGE);
	});
});
