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
	documentIdToReviewId,
	fetchIsbnBook,
	isEmptyTextValue,
} from "@/lib/cover-import";

type Feedback = { kind: "success" | "error"; message: string };
export const IsbnFetchButton: React.FC = () => {
	const { id } = useDocumentInfo();
	const { dispatchFields, getFields } = useForm();
	const { config } = useConfig();
	const { code: localeCode } = useLocale();
	const isbnValue = useFormFields(([fields]) => fields.isbn?.value);
	const [busy, setBusy] = useState(false);
	const [feedback, setFeedback] = useState<Feedback | null>(null);
	const handleClick = async () => {
		const fields = getFields();
		setBusy(true);
		setFeedback(null);
		try {
			const outcome = await fetchIsbnBook({
				snapshot: {
					isbn: fields.isbn?.value,
					title: fields.title?.value,
					bookAuthor: fields.bookAuthor?.value,
					coverImage: fields.coverImage?.value,
					localeCode,
					localization: config.localization,
				},
				reviewId: documentIdToReviewId(id),
				fetchFn: fetch,
				// Re-read the live form fields before the cover-import
				// decision and before the patch is built, so anything the
				// editor typed during the fetch is never overwritten.
				getFreshSnapshot: () => {
					try {
						const liveFields = getFields();
						if (!liveFields) {
							return undefined;
						}
						return {
							title: liveFields.title?.value,
							bookAuthor: liveFields.bookAuthor?.value,
							coverImage: liveFields.coverImage?.value,
							localeCode,
							localization: config.localization,
						};
					} catch {
						return undefined;
					}
				},
			});
			if (!outcome.ok) {
				setFeedback({ kind: "error", message: outcome.error });
				return;
			}
			const { patch, hasCover } = outcome;
			if (patch.filled.length > 0) {
				dispatchFields({ type: "UPDATE_MANY", formState: patch.entries });
			}
			const message =
				patch.filled.length > 0
					? `Filled ${patch.filled.join(", ")}${hasCover ? "" : " — no cover on Open Library"}`
					: hasCover
						? "Nothing to fill — the book details are already set"
						: "Nothing to fill — the book details are already set and no cover was found";
			setFeedback({ kind: "success", message });
		} catch {
			setFeedback({ kind: "error", message: "Request failed" });
		} finally {
			setBusy(false);
		}
	};
	const feedbackColor =
		feedback?.kind === "success"
			? "var(--theme-success-500)"
			: "var(--theme-error-500)";
	return (
		<div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
			<Button
				buttonStyle="secondary"
				disabled={busy || isEmptyTextValue(isbnValue)}
				onClick={handleClick}
				size="small"
			>
				{busy ? "Fetching…" : "Fetch by ISBN"}
			</Button>
			{feedback ? (
				<span style={{ fontSize: "12px", color: feedbackColor }}>
					{feedback.message}
				</span>
			) : null}
		</div>
	);
};
