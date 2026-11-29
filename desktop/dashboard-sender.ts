/**
 * The one rule every IPC channel of the window applies: only the dashboard's app page, loaded in the window's main
 * frame, may use the shell. Other pages on the dashboard's host, such as an agent's artifact or a file the server
 * serves, get the window's preload too when the window navigates to them, so the host alone proves nothing.
 */
import type { IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";
import { dashboardHosts } from "../src/server/address";

/** Whether `url` is the dashboard's app page on `port`: `/` under any name the server answers to, with any query or hash. */
export function isDashboardPage(url: string, port: number): boolean {
	const parsed = URL.parse(url);
	return parsed?.protocol === "http:" && parsed.pathname === "/" && dashboardHosts(port).includes(parsed.host);
}

/** Where an IPC message came from: whether the window's own contents sent it, from their main frame, and that frame's URL. */
export interface Sender {
	fromWindow: boolean;
	mainFrame: boolean;
	url: string;
}

/** Whether `sender` is the dashboard's app page on `port`, in the window's main frame. */
export const isDashboardSender = ({ fromWindow, mainFrame, url }: Sender, port: number): boolean => fromWindow && mainFrame && isDashboardPage(url, port);

/** The check of an IPC event against {@link isDashboardSender} for the window whose contents are `contents`. */
export function fromDashboard(contents: WebContents, port: number): (event: IpcMainEvent | IpcMainInvokeEvent) => boolean {
	return event => {
		const frame = event.senderFrame;
		return isDashboardSender({ fromWindow: event.sender === contents, mainFrame: frame !== null && frame === contents.mainFrame, url: frame?.url ?? "" }, port);
	};
}
