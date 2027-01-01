import { cn } from "@/lib/utils";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LiveView, RosterHost, View } from "../src/shared/sessions";
import { SidebarInset, SidebarProvider, type SidebarSide } from "@/components/ui/sidebar";
import { errorText } from "../src/json";
import { AppSidebar } from "./components/app-sidebar";
import { routineSessionIdsOf } from "./routines-model";
import { ThemeBackdrop } from "./components/theme-backdrop";
import { CommandPalette } from "./components/command-palette/command-palette";
import { WindowHeader } from "./components/header-controls";
import {
	BatteryNoticeContext,
	type DashboardActions,
	DashboardActionsContext,
	type DashboardStatus,
	DashboardStatusContext,
	MentionListsContext,
	OpenProjectsContext,
	SessionListsContext,
} from "./components/dashboard-context";
import { LinkPreviewCard } from "./components/link-preview-card";
import { FileDialog } from "./components/file-dialog";
import { textFileUrl } from "./file-paths";
import { NewSessionDialog } from "./components/new-session";
import { PageSwitch } from "./components/page-switch";
import { useModulesOff } from "./modules-off";
import { openProjects, type Project } from "../src/shared/projects";
import { PageList, PageListColumn, pageListLabel, useWidth } from "./components/page-list";
import { listPageOf, listPlacement, listSplits } from "./page-list";
import { NO_PLANS, Plans } from "./components/plan-usage";
import { useNoticeToasts } from "./components/use-notice-toasts";
import { RenderBoundary } from "./components/render-boundary";
import { ScheduledSends } from "./components/scheduled";
import { SessionDetails, TAB_KEY } from "./components/session-details";
import { GoalDialog } from "./components/session-goal";
import { ProjectTrustDialog } from "./components/project-trust-dialog";
import { GetStarted } from "./components/get-started";
import { firstSessionFact } from "./get-started-model";
import { DashboardSidebar, useSidebarPanels } from "./components/sidebar-panel";
import { subjectOf } from "./components/subject";
import { TerminalPanel, useTerminalPanel } from "./components/terminal/terminal-panel";
import { ActivityVisibility, ToolsExpanded } from "./components/activity-group";
import { toasts } from "./components/toaster";
import { routeOf } from "./dashboard-state";
import { useOpenPullRequest } from "./open-pull-request";
import { UNREAD } from "./reads";
import { onArtifactOpen, onArtifactsReveal } from "./artifact-requests";
import { onReviewRequest } from "./review-pages";
import { revealDetailsTab } from "./details-tabs";
import { hashForLayout, hashForPage, hashForRoute, hashForView, type OpenMode, sameView } from "./routing";
import type { SectionTarget } from "./section";
import { defaultCwd, liveHost, type WindowScope, workspaceSession, workspaceSwitch } from "./sessions";
import { useSidebarTabs } from "./sidebar-tabs";
import { failedNewStart, refusedStart, startOf } from "./starts";
import { type ShownThread, shownThreads } from "./threads";
import { needsYou } from "./attention";
import { useAttention } from "./use-attention";
import { useDashboard } from "./use-dashboard";
import { useFocusedSession } from "./use-focused-session";
import { useOverlays } from "./use-overlays";
import { usePageShortcuts } from "./use-page-shortcuts";
import { useSessionLists } from "./use-session-lists";
import { inWorkspace } from "./components/projects/filter";
import { PROJECT_TAB_KEY, projectTab } from "./components/projects/detail";
import { DetailsSidebarFrame } from "./components/details-sidebar-frame";
import { useSettingsRoute, useSidebarTab } from "./use-sidebar-tab";
import { useTranscriptDisplay } from "./use-transcript-display";
import { useWorkspaceScope } from "./use-workspace-scope";
import { stoppedSessions } from "./inbox-model";
import { useInbox } from "./use-inbox";

const NO_PROJECTS: readonly Project[] = [];

/**
 * The dashboard: the socket's state, sliced into what each part reads, and the parts. Each hook it calls owns one
 * slice, and the two dashboard contexts split what is stable, the actions, from what changes, the connection and the starts.
 */
export function App() {
	const { state, page, send, request, end, open, focus, show, close, resize, navigate, newSession, openNewSession, closeNewSession, dismissStart, start, changeModule, trustAndStart, dismissTrust } = useDashboard();

	const { layout } = state;
	const sidebars = useSidebarPanels();
	const scope = useWorkspaceScope(state);
	const { visible, workspaces, workspace, pickWorkspace, hiddenCwds, pullRequestsScope } = scope;
	const windowScope = useMemo((): WindowScope => ({ workspace }), [workspace]);
	const focused = useFocusedSession(state, page, scope);
	const [modulesOff] = useModulesOff();
	const projectList = state.modules.projects;
	const projects = useMemo((): readonly Project[] => (projectList === null || modulesOff.has("projects") ? NO_PROJECTS : openProjects(projectList)), [projectList, modulesOff]);
	// The sidebar's workspace folders show the selected Workspace's projects and those of every Workspace; a session row's menu still offers each open project.
	const rosterProjects = useMemo(() => projects.filter(project => inWorkspace(project, workspace)), [projects, workspace]);
	const inbox = useInbox(visible, state.remoteHosts, pullRequestsScope, state.connected);
	const sessions = useSessionLists(scope, state.remoteHosts, rosterProjects, state.threads, inbox.stopped);
	const routineSessionIdsRef = useRef<ReadonlySet<string>>(new Set());
	const routineSessionIds = useMemo(() => (routineSessionIdsRef.current = routineSessionIdsOf(state.routines, routineSessionIdsRef.current)), [state.routines]);
	const repairSessionIds = useMemo((): ReadonlySet<string> => new Set(state.repairs), [state.repairs]);
	const overlays = useOverlays();
	const display = useTranscriptDisplay();
	const terminal = useTerminalPanel();
	useNoticeToasts(state.notices, state.connected, send, start);
	useAttention(state, send, scope.visible.hosts, stoppedSessions(inbox.items).size);
	const [sectionTarget, setSectionTarget] = useState<SectionTarget | null>(null);
	const [goalEditor, setGoalEditor] = useState<{ instanceId: string; focus: "objective" | "budget" } | null>(null);
	const editGoal = useCallback((instanceId: string, focus: "objective" | "budget") => setGoalEditor({ instanceId, focus }), []);
	const goalHost = goalEditor ? liveHost(state.hosts, state.remoteHosts, goalEditor.instanceId) : null;
	const editedGoal = goalHost?.source === "dashboard" && goalHost.goal.kind !== "off" && goalHost.control.phase === "live" && !goalHost.control.readOnly ? goalHost : null;
	const { absent: absentTabs, shown: tabs } = useSidebarTabs();
	const settings = useSettingsRoute(page);
	const { row, showTab } = useSidebarTab({ page, absentTabs, layout, latestSession: sessions.latest, navigate, show });
	const maximized = layout.maximized && !page;
	const address = page ? hashForPage(page) : hashForLayout(layout);
	// The session the Inbox reader has open, whose details the right sidebar shows while the Inbox is the page.
	const [inboxSession, setInboxSession] = useState<RosterHost | null>(null);
	// Where the Inbox page holds the right sidebar, under its header, so the sidebar sits in the page's content rather than beside it.
	const [inboxDetailsSlot, setInboxDetailsSlot] = useState<HTMLElement | null>(null);
	const inboxHost = page?.kind === "inbox" ? inboxSession : null;
	const inboxView = useMemo((): LiveView | null => (inboxHost ? { kind: "live", instanceId: inboxHost.instanceId, agentId: null } : null), [inboxHost?.instanceId]);
	/** The view whose details the right sidebar shows: the Inbox's open session, else the focused pane's; other pages have none, and neither do side-by-side panes, which leave no single view to follow. */
	const detailsView = inboxView ?? (page || (layout.panes.length > 1 && !maximized) ? null : focused.view);
	/** The project whose page shows, which the right sidebar shows in its **Project** tab while the project has no conversation to open. */
	const pageProject = page?.kind === "projects" && page.open !== null && page.machine === undefined ? (projectList?.projects.find(project => project.id === page.open) ?? null) : null;
	const details = inboxHost ? { host: inboxHost, lastHost: state.lastHosts.get(inboxHost.instanceId) ?? null, cwd: inboxHost.cwd, sessionId: inboxHost.sessionId, row: inboxHost } : focused;
	const defaultWorkspace = defaultCwd(focused.view, visible.hosts, visible.past, windowScope);
	// The live rows of the sessions list, whose order ending a session moves its panes along.
	const listedHosts = sessions.listed.flatMap(view => (view.kind === "live" ? view.instanceId : []));
	const latest = useRef({ layout, listedHosts, ending: state.ending, sidebars, page, hosts: visible.hosts, shownWorkspace: focused.workspace, detailsView, workspaces });
	latest.current = { layout, listedHosts, ending: state.ending, sidebars, page, hosts: visible.hosts, shownWorkspace: focused.workspace, detailsView, workspaces };

	const endHost = useCallback(
		async (instanceId: string): Promise<boolean> => {
			if (latest.current.ending.has(instanceId)) return false;
			try {
				await end(instanceId, latest.current.listedHosts);
				return true;
			} catch (error) {
				toasts({ title: "Could not end the session", description: errorText(error) });
				return false;
			}
		},
		[end],
	);
	const toggleSidebar = useCallback((side: SidebarSide): void => {
		const { sidebars } = latest.current;
		sidebars.setOpen(side, !sidebars.panels[side].open);
	}, []);
	const showDetailsTab = useCallback((tab: "browser" | "artifacts"): void => {
		revealDetailsTab(TAB_KEY, tab, "overview");
		latest.current.sidebars.setOpen("right", true);
	}, []);
	// A reply's **Review visuals** shows the Browser, whose panel then opens the reply's pages.
	useEffect(() => onReviewRequest(() => showDetailsTab("browser")), [showDetailsTab]);
	// A save in the view whose details show brings its Artifacts tab into sight.
	useEffect(
		() =>
			onArtifactsReveal(view => {
				const { detailsView } = latest.current;
				if (detailsView && sameView(detailsView, view)) showDetailsTab("artifacts");
			}),
		[showDetailsTab],
	);
	// A card's Open does so from any pane, first filling the page with that pane when others share it, since side-by-side panes show no details.
	useEffect(
		() =>
			onArtifactOpen(view => {
				const { layout, page } = latest.current;
				const index = layout.panes.findIndex(each => sameView(each, view));
				if (page || index < 0) return;
				if (layout.panes.length > 1 && !(layout.maximized && layout.focus === index)) show({ ...layout, focus: index, maximized: true });
				showDetailsTab("artifacts");
			}),
		[show, showDetailsTab],
	);
	const switchWorkspace = useCallback(
		(cwd: string | null): void => {
			pickWorkspace(cwd);
			const { page, hosts, shownWorkspace } = latest.current;
			// A page such as the pull requests stays, and only the panes follow the sidebar into the workspace.
			const next = page ? null : workspaceSession(cwd, hosts, shownWorkspace);
			if (next) open(next, "replace");
		},
		[pickWorkspace, open],
	);
	/** The palette opens a session from any workspace, so the sidebar switches to that workspace to keep it listed. */
	const openFromPalette = useCallback(
		(picked: View, sessionWorkspace: string, mode: OpenMode): void => {
			const next = workspaceSwitch(workspace, sessionWorkspace, hiddenCwds);
			if (next !== null) pickWorkspace(next);
			open(picked, mode);
		},
		[workspace, hiddenCwds, pickWorkspace, open],
	);
	// Reads the workspaces through `latest`, so a roster update keeps the actions, and every memoized session row, as they are.
	const workspaceSettings = useCallback(
		(cwd: string): (() => void) | null => {
			if (!latest.current.workspaces.some(listed => listed.cwd === cwd)) return null;
			return () => {
				pickWorkspace(cwd);
				navigate({ kind: "settings", section: "models" });
			};
		},
		[pickWorkspace, navigate],
	);

	const { setOpenedFile, dispatchPalette } = overlays;
	// The command menu's **Open pull request** acts on the focused pane's session while the panes show and that session's branch can take a pull request, as `offeredPrompt` says.
	const openPullRequest = useOpenPullRequest(page ? null : focused.view, focused.host, request);
	const focusedGoal = page === null && focused.view?.kind === "live" && focused.view.agentId === null && focused.host?.source === "dashboard" && focused.host.goal.kind !== "off" && focused.host.control.phase === "live" && !focused.host.control.readOnly ? focused.host : null;
	const waiting = useMemo(() => new Set(state.hosts.filter(needsYou).map(host => host.instanceId)), [state.hosts]);
	const unavailable = usePageShortcuts({
		page,
		layout,
		maximized,
		settings,
		listed: sessions.listed,
		waiting,
		view: focused.view,
		absentTabs,
		hasDetails: detailsView !== null,
		openPullRequest: openPullRequest.state.kind === "ready" ? openPullRequest.run : null,
		setGoal: focusedGoal ? () => editGoal(focusedGoal.instanceId, "objective") : null,
		palette: overlays.palette,
		dispatchPalette,
		openNewSession,
		open,
		show,
		navigate,
		showTab,
		toggleSidebar,
		showBrowser: () => showDetailsTab("browser"),
		toggleTools: display.toggleTools,
		toggleHideTools: display.toggleHideTools,
		toggleHideThinking: display.toggleHideThinking,
	});

	const actions = useMemo(
		(): DashboardActions => ({ send, request, open, focus, start, dismissStart, openNewSession, closeNewSession, changeModule, end: endHost, openFile: setOpenedFile, editGoal, workspaceSettings }),
		[send, request, open, focus, start, dismissStart, openNewSession, closeNewSession, changeModule, endHost, setOpenedFile, editGoal, workspaceSettings],
	);
	const fork = startOf(state.starts, "fork");
	const thread = startOf(state.starts, "thread");
	const shownRef = useRef<readonly ShownThread[]>([]);
	const threads = useMemo(() => (shownRef.current = shownThreads(state.threads, state.hosts, shownRef.current)), [state.threads, state.hosts]);
	const resume = startOf(state.starts, "resume");
	const quick = startOf(state.starts, "quick");
	const pullRequestNew = startOf(state.starts, "pull-request-new");
	const resumeAll = startOf(state.starts, "resume-all");
	const refused = refusedStart(state.starts);
	// The scope whose pull requests `useWorkspaceScope` polls, so the `@` menu reads the entry the page keeps current.
	const status = useMemo(
		(): DashboardStatus => ({ connected: state.connected, starts: { fork, thread, resume, quick, pullRequestNew, resumeAll }, ending: state.ending, pullRequestsScope, scope: windowScope, threads, merges: state.merges, newerHeads: state.newerHeads, reviewDrafts: state.reviewDrafts }),
		[state.connected, fork, thread, resume, quick, pullRequestNew, resumeAll, state.ending, pullRequestsScope, windowScope, threads, state.merges, state.newerHeads, state.reviewDrafts],
	);
	const mentionLists = useMemo(() => ({ hosts: visible.hosts, past: visible.past, projects: rosterProjects }), [visible, rosterProjects]);

	const listPage = listPageOf(page, row);
	const pageArea = useRef<HTMLDivElement>(null);
	const pageAreaWidth = useWidth(pageArea);
	const placement = listPage && listPlacement(listSplits(listPage), sidebars.panels.left.floating, pageAreaWidth);
	const pageList = useMemo(() => listPage && <PageList page={listPage} states={state.modules} sectionTarget={sectionTarget} onSectionTarget={setSectionTarget} />, [listPage, state.modules, sectionTarget]);
	const showSearch = useCallback(() => dispatchPalette({ type: "open" }), [dispatchPalette]);
	const unreadNotices = useMemo(() => state.notices.filter(notice => !notice.read).length, [state.notices]);
	const batteryNotice = useMemo(() => state.notices.find(notice => notice.kind === "battery") ?? null, [state.notices]);

	return (
		<DashboardActionsContext.Provider value={actions}>
			<DashboardStatusContext.Provider value={status}>
				<ScheduledSends.Provider value={state.scheduled}>
					<OpenProjectsContext.Provider value={projects}>
					<BatteryNoticeContext.Provider value={batteryNotice}>
					<SessionListsContext.Provider value={sessions}>
						<div className="relative isolate flex h-svh flex-col bg-sidebar handheld:h-dvh handheld:overflow-x-clip handheld:bg-background pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
							<ThemeBackdrop />
							{/* The sidebar runs the window's height; the page and the details sidebar, each an inset panel on the sidebar's color, sit right of it, under the header while the sidebar is closed. */}
							<SidebarProvider
								className="group/window grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[var(--page-top)_minmax(0,1fr)] pr-1.5 pb-1.5 [grid-template-areas:'sidebar_header_header'_'sidebar_page_details'] handheld:p-0"
							>
								<DashboardSidebar side="left" className="[grid-area:sidebar]" panel={sidebars.panels.left} onResize={width => sidebars.resize("left", width)} onToggle={() => toggleSidebar("left")} address={address}>
									<AppSidebar
										scope={scope}
										sessions={sessions}
										page={page}
										panes={layout.panes}
										row={row}
										onTab={showTab}
										tabs={tabs}
										list={placement?.at === "sidebar" ? pageList : null}
										settings={settings}
										unreadNotices={unreadNotices}
										inboxCount={inbox.items.length}
										usage={state.usage}
										onPickWorkspace={switchWorkspace}
										routineSessionIds={routineSessionIds}
										repairSessionIds={repairSessionIds}
										onSearch={showSearch}
									/>
								</DashboardSidebar>
								<WindowHeader className="[grid-area:header]" />
								<SidebarInset className={cn("inset-panel [grid-area:page] group-has-[#sessions-sidebar[inert]]/window:ml-1.5 handheld:ml-0! handheld:rounded-none handheld:border-0 handheld:shadow-none", (detailsView || pageProject) && !inboxHost && sidebars.panels.right.open && !sidebars.panels.right.floating && "rounded-r-none border-r-0")}>
									<div ref={pageArea} className="flex min-h-0 flex-1">
										{listPage && placement?.at === "column" && (
											<PageListColumn label={pageListLabel(listPage)} max={placement.max}>
												{pageList}
											</PageListColumn>
										)}
										<div className="relative flex min-w-0 flex-1 flex-col">
											<Plans value={state.usage?.plans ?? NO_PLANS}>
												<ActivityVisibility.Provider value={display.activityVisibility}>
													<ToolsExpanded value={display.toolsExpanded}>
														<MentionListsContext.Provider value={mentionLists}>
															<RenderBoundary resetKey={hashForRoute(routeOf(state))}>
																<PageSwitch
																	page={page}
																	hosts={state.hosts}
																	remoteHosts={state.remoteHosts}
																	past={state.past}
																	lastHosts={state.lastHosts}
																	layout={layout}
																	splits={state.splits}
																	models={state.models}
																	modules={state.modules}
																	routines={state.routines}
																	scheduled={state.scheduled}
																	held={state.held}
																	workspaceList={state.workspaceList}
																	trustedProjects={state.trustedProjects}
																	newSessionCompletions={state.newSessionCompletions}
																	connected={state.connected}
																	rosterError={state.rosterError}
																	notices={state.notices}
																	scope={scope}
																	inbox={inbox}
																	defaultWorkspace={defaultWorkspace}
																	maximized={maximized}
																	hasDetails={detailsView !== null}
																	rightOpen={sidebars.panels.right.open}
																	onInboxSession={setInboxSession}
																	inboxDetailsSlot={setInboxDetailsSlot}
																	show={show}
																	close={close}
																	resize={resize}
																	toggleSidebar={toggleSidebar}
																/>
															</RenderBoundary>
															{newSession && (
																<NewSessionDialog
																	target={newSession}
																	defaultWorkspace={defaultWorkspace}
																	workspaces={scope.workspaces}
																	failed={failedNewStart(state.starts, newSession.failed)}
																	connected={state.connected}
																	completions={state.newSessionCompletions}
																/>
															)}
														</MentionListsContext.Provider>
													</ToolsExpanded>
												</ActivityVisibility.Provider>
											</Plans>
										</div>
									</div>
									<TerminalPanel panel={terminal} cwd={focused.workDir ?? workspace ?? "~"} />
								</SidebarInset>
								{detailsView && ((node: ReactNode) => (inboxHost && inboxDetailsSlot ? createPortal(node, inboxDetailsSlot) : node))(
									<DashboardSidebar side="right" className={inboxHost ? undefined : "[grid-area:details]"} panel={sidebars.panels.right} onResize={width => sidebars.resize("right", width)} onToggle={() => toggleSidebar("right")} address={address}>
										<Plans value={state.usage?.plans ?? NO_PLANS}>
											<ActivityVisibility.Provider value={display.activityVisibility}>
												<ToolsExpanded value={display.toolsExpanded}>
													<MentionListsContext.Provider value={mentionLists}>
														<SessionDetails
															key={hashForView(detailsView)}
															view={detailsView}
															working={detailsView.kind === "live" && subjectOf(detailsView, details.host ?? null, details.lastHost).working}
															cwd={details.cwd ?? null}
															hosts={visible.hosts}
															sessionId={details.sessionId}
															host={details.host ?? null}
															lastHost={details.lastHost}
															row={details.row ?? null}
															models={(detailsView.kind === "live" && state.models.get(detailsView.instanceId)) || UNREAD}
															workspaces={workspaces}
														/>
													</MentionListsContext.Provider>
												</ToolsExpanded>
											</ActivityVisibility.Provider>
										</Plans>
									</DashboardSidebar>
								)}
								{pageProject && (
									<DashboardSidebar side="right" className="[grid-area:details]" panel={sidebars.panels.right} onResize={width => sidebars.resize("right", width)} onToggle={() => toggleSidebar("right")} address={address}>
										<MentionListsContext.Provider value={mentionLists}>
											<DetailsSidebarFrame label="Project details" storageKey={PROJECT_TAB_KEY} defaultTab="project" cwd={pageProject.workspace ?? null} tabs={[projectTab(pageProject, workspaces)]} />
										</MentionListsContext.Provider>
									</DashboardSidebar>
								)}
								{refused && <ProjectTrustDialog key={refused.reqId} ask={refused.trust} connected={state.connected} onTrust={() => trustAndStart(refused)} onCancel={() => dismissTrust(refused.reqId)} />}
								<GetStarted
									route={page?.kind === "get-started" && !newSession}
									vacantHome={!page && layout.panes.length === 0 && !newSession}
									firstSession={firstSessionFact({ hosts: state.hosts.length, past: state.past.length, listed: state.listed, connected: state.connected, rosterError: state.rosterError })}
									rosterError={state.rosterError}
									onClose={() => show(layout)}
								/>
								{overlays.openedFile !== null && <FileDialog key={textFileUrl(overlays.openedFile)} target={overlays.openedFile} onClose={() => setOpenedFile(null)} />}
								{goalEditor && editedGoal && editedGoal.goal.kind !== "off" && (
									<GoalDialog
										key={goalEditor.instanceId}
										goal={editedGoal.goal.kind === "set" && editedGoal.goal.goal.status !== "complete" ? editedGoal.goal.goal : null}
										focus={goalEditor.focus}
										continues={editedGoal.goal.continues}
										onClose={() => setGoalEditor(null)}
										onSave={async change => { await request({ t: "goal", instanceId: goalEditor.instanceId, change }); setGoalEditor(null); }}
									/>
								)}
								<CommandPalette
									state={overlays.palette}
									dispatch={dispatchPalette}
									hosts={visible.hosts}
									past={visible.past}
									workspaces={workspaces}
									workspace={workspace}
									onOpenSession={openFromPalette}
									onPickWorkspace={switchWorkspace}
									unavailable={unavailable}
								/>
							</SidebarProvider>
							<LinkPreviewCard />
						</div>
					</SessionListsContext.Provider>
					</BatteryNoticeContext.Provider>
					</OpenProjectsContext.Provider>
				</ScheduledSends.Provider>
			</DashboardStatusContext.Provider>
		</DashboardActionsContext.Provider>
	);
}
