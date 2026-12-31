import { useState } from "react";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { isPhonePage } from "../../api";
import { hashForSettings, type SettingsRoute, settingsMatching } from "../../routing";
import { isTouch } from "../../use-phone-width";
import { Kbd } from "../kbd";
import { SidebarSearch } from "../sidebar-search";

interface SettingsNavProps {
	route: SettingsRoute;
}

/**
 * The sidebar while the Settings page is open: a search over the sections' names and keywords, with the cursor in it
 * on open unless a finger is the pointer, where the arrows move the highlighted match and Enter opens it; then each group's sections under its
 * label, those the workspace picker changes last.
 */
export function SettingsNav({ route: { section } }: SettingsNavProps) {
	const [query, setQuery] = useState("");
	const [highlight, setHighlight] = useState(0);
	const groups = settingsMatching(query, { phone: isPhonePage() });
	const matches = query.trim() ? groups.flatMap(({ entries }) => entries) : [];
	const highlighted = matches[Math.min(highlight, matches.length - 1)];
	return (
		<>
			<SidebarGroup
				onKeyDown={event => {
					if (matches.length === 0 || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
					event.preventDefault();
					const at = Math.min(highlight, matches.length - 1);
					setHighlight((at + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
				}}
			>
				<SidebarSearch
					label="Filter the settings"
					placeholder="Search settings"
					query={query}
					onQuery={next => {
						setQuery(next);
						setHighlight(0);
					}}
					shortcut="settingsSearch"
					autoFocus={!isTouch()}
					onEnter={highlighted ? () => (location.hash = hashForSettings(highlighted.value)) : undefined}
				/>
			</SidebarGroup>
			{groups.length === 0 && (
				<SidebarGroup>
					<p className="px-2 py-1 text-xs text-muted-foreground">{`No settings match “${query.trim()}”`}</p>
				</SidebarGroup>
			)}
			{groups.map(({ group, entries }) => (
				<SidebarGroup key={group.value}>
					<SidebarGroupLabel>{group.label}</SidebarGroupLabel>
					<SidebarMenu aria-label={`${group.label} settings`}>
						{entries.map(({ value, label, icon }) => (
							<SidebarMenuItem key={value}>
								<SidebarMenuButton asChild icon={icon} isActive={section === value} className={value === highlighted?.value ? "rounded-md bg-muted" : undefined}>
									<a href={hashForSettings(value)} aria-current={section === value ? "page" : undefined}>
										{label}
									</a>
								</SidebarMenuButton>
								{value === highlighted?.value && <Kbd aria-hidden size="sm" className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2">↵</Kbd>}
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</SidebarGroup>
			))}
		</>
	);
}
