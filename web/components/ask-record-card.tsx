/** `AskRecordCard`: the questions an agent asked and the user's answers, one line each, which unfolds to the question's context and the options the user left. */
import { IconBubbleQuestion, IconCheckmark1, IconChevronRightSmall } from "central-icons";
import type { AskedQuestion, AskRecord } from "../../src/shared/transcript";
import { activityControl } from "../activity";

const UNANSWERED: Record<AskRecord["ending"], string> = {
	answered: "No answer",
	timedOut: "Time ran out before you answered",
	interrupted: "You sent a message instead of answering",
	cancelled: "You closed this without answering",
};

function QuestionLine({ question, unanswered }: { question: AskedQuestion; unanswered: string }) {
	const { title, context, options, answer, notes } = question;
	const answered = answer.length > 0;
	const left = options.filter(option => !answer.includes(option));
	// With nothing to unfold, the line shows its whole answer instead of cutting it.
	const folds = context !== "" || left.length > 0 || notes.length > 0;
	const Icon = answered ? IconCheckmark1 : IconBubbleQuestion;
	const line = (
		<>
			<Icon aria-hidden className={answered ? "mt-0.5 size-4 shrink-0" : "mt-0.5 size-4 shrink-0 text-muted-foreground"} />
			<span className="flex min-w-0 flex-1 flex-col gap-0.5 group-open/line:gap-1.5">
				<span className="text-muted-foreground">{title}</span>
				{answer.map((text, index) => (
					<span key={index} className={folds ? "line-clamp-1 font-medium group-open/line:line-clamp-none group-open/line:whitespace-pre-wrap" : "font-medium whitespace-pre-wrap"}>{text}</span>
				))}
				{!answered && <span className="text-muted-foreground italic">{unanswered}</span>}
			</span>
		</>
	);
	if (!folds) return <div className="flex items-start gap-2 px-3 py-2.5">{line}</div>;
	return (
		<details className="group/line">
			<summary
				{...activityControl("transcript.ask-unfold")}
				className="flex cursor-pointer list-none items-start gap-2 px-3 py-2.5 transition-colors hover:bg-hover/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden"
			>
				{line}
				<IconChevronRightSmall aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open/line:rotate-90" />
			</summary>
			<div className="flex flex-col gap-1.5 px-9 pt-1 pb-3 text-muted-foreground">
				{context && <p className="whitespace-pre-wrap">{context}</p>}
				{left.length > 0 && (
					<>
						<p className="mt-1 text-xs">{answered ? "Other options" : "Options"}</p>
						<ul className="flex flex-col gap-1.5">
							{left.map(option => <li key={option}>{option}</li>)}
						</ul>
					</>
				)}
				{notes.map((note, index) => <p key={index} className={index === 0 ? "mt-2 whitespace-pre-wrap" : "whitespace-pre-wrap"}>Your note on {note}</p>)}
			</div>
		</details>
	);
}

export function AskRecordCard({ record }: { record: AskRecord }) {
	const answered = record.questions.some(question => question.answer.length > 0);
	return (
		<section data-item="ask" aria-label="Questions and answers" className="my-1 w-full max-w-2xl shrink-0 divide-y divide-border self-start overflow-hidden rounded-lg border border-border bg-card text-sm wrap-anywhere">
			{record.questions.map(question => (
				<QuestionLine key={question.id} question={question} unanswered={answered ? UNANSWERED.answered : UNANSWERED[record.ending]} />
			))}
		</section>
	);
}
