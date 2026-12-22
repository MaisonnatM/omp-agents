/** The first line of a Markdown text as plain words, for a row or a card that draws no Markdown: without its heading, list, or quote mark, bold and code marks, and link addresses. */
export const plainLine = (text: string): string =>
	(text.trim().split("\n", 1)[0] ?? "")
		.replace(/^(?:#{1,6}|[-*>])\s+/, "")
		.replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
		.replace(/\*\*|`/g, "")
		.trim();
