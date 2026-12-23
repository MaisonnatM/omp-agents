/** `AskRecordCard`: the questions an agent asked, each with the user's answer under it, which unfolds to the question's context and the options the user left. */
import { IconBubbleQuestion, IconCheckmark1, IconChevronRightSmall } from "central-icons";
import type { AskedQuestion, AskRecord } from "../../src/shared/transcript";
import { activityControl } from "../activity";

const UNANSWERED: Record<Exclude<AskRecord["ending"], "answered">, string> = {
	timedOut: "Time ran out before you answered",
	interrupted: "You sent a message instead of answering",
	cancelled: "You closed this without answering",
};

/** What the card's heading says: how many questions got an answer, or why none did. */
function headingOf({ ending, questions }: AskRecord): string {
	const answered = questions.filter(question => question.answer.length > 0).length;
	if (answered === 0) return ending === "answered" ? "You left this blank" : UNANSWERED[ending];
	if (answered < questions.length) return `You answered ${answered} of ${questions.length} questions`;
	return answered === 1 ? "You answered" : `You answered ${answered} questions`;
}

function QuestionLine({ question, unanswered }: { question: AskedQuestion; unanswered: boolean }) {
	const { title, context, options, answer, notes } = question;
	const left = options.filter(option => !answer.includes(option));
	const folds = context !== "" || left.length > 0 || notes.length > 0;
	const line = (
		<span className="flex min-w-0 flex-1 flex-col gap-1.5">
			<span className={folds ? "line-clamp-2 font-medium text-pretty group-open/line:line-clamp-none" : "font-medium text-pretty"}>{title}</span>
			{answer.map((text, index) => (
				<span key={index} className="flex items-start gap-2">
					<IconCheckmark1 aria-hidden className="mt-0.5 size-4 shrink-0 text-success-foreground" />
					<span className="min-w-0 whitespace-pre-wrap">{text}</span>
				</span>
			))}
			{unanswered && <span className="text-muted-foreground">No answer</span>}
		</span>
	);
	if (!folds) return <div className="flex px-4 py-3">{line}</div>;
	return (
		<details className="group/line">
			<summary
				{...activityControl("transcript.ask-unfold")}
				className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-hover/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden"
			>
				{line}
				<IconChevronRightSmall aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open/line:rotate-90" />
			</summary>
			<div className="flex flex-col gap-3 px-4 pt-1 pb-4 text-muted-foreground">
				{left.length > 0 && (
					<div className="flex flex-col gap-1.5">
						<p className="text-xs">{answer.length > 0 ? "Other options" : "Options"}</p>
						<ul className="flex list-disc flex-col gap-1.5 pl-6">
							{left.map(option => <li key={option}>{option}</li>)}
						</ul>
					</div>
				)}
				{notes.map((note, index) => <p key={index} className="whitespace-pre-wrap">Your note on {note}</p>)}
				{context && (
					<div className="flex flex-col gap-1.5">
						<p className="text-xs">Context</p>
						<p className="whitespace-pre-wrap">{context}</p>
					</div>
				)}
			</div>
		</details>
	);
}

export function AskRecordCard({ record }: { record: AskRecord }) {
	const answered = record.questions.some(question => question.answer.length > 0);
	return (
		<section data-item="ask" aria-label="Questions and answers" className="my-1 w-full max-w-2xl shrink-0 divide-y divide-border self-start overflow-hidden rounded-lg border border-border bg-card text-sm wrap-anywhere">
			<p className="flex items-center gap-2 bg-muted px-4 py-2 text-muted-foreground">
				<IconBubbleQuestion aria-hidden className="size-4 shrink-0" />
				{headingOf(record)}
			</p>
			{record.questions.map(question => (
				<QuestionLine key={question.id} question={question} unanswered={answered && question.answer.length === 0} />
			))}
		</section>
	);
}
