/** The home's empty state, when no session or page shows. */
import { IconExclamationCircle, IconPlusSmall } from "central-icons";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { SPLIT_CLICK } from "../labels";
import { shortcutLabels } from "../shortcuts";
import { isTouch } from "../use-phone-width";
import { useDashboardActions } from "./dashboard-context";
import { Callout } from "./integrations/integration-row";

/** The main area when no session or page shows. */
export function EmptyHome({ live, rosterError }: { live: boolean; rosterError: string | null }) {
	const { openNewSession } = useDashboardActions();
	return (
		<Empty className="m-auto max-w-lg flex-none">
			<EmptyHeader>
				<EmptyTitle>{live ? "Select a session" : "No sessions are running"}</EmptyTitle>
				<EmptyDescription>{live ? `Choose a session to see its conversation.${isTouch() ? "" : ` ${SPLIT_CLICK} more to see up to four side by side.`}` : "Start a session here, or return to setup whenever you need it."}</EmptyDescription>
			</EmptyHeader>
			<div className="flex flex-wrap justify-center gap-2">
				<Tooltip content="Start a new session" shortcut={shortcutLabels("newSession")}>
					<Button size="compact" leadingIcon={IconPlusSmall} onClick={() => openNewSession()}>
						New session
					</Button>
				</Tooltip>
				<Button variant="secondary" size="compact" render={<a href="#get-started" />}>
					Get started
				</Button>
			</div>
			{rosterError && (
				<Callout tone="warning" icon={IconExclamationCircle}>
					Registry error: {rosterError}
				</Callout>
			)}
		</Empty>
	);
}
