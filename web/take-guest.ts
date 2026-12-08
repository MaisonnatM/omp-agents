/**
 * The script the server adds to a **Studio** take's page, bundled to run there on its own: the Canvas's element picking
 * (`desktop/element-picking.ts`), which the Studio turns on with **Point**. A press picks the element under the pointer
 * without the take's own handlers seeing it, posts it to the Studio, and keeps it outlined.
 */
/// <reference lib="dom" />
import { elementOverlay, selectorOf, tagLabel } from "../desktop/element-picking";
import { STUDIO_POINT_CHANNEL, TAKE_ELEMENT_TEXT_MAX, type TakeElement, type TakePointEvent, takePointCommand } from "../src/shared/studio";

const overlay = elementOverlay({
	// The outlines' host takes no pointer, so the point finds the take's own element.
	elementAt: (x, y) => document.elementFromPoint(x, y),
	bounds: element => element.getBoundingClientRect(),
	label: tagLabel,
});
const chosen = overlay.outline();
/** The selector of the element kept outlined, which the Studio sends back with each command. */
let selection: string | null = null;

const post = (event: TakePointEvent): void => parent.postMessage({ [STUDIO_POINT_CHANNEL]: event }, "*");

function find(selector: string): Element | null {
	try {
		return document.querySelector(selector);
	} catch {
		return null;
	}
}

function placeChosen(): void {
	const element = selection === null ? null : find(selection);
	if (element) overlay.place(chosen, element, 0);
	else chosen.style.display = "none";
}

let frame = 0;
const placeSoon = (): void => {
	if (frame === 0) frame = requestAnimationFrame(() => ((frame = 0), placeChosen()));
};

function describe(element: Element, selector: string): TakeElement {
	const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
	return { selector, tag: element.tagName.toLowerCase(), text: text.length > TAKE_ELEMENT_TEXT_MAX ? `${text.slice(0, TAKE_ELEMENT_TEXT_MAX - 1)}…` : text };
}

const pick = overlay.picking("crosshair", target => {
	if (target.ownerDocument !== document) return;
	selection = selectorOf(target);
	pick.hideHover();
	placeChosen();
	post({ kind: "picked", element: describe(target, selection) });
});

addEventListener("message", event => {
	if (event.source !== parent) return;
	const command = takePointCommand(event.data);
	if (!command) return;
	overlay.showOverlay(command.color);
	pick.set(command.on);
	selection = command.selector;
	placeChosen();
});
// The Studio's keys never see a press in the take, so Escape while pointing goes to it from here.
window.addEventListener(
	"keydown",
	event => {
		if (!pick.on || event.key !== "Escape") return;
		event.preventDefault();
		post({ kind: "escape" });
	},
	true,
);
addEventListener("scroll", placeSoon, { capture: true, passive: true });
addEventListener("resize", placeSoon, { passive: true });
