/** What the page shows instead of the dashboard while it holds no token the server takes. */
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { APP_SCHEME } from "../../src/shared/startup";
import { isSignedOut, onSignOut } from "../api";
import { Button } from "./ui/button";

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

/** The address that opens this page in the desktop app; `null` off this computer, such as on a phone, which has no app to open. */
function appLink(): string | null {
	return LOOPBACK_HOSTS.includes(location.hostname) ? `${APP_SCHEME}://${location.host}/${location.hash}` : null;
}

function SignedOut() {
	const link = window.ompDesktop ? null : appLink();
	useEffect(() => {
		// The desktop app loads the page again when its token file holds a token the page has not tried.
		if (window.ompDesktop) window.ompDesktop.signIn?.();
		else if (link) location.assign(link);
	}, [link]);
	return (
		<main className="mx-auto mt-16 max-w-lg px-4 text-sm">
			{window.ompDesktop ? (
				<>
					<h1 className="mb-2 text-lg font-medium">The server holds another token</h1>
					<p className="text-muted-foreground">The omp-agents server on this port started before its token file changed. Restart that server, then reopen the app.</p>
				</>
			) : (
				<>
					<h1 className="mb-2 text-lg font-medium">Open the omp agents app</h1>
					<p className="text-muted-foreground">
						The dashboard runs in the omp agents desktop app. A browser tab cannot sign in to it. On your phone, scan the code from Settings › Phone access in the desktop app.
					</p>
					{link && <Button className="mt-4" render={<a href={link} />}>Open in the app</Button>}
				</>
			)}
		</main>
	);
}

/** `children` while the page is signed in, else the notice that sends you to the desktop app; a 401 from the server switches over at once. */
export function SignedIn({ children }: { children: ReactNode }) {
	return useSyncExternalStore(onSignOut, isSignedOut) ? <SignedOut /> : children;
}
