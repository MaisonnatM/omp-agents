/** `usePhoneWidth`: whether the window is a phone's width, the line the floating sidebars and the `max-phone:` classes draw; `isTouch`: whether a finger is the main pointer. */
import { useSyncExternalStore } from "react";
import { PHONE_MAX_WIDTH } from "./components/sidebar-panel";

const PHONE_WIDTH = `(width < ${PHONE_MAX_WIDTH}px)`;

const subscribe = (onChange: () => void): (() => void) => {
	const query = window.matchMedia(PHONE_WIDTH);
	query.addEventListener("change", onChange);
	return () => query.removeEventListener("change", onChange);
};

/** Whether a finger is the main pointer, as `pointer-coarse:` asks: a phone either way up, or a tablet, which has no keyboard to hint at and opens one over the page on focus. */
export const isTouch = (): boolean => window.matchMedia("(pointer: coarse)").matches;

/** Whether the window is narrower than {@link PHONE_MAX_WIDTH}, renewed as it crosses that width. */
export const usePhoneWidth = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_WIDTH).matches);
