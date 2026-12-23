// Finds edges on a page that were meant to line up and miss by a few pixels, with no selector to name.
// screenshot.ts runs it on every page it opens; measure-layout.ts compares elements the caller names.

/** A visible element's border box, with the selector-like name a finding quotes. */
export interface Box {
	name: string;
	left: number;
	top: number;
	right: number;
	bottom: number;
}

const TOLERANCE = 1;
const NEAR = 6;

/** Whether two spans on one axis share more than half of the shorter one. */
function overlap(a0: number, a1: number, b0: number, b1: number): boolean {
	return Math.min(a1, b1) - Math.max(a0, b0) > Math.min(a1 - a0, b1 - b0) / 2;
}

/** The smallest offset between two boxes' starts, ends, and centers along one axis, or `undefined` when one of them lines up or none is close. */
function miss(a0: number, a1: number, b0: number, b1: number): number | undefined {
	const offsets = [b0 - a0, b1 - a1, (b0 + b1 - a0 - a1) / 2];
	if (offsets.some(offset => Math.abs(offset) <= TOLERANCE)) return undefined;
	const nearest = offsets.reduce((best, offset) => (Math.abs(offset) < Math.abs(best) ? offset : best));
	return Math.abs(nearest) <= NEAR ? nearest : undefined;
}

/**
 * The near misses among `siblings`, the visible children of one element in document order, each compared with the one before it:
 * stacked ones should share a left edge, a right edge, or a center, and ones side by side a top, a bottom, or a middle.
 */
export function nearMisses(siblings: readonly Box[]): string[] {
	const found: string[] = [];
	for (let i = 1; i < siblings.length; i++) {
		const [a, b] = [siblings[i - 1]!, siblings[i]!];
		const beside = overlap(a.top, a.bottom, b.top, b.bottom);
		const stacked = overlap(a.left, a.right, b.left, b.right);
		if (beside === stacked) continue;
		const offset = beside ? miss(a.top, a.bottom, b.top, b.bottom) : miss(a.left, a.right, b.left, b.right);
		if (offset !== undefined) found.push(`${b.name} sits ${Math.abs(Math.round(offset * 10) / 10)}px ${beside ? (offset > 0 ? "below" : "above") : offset > 0 ? "right of" : "left of"} ${a.name}`);
	}
	return found;
}

/** Runs in the page: each element's visible children's boxes, for elements with two or more. Text inside a line and drawings are left out, since their boxes are not edges. */
export function siblingBoxes(): Box[][] {
	const groups: Box[][] = [];
	for (const parent of document.body.querySelectorAll("*")) {
		if (parent.closest("svg, canvas, p, pre, code") || parent.children.length < 2) continue;
		const boxes: Box[] = [];
		for (const child of parent.children) {
			const style = getComputedStyle(child);
			const box = child.getBoundingClientRect();
			if (box.width < 4 || box.height < 4 || style.visibility === "hidden" || style.opacity === "0" || style.display === "inline" || style.position === "absolute" || style.position === "fixed" || style.transform !== "none") continue;
			const text = (child.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 24);
			boxes.push({ name: `${child.tagName.toLowerCase()}${text ? ` "${text}"` : ""}`, left: box.left, top: box.top, right: box.right, bottom: box.bottom });
		}
		if (boxes.length > 1) groups.push(boxes);
	}
	return groups;
}
