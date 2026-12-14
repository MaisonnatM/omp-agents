/** The Learning page's list of tracks, each as its title and its start → target, at the page's left. */
import { cn } from "@/lib/utils";
import type { Track } from "../../../src/shared/learning";
import { activityControl } from "../../activity";
import { hashForPage } from "../../routing";
import type { LearningRoute } from "./module";

/** The address of the Learning page at `route`. */
export const learningHash = (route: LearningRoute): string => hashForPage({ kind: "learning", ...route });

/** A track's start → target, or whichever of them it names. */
export const trackSpan = ({ start, target }: Pick<Track, "start" | "target">): string => [start, target].filter(part => part.trim() !== "").join(" → ");

/** The tracks, open ones first; `open` is the one the page shows. */
export function TrackList({ tracks, open }: { tracks: readonly Track[]; open: string | null }) {
	const ordered = [...tracks.filter(track => !track.archived), ...tracks.filter(track => track.archived)];
	return (
		<nav aria-label="Parcours" className="flex flex-col gap-0.5">
			{ordered.map(track => {
				const active = track.id === open;
				return (
					<a
						key={track.id}
						{...activityControl("learning.track.open")}
						href={learningHash({ open: track.id })}
						aria-current={active ? "page" : undefined}
						className={cn("flex flex-col gap-0.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-accent/50", active && "bg-accent", track.archived && "text-muted-foreground")}
					>
						<span className="truncate font-medium">{track.title}</span>
						{trackSpan(track) !== "" && <span className="truncate text-xs text-muted-foreground">{trackSpan(track)}</span>}
					</a>
				);
			})}
		</nav>
	);
}
