/** `AskRecordCard`: the questions an agent asked, the options it offered, and the answers the user gave, as they stay in the transcript. */
import { IconBubbleQuestion, IconCheckmark1 } from "central-icons";
import type { AskRecord } from "../../src/shared/transcript";

const ENDING: Record<AskRecord["ending"], string> = {
	answered: "You answered",
	timedOut: "Time ran out before you answered",
	interrupted: "You sent a message instead of answering",
	cancelled: "You closed this without answering",
};

export function AskRecordCard({ record }: { record: AskRecord }) {
	const answered = record.questions.some(question => question.answer.length > 0);
	return (
		<section data-item="ask" aria-label="Questions and answers" className="my-1 flex w-full max-w-2xl flex-col gap-4 self-start rounded-lg border border-border bg-card p-4 text-sm">
			<p className="flex items-center gap-2 text-xs text-muted-foreground">
				<IconBubbleQuestion aria-hidden className="size-4 shrink-0" />
				{ENDING[record.ending]}
			</p>
			{record.questions.map(question => (
				<div key={question.id} className="flex min-w-0 flex-col gap-1.5 wrap-anywhere">
					<p className="font-medium">{question.title}</p>
					{question.context && <p className="whitespace-pre-wrap text-muted-foreground">{question.context}</p>}
					<ul className="flex flex-col gap-0.5 empty:hidden">
						{[...new Set([...question.options, ...question.answer])].map(option =>
							question.answer.includes(option) ? (
								<li key={option} className="flex items-start gap-2 rounded-md bg-muted px-2.5 py-1.5">
									<IconCheckmark1 role="img" aria-label="Your answer:" className="mt-0.5 size-4 shrink-0" />
									<span className="min-w-0 whitespace-pre-wrap">{option}</span>
								</li>
							) : (
								<li key={option} className="py-1.5 pr-2.5 pl-8.5 text-muted-foreground">{option}</li>
							),
						)}
					</ul>
					{answered && question.answer.length === 0 && <p className="text-muted-foreground italic">No answer</p>}
					{question.notes.map((note, index) => (
						<p key={index} className="whitespace-pre-wrap text-muted-foreground">Your note on {note}</p>
					))}
				</div>
			))}
		</section>
	);
}
