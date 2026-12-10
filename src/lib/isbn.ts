/**
 * ISBN normalization and validation (FR-7).
 *
 * Reviews store one canonical ISBN form: hyphens and spaces stripped, and an
 * ISBN-10 check digit of "X" preserved (uppercased). Keeping a single stored
 * form means lookups never care how a user typed the number, and display code
 * never has to guess. Lookups always use the ISBN-13 form, so ISBN-10 input is
 * converted (978 prefix + recomputed check digit) after its own checksum has
 * been verified.
 */

export type IsbnFormat = "isbn10" | "isbn13";

export interface ParsedIsbn {
	format: IsbnFormat;
	/** Canonical stored form: separators stripped, ISBN-10 "X" uppercased. */
	normalized: string;
	/** ISBN-13 form used for Open Library lookups. */
	isbn13: string;
	/** Present only when the input was an ISBN-10. */
	isbn10?: string;
}

const ISBN10_PATTERN = /^\d{9}[\dX]$/;
const ISBN13_PATTERN = /^\d{13}$/;

/** Strips separators (hyphens/spaces) and uppercases the ISBN-10 check digit. */
export function stripIsbnSeparators(value: string): string {
	return value.replace(/[\s-]/gu, "").toUpperCase();
}

function isbn13CheckDigit(first12: string): string {
	let sum = 0;
	for (let i = 0; i < 12; i++) {
		const digit = Number(first12[i]);
		sum += digit * (i % 2 === 0 ? 1 : 3);
	}
	return String((10 - (sum % 10)) % 10);
}

function hasValidIsbn13Checksum(value: string): boolean {
	return isbn13CheckDigit(value.slice(0, 12)) === value[12];
}

function hasValidIsbn10Checksum(value: string): boolean {
	let sum = 0;
	for (let i = 0; i < 9; i++) {
		sum += Number(value[i]) * (10 - i);
	}
	const checkChar = value[9];
	const checkValue = checkChar === "X" ? 10 : Number(checkChar);
	return (sum + checkValue) % 11 === 0;
}

function isbn10ToIsbn13(normalized10: string): string {
	const first12 = `978${normalized10.slice(0, 9)}`;
	return `${first12}${isbn13CheckDigit(first12)}`;
}

/**
 * Parses raw user input into its canonical forms, or `null` when the value is
 * not a checksum-valid ISBN-10/13. Accepts hyphenated/spaced input; rejects
 * non-strings and any other characters.
 */
export function parseIsbn(value: unknown): ParsedIsbn | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = stripIsbnSeparators(value);

	if (ISBN13_PATTERN.test(normalized)) {
		if (!hasValidIsbn13Checksum(normalized)) {
			return null;
		}
		return { format: "isbn13", normalized, isbn13: normalized };
	}

	if (ISBN10_PATTERN.test(normalized)) {
		if (!hasValidIsbn10Checksum(normalized)) {
			return null;
		}
		return {
			format: "isbn10",
			normalized,
			isbn13: isbn10ToIsbn13(normalized),
			isbn10: normalized,
		};
	}

	return null;
}

/** Canonical stored form of a valid ISBN, or `null` when invalid. */
export function normalizeIsbn(value: unknown): string | null {
	return parseIsbn(value)?.normalized ?? null;
}

/** ISBN-13 lookup form of a valid ISBN-10/13, or `null` when invalid. */
export function toIsbn13(value: unknown): string | null {
	return parseIsbn(value)?.isbn13 ?? null;
}

/** Converts a valid normalized/parseable ISBN-10 to ISBN-13; otherwise `null`. */
export function convertIsbn10ToIsbn13(value: unknown): string | null {
	const parsed = parseIsbn(value);
	return parsed?.format === "isbn10" ? parsed.isbn13 : null;
}

export function isValidIsbn(value: unknown): boolean {
	return parseIsbn(value) !== null;
}

/**
 * Storage normalization for the Reviews `isbn` field hook: empty values pass
 * through untouched (the field is optional), valid values become canonical,
 * and invalid values are returned unchanged so field validation can reject
 * them. Non-string garbage normalizes to `undefined`.
 */
export function normalizeStoredIsbn(value: unknown): string | null | undefined {
	if (value === null || value === undefined) {
		return value;
	}
	if (typeof value !== "string") {
		return undefined;
	}
	// Whitespace-only input is empty for storage purposes: a field that
	// holds only spaces must not persist (or fail validation) as if the
	// editor had typed a value.
	if (value.trim() === "") {
		return value === "" ? value : "";
	}
	return parseIsbn(value)?.normalized ?? value;
}

export const INVALID_ISBN_MESSAGE = "Enter a valid ISBN-10 or ISBN-13";

/**
 * Payload field validator for the optional ISBN field: empty/null/undefined
 * pass, anything else must be a checksum-valid ISBN-10/13.
 */
export function validateIsbnField(value: unknown): true | string {
	if (
		value === null ||
		value === undefined ||
		(typeof value === "string" && value.trim() === "")
	) {
		return true;
	}
	return parseIsbn(value) !== null ? true : INVALID_ISBN_MESSAGE;
}
