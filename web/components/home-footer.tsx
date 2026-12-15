/** What the home shows under its New conversation composer: the way back to Get started, and the registry's error. */
import { IconExclamationCircle } from "central-icons";
import { Callout } from "./integrations/integration-row";

/** A small Get started link under the home's composer, and the registry's error while it has one. */
export function HomeFooter({ rosterError }: { rosterError: string | null }) {
	return (
		<div className="mx-auto flex w-full max-w-conversation flex-col items-center gap-3 px-3">
			<a href="#get-started" className="rounded-sm text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
				Get started
			</a>
			{rosterError && (
				<Callout tone="warning" icon={IconExclamationCircle}>
					Registry error: {rosterError}
				</Callout>
			)}
		</div>
	);
}
