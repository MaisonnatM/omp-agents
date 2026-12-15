/** What the home shows under its New conversation composer: the way back to Get started, and the registry's error. */
import { IconExclamationCircle } from "central-icons";
import { Button } from "@/components/ui/button";
import { Callout } from "./integrations/integration-row";

/** A small Get started button under the home's composer, opaque so it reads over the backdrop, and the registry's error while it has one. */
export function HomeFooter({ rosterError }: { rosterError: string | null }) {
	return (
		<div className="mx-auto flex w-full max-w-conversation flex-col items-center gap-3 px-3">
			<Button variant="outline" size="compact" className="self-start" render={<a href="#get-started" />}>
				Get started
			</Button>
			{rosterError && (
				<Callout tone="warning" icon={IconExclamationCircle}>
					Registry error: {rosterError}
				</Callout>
			)}
		</div>
	);
}
