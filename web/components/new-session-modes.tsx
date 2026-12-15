/** What the New conversation page shows under the composer in place of its starters for a private draft: what ending it deletes, and what stays. */
import { IconCode, IconHistory, IconLock, IconTrashCan } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";

const FACTS: readonly { icon: IconComponent; title: string; text: string }[] = [
	{ icon: IconHistory, title: "Not in Past sessions", text: "It never shows there, and you cannot resume it." },
	{ icon: IconTrashCan, title: "Deleted when it ends", text: "Its conversation, its subagents, and its prompts in history go with it." },
	{ icon: IconCode, title: "Your files stay", text: "Files it changes and commits it makes stay in the project." },
];

/** A private draft's facts: what ending it deletes, and what stays. */
export function PrivateFacts() {
	return (
		<section aria-label="What a private session keeps" className="mt-4">
			<div className="mb-2 px-1">
				<h2 className="flex items-center gap-1.5 text-[13px] font-medium">
					<IconLock className="size-3.5 text-muted-foreground" />
					Private session
				</h2>
			</div>
			<ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
				{FACTS.map(({ icon: Icon, title, text }) => (
					<li key={title} className="rounded-xl bg-card/80 p-3 shadow-surface-2">
						<p className="mb-1 flex items-center gap-1.5 text-[13px] font-medium">
							<Icon aria-hidden className="size-3.5 text-muted-foreground" />
							{title}
						</p>
						<p className="text-xs text-pretty text-muted-foreground">{text}</p>
					</li>
				))}
			</ul>
		</section>
	);
}
