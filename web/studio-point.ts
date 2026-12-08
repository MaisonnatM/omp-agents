/** **Point** in the **Studio**, apart from React: which element the user pointed at in which take, and how it reads. */
import type { StudioFrame, TakeElement } from "../src/shared/studio";

/** An element pointed at in take `take` of frame `frameId`. */
export interface Point {
	frameId: string;
	take: string;
	element: TakeElement;
}

/** The element `point` holds when the Studio shows its take, `item` of `frame`; any other item shows none. */
export const pointedElement = (point: Point | null, frame: StudioFrame | null, item: string): TakeElement | null =>
	point !== null && frame !== null && point.frameId === frame.id && point.take === item ? point.element : null;

/** How long the text in an element's name runs before an ellipsis. */
const NAME_TEXT_MAX = 40;

/** What the Studio calls `element`: its tag, then its text, cut short. */
export function elementName(element: TakeElement): string {
	const text = element.text.length > NAME_TEXT_MAX ? `${element.text.slice(0, NAME_TEXT_MAX - 1)}…` : element.text;
	return text ? `<${element.tag}> “${text}”` : `<${element.tag}>`;
}
