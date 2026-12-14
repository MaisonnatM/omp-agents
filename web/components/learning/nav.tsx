/** The Learning page's list in the page column: « Nouveau parcours », then each track as its title and its start → target. */
import { IconPlusSmall } from "central-icons";
import { useState } from "react";
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { LearningChange, LearningState, Track } from "../../../src/shared/learning";
import { activityControl } from "../../activity";
import { hashForPage } from "../../routing";
import { useDashboardActions, useDashboardStatus } from "../dashboard-context";
import type { LearningRoute } from "./module";
import { TrackDialog } from "./track-dialog";

/** The address of the Learning page at `route`. */
export const learningHash = (route: LearningRoute): string => hashForPage({ kind: "learning", ...route });

/** A track's start → target, or whichever of them it names. */
export const trackSpan = ({ start, target }: Pick<Track, "start" | "target">): string => [start, target].filter(part => part.trim() !== "").join(" → ");

/** A track's skill points out of the most its skills can hold, 5 each, as a whole percent; `null` before its skill map. */
export const masteryPercent = ({ skills }: Pick<Track, "skills">): number | null =>
	skills.length === 0 ? null : Math.round((skills.reduce((sum, { level }) => sum + level, 0) / (skills.length * 5)) * 100);

/** The track the Learning page shows at `route`: the one it names, else the first open track, else the first; `null` with none. */
export const shownTrack = ({ tracks }: LearningState, { open }: LearningRoute): Track | null =>
	tracks.find(({ id }) => id === open) ?? tracks.find(({ archived }) => !archived) ?? tracks[0] ?? null;

/** `route` is the route the Learning page shows; `state` is `null` until the server first sends it. */
export function LearningNav({ route, state }: { route: LearningRoute; state: LearningState | null }) {
	const { changeModule } = useDashboardActions();
	const { connected } = useDashboardStatus();
	const [creating, setCreating] = useState(false);
	const shown = state && shownTrack(state, route);
	const tracks = state ? [...state.tracks.filter(track => !track.archived), ...state.tracks.filter(track => track.archived)] : [];
	return (
		<SidebarGroup lang="fr">
			<SidebarMenu aria-label="Parcours">
				<SidebarMenuItem>
					<SidebarMenuButton {...activityControl("learning.track.new")} icon={IconPlusSmall} disabled={!connected} onClick={() => setCreating(true)}>
						Nouveau parcours
					</SidebarMenuButton>
				</SidebarMenuItem>
				{tracks.map(track => {
					const active = track.id === shown?.id;
					const span = trackSpan(track);
					const percent = masteryPercent(track);
					return (
						<SidebarMenuItem key={track.id}>
							<Tooltip content={track.title} side="right">
								<SidebarMenuButton asChild size={span === "" && percent === null ? "default" : "lg"} isActive={active}>
									<a {...activityControl("learning.track.open")} href={learningHash({ open: track.id })} aria-current={active ? "page" : undefined}>
										<span className={cn("flex min-w-0 flex-1 flex-col gap-0.5", track.archived && "text-muted-foreground")}>
											<span className="truncate">{track.title}</span>
											{(span !== "" || percent !== null) && (
												<span className="flex items-center gap-2 text-xs text-muted-foreground">
													<span className="min-w-0 flex-1 truncate">{span}</span>
													{percent !== null && (
														<span className="flex shrink-0 items-center gap-1.5 tabular-nums">
															<span aria-hidden className="h-1 w-8 overflow-hidden rounded-full bg-input">
																<span className="block h-full rounded-full bg-foreground/70" style={{ width: `${percent}%` }} />
															</span>
															{percent} %
														</span>
													)}
												</span>
											)}
										</span>
									</a>
								</SidebarMenuButton>
							</Tooltip>
						</SidebarMenuItem>
					);
				})}
			</SidebarMenu>
			{creating && (
				<TrackDialog
					track={null}
					disabled={!connected}
					onChange={(changes: LearningChange[]) => changeModule("learning", changes)}
					onClose={() => setCreating(false)}
					onCreated={id => (location.hash = learningHash({ open: id }))}
				/>
			)}
		</SidebarGroup>
	);
}
