"use client";

import {
	Button,
	useConfig,
	useDocumentInfo,
	useForm,
	useFormFields,
	useLocale,
} from "@payloadcms/ui";
import React, { useState } from "react";
import {
	buildIsbnFillPatch,
	type IsbnFillField,
	isEmptyTextValue,
	isEmptyUploadValue,
} from "@/lib/cover-import";

type IsbnLookupResponse = {
	ok: boolean;
	httpStatus: number;
	isbn13?: string;
	title?: string;
	author?: string;
	coverUrl?: string | null;
	hasCover?: boolean;
	error?: string;
};

type ImportCoverResponse = {
	ok: boolean;
	httpStatus: number;
	mediaId?: number | string;
	error?: string;
};

const FIELD_LABELS: Record<IsbnFillField, string> = {
	title: "title",
	bookAuthor: "book author",
	coverImage: "cover",
};

/**
 * Sidebar action: looks the typed ISBN up against Open Library and fills
 * every still-empty book field (title, book author, cover) — never
 * overwriting typed/pasted values. Title is localized, so it is only filled
 * while editing the default locale (A2); other locales keep the manual
 * flow. When the book has a cover and the form has none, the cover is
 * imported server-side first; if that import fails, nothing is applied
 * (FR-6) so the review is left exactly as it was.
 */
export const IsbnFetchButton: React.FC = () => {
	const { id } = useDocumentInfo();
	const { dispatchFields, getFields } = useForm();
	const { config } = useConfig();
	const { code: localeCode } = useLocale();
	const isbnValue = useFormFields(([fields]) => fields.isbn?.value);
	const [busy, setBusy] = useState(false);
	const [feedback, setFeedback] = useState<{
		kind: "success" | "error";
		message: string;
	} | null>(null);

	const localization = config.localization;
	const defaultLocale =
		typeof localization === "object" && localization !== null
			? localization.defaultLocale
			: undefined;
	const titleIsDefaultLocale =
		defaultLocale === undefined || localeCode === defaultLocale;
	const isbnIsEmpty = isEmptyTextValue(isbnValue);
	const reviewId =
		typeof id === "number"
			? id
			: typeof id === "string" && /^\d+$/.test(id)
				? Number(id)
				: undefined;

	const handleClick = async () => {
		const fields = getFields();
		const isbn =
			typeof fields.isbn?.value === "string" ? fields.isbn.value : "";
		if (isbn.trim() === "") {
			setFeedback({ kind: "error", message: "Enter an ISBN first" });
			return;
		}
		setBusy(true);
		setFeedback(null);
		try {
			const res = await fetch("/api/reviews/isbn-lookup", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ isbn, reviewId }),
			});
			const data = (await res.json()) as IsbnLookupResponse;
			if (!data.ok) {
				setFeedback({
					kind: "error",
					message: data.error ?? `Lookup failed (${res.status})`,
				});
				return;
			}

			let mediaId: number | string | null = null;
			if (
				data.hasCover &&
				data.coverUrl &&
				isEmptyUploadValue(fields.coverImage?.value)
			) {
				const importRes = await fetch("/api/reviews/import-cover", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						coverUrl: data.coverUrl,
						isbn13: data.isbn13,
						title: data.title,
						author: data.author,
						reviewId,
					}),
				});
				const importData = (await importRes.json()) as ImportCoverResponse;
				if (!importData.ok) {
					// FR-6: a failed cover import applies nothing at all.
					setFeedback({
						kind: "error",
						message:
							importData.error ?? `Cover import failed (${importRes.status})`,
					});
					return;
				}
				mediaId = importData.mediaId ?? null;
			}

			const patch = buildIsbnFillPatch(
				{
					title: fields.title?.value,
					bookAuthor: fields.bookAuthor?.value,
					coverImage: fields.coverImage?.value,
					titleIsDefaultLocale,
				},
				{
					title: data.title ?? "",
					author: data.author ?? "",
					hasCover: data.hasCover === true,
					mediaId,
				},
			);

			if (patch.filled.length > 0) {
				dispatchFields({
					type: "UPDATE_MANY",
					formState: patch.entries,
				});
				const labels = patch.filled
					.map((field) => FIELD_LABELS[field])
					.join(", ");
				setFeedback({
					kind: "success",
					message: data.hasCover
						? `Filled ${labels}`
						: `Filled ${labels} — no cover on Open Library`,
				});
			} else {
				setFeedback({
					kind: "success",
					message: data.hasCover
						? "Nothing to fill — the book details are already set"
						: "Nothing to fill — the book details are already set and no cover was found",
				});
			}
		} catch {
			setFeedback({ kind: "error", message: "Request failed" });
		} finally {
			setBusy(false);
		}
	};

	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				gap: "4px",
				marginBottom: "8px",
			}}
		>
			<Button
				buttonStyle="secondary"
				disabled={busy || isbnIsEmpty}
				onClick={handleClick}
				size="small"
			>
				{busy ? "Fetching…" : "Fetch by ISBN"}
			</Button>
			{feedback ? (
				<span
					style={{
						fontSize: "12px",
						color:
							feedback.kind === "success"
								? "var(--theme-success-500)"
								: "var(--theme-error-500)",
					}}
				>
					{feedback.message}
				</span>
			) : null}
		</div>
	);
};
