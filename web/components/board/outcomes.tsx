/**
 * A Board task's outcomes, its "done when" checklist: `OutcomesField`, where the Board's composer takes one outcome per
 * line, and `OutcomeList`, which the Board thread shows under the Board task with what its session reported.
 */
import { IconChecklist, IconCircleCheck, IconCircleDashed, IconCircleX, IconCrossMedium } from "central-icons";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import type { IconComponent } from "@/lib/icon-context";
import { cn } from "@/lib/utils";
import type { BoardOutcome } from "../../../templates/omp/agent/extensions/board/log";

/** The outcomes `text` holds, one per non-blank line. */
export const outcomeLines = (text: string): string[] => text.split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);

/** The composer's "done when" field, inside the composer's `board.post` control: an **Add outcomes** button while `value` is `null`, else the box that takes one outcome per line, with a button that removes it. */
export function OutcomesField({ value, onValue }: { value: string | null; onValue: (value: string | null) => void }) {
	const id = useId();
	if (value === null)
		return (
			<div className="px-5 pb-1.5">
				<Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => onValue("")}>
					<IconChecklist aria-hidden />
					Add outcomes
				</Button>
			</div>
		);
	return (
		<div className="px-5 pb-2">
			<div className="flex flex-col gap-1 rounded-lg border border-border bg-background py-2 pr-1.5 pl-3 focus-within:border-ring">
				<div className="flex items-center gap-2">
					<label htmlFor={id} className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
						<IconChecklist aria-hidden className="size-3.5 text-muted-foreground" />
						Done when
					</label>
					<span className="min-w-0 truncate text-xs text-muted-foreground">One outcome per line. The session checks each before it finishes.</span>
					<Tooltip content="Remove outcomes">
						<Button variant="ghost" size="icon-xs" aria-label="Remove outcomes" className="ml-auto" onClick={() => onValue(null)}>
							<IconCrossMedium />
						</Button>
					</Tooltip>
				</div>
				<textarea
					id={id}
					autoFocus
					value={value}
					rows={2}
					placeholder={"The Settings page has a dark mode switch\nThe theme changes without a reload"}
					onChange={event => onValue(event.target.value)}
					className="field-sizing-content max-h-40 min-h-10 resize-none bg-transparent pr-1.5 text-sm outline-none placeholder:text-muted-foreground"
				/>
			</div>
		</div>
	);
}

/** Each report's mark, so an outcome reads by its shape as well as its colour. */
const MARKS: Record<"met" | "failed" | "pending", { icon: IconComponent; tone: string; label: string }> = {
	met: { icon: IconCircleCheck, tone: "text-emerald-600 dark:text-emerald-400", label: "Met" },
	failed: { icon: IconCircleX, tone: "text-red-600 dark:text-red-400", label: "Not met" },
	pending: { icon: IconCircleDashed, tone: "text-muted-foreground", label: "Not checked yet" },
};

/** The Board task's "done when" checklist under its message in the Board thread: a check, a cross, or a dashed circle for each outcome, with its session's proof under it; nothing when it has none. */
export function OutcomeList({ outcomes }: { outcomes: BoardOutcome[] }) {
	if (outcomes.length === 0) return null;
	const met = outcomes.filter(outcome => outcome.met === true).length;
	return (
		<section aria-label="Done when" className="mt-2 flex max-w-conversation flex-col gap-2 rounded-lg border border-border px-3 py-2.5">
			<h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
				<IconChecklist aria-hidden className="size-3.5" />
				Done when
				<span className="ml-auto tabular-nums">
					{met} of {outcomes.length} met
				</span>
			</h3>
			<ul className="flex flex-col gap-2">
				{outcomes.map((outcome, index) => {
					const { icon: Icon, tone, label } = MARKS[outcome.met === null ? "pending" : outcome.met ? "met" : "failed"];
					return (
						<li key={index} className="flex gap-2">
							<Icon aria-hidden className={cn("mt-0.5 size-4 shrink-0", tone)} />
							<div className="min-w-0 flex-1 text-sm">
								<p className="break-words">
									<span className="sr-only">{label}: </span>
									{outcome.text}
								</p>
								{outcome.proof && <p className="mt-0.5 break-words whitespace-pre-wrap text-xs text-muted-foreground">{outcome.proof}</p>}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
