/**
 * What the Browser's Select and its Canvas draw over the page the webview shows: `element-picking.ts`'s outlines and
 * picking mode, finding elements and their bounds through react-grab and labeling them with their React component.
 */
/// <reference lib="dom" />
import { getDisplayName, getFiberFromHostInstance, isCompositeFiber, traverseFiber } from "bippy/core";
import { getElementAtPoint, getElementBounds, getElementContext, type ReactGrabElementContext } from "react-grab/primitives";
import { elementOverlay, tagLabel } from "./element-picking";

export type { Picking } from "./element-picking";

/** The name of the nearest React component that renders `element` and has one, through bippy, which react-grab reads fibers with, or `null` outside React. */
export function componentName(element: Element): string | null {
	const fiber = traverseFiber(getFiberFromHostInstance(element), node => isCompositeFiber(node) && getDisplayName(node.type) !== null, true);
	return fiber && getDisplayName(fiber.type);
}

// An outline's label reads the React component, else the tag with its id and first two classes, as T3 Code labels it.
export const { showOverlay, outline, place, picking } = elementOverlay({
	elementAt: (x, y) => getElementAtPoint(x, y),
	bounds: getElementBounds,
	label: element => componentName(element) ?? tagLabel(element),
});

/** How long `getElementContext` may take for one element before the caller goes without it, as in T3 Code. */
const CONTEXT_TIMEOUT_MS = 1500;

/** What react-grab knows of `element`, its component, source file and snippet, or `null` once it failed or took too long. */
export async function elementContext(element: Element): Promise<ReactGrabElementContext | null> {
	const timeout = Promise.withResolvers<null>();
	setTimeout(() => timeout.resolve(null), CONTEXT_TIMEOUT_MS);
	return Promise.race([getElementContext(element).catch(() => null), timeout.promise]);
}
