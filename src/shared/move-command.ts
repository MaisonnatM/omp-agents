/** The path a `/move`, or its alias `/cd`, in `text` names, as omp reads the command; `null` when `text` is no move or names no path. */
export function movePath(text: string): string | null {
	const match = /^\/(?:move|cd)\s+(\S[\s\S]*)$/.exec(text.trim());
	return match?.[1] ?? null;
}
