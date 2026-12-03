/** `PromptChip`, a skill, file, pull request, or other reference in a prompt drawn as one unit, in the composer and transcript: an icon and a label in its kind's color. */
import { IconAiBotHead, IconConsole, IconCursorClick, IconFileText, IconFlag1, IconFolderOpen, IconMagicWand, IconPullRequest } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { ChipKind, PromptToken } from "../prompt-tokens";

/** Each kind's tone from the theme's tokens; the `$` menu's commands and skills share one, as omp may list a skill as a command, and a project or session reads in the text's own color, told apart by its icon. */
const CHIP: Record<ChipKind, { icon: IconComponent; name: string; tone: string }> = {
	skill: { icon: IconMagicWand, name: "Skill", tone: "text-chart-4" },
	command: { icon: IconConsole, name: "Command", tone: "text-chart-4" },
	file: { icon: IconFileText, name: "File", tone: "text-info-foreground" },
	directory: { icon: IconFolderOpen, name: "Folder", tone: "text-info-foreground" },
	"pull-request": { icon: IconPullRequest, name: "Pull request", tone: "text-success-foreground" },
	project: { icon: IconFlag1, name: "Project", tone: "text-foreground" },
	session: { icon: IconAiBotHead, name: "Session", tone: "text-foreground" },
	annotation: { icon: IconCursorClick, name: "Browser annotation", tone: "text-warning-foreground" },
};

export const isChipKind = (value: unknown): value is ChipKind => typeof value === "string" && Object.hasOwn(CHIP, value);

export type ChipProps = Pick<PromptToken, "kind" | "label" | "target">;

const truncate = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** What the tooltip names: the path a file chip shortens, the text a command or skill runs, the start of a Browser annotation's text, or the words a long label truncates. */
const detail = ({ kind, label, target }: ChipProps): string =>
	kind === "file" || kind === "directory"
		? target
		: kind === "skill"
			? `/skill:${target}`
			: kind === "command"
				? `/${target}`
				: kind === "annotation"
					? truncate(target.replace(/\s+/g, " "), 240)
					: label;

/** A reference in a prompt, drawn as one unit: the composer's chips and the transcript's. */
export function PromptChip(props: ChipProps) {
	const { icon: Icon, name, tone } = CHIP[props.kind];
	return (
		<Tooltip content={detail(props)}>
			<span data-chip={props.kind} className={cn("mx-px inline-flex max-w-[18rem] items-center gap-1 align-bottom font-medium", tone)}>
				<Icon aria-hidden className="size-3.5 shrink-0" />
				<span className="sr-only">{name}:</span>
				<span className="truncate">{props.label}</span>
			</span>
		</Tooltip>
	);
}
