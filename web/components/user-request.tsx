import { type ReactNode, type RefObject, useEffect } from "react";
import { type Question, type QuestionAnswer, QuestionCard } from "@/components/question-card";
import { ApprovalCard, KeyHint } from "@/components/ui/approval-card";
import { Button } from "@/components/ui/button";
import { PermissionRequest } from "@/components/ui/permission-request";
import { cn } from "@/lib/utils";
import type { AskReply, UserAnswer, UserRequest } from "../../src/shared/sessions";
import { errorText } from "../../src/json";
import { type RequestDraftHandle, useRequestDraft } from "../request-drafts";
import { type ShortcutHandler, useShortcuts } from "../shortcuts";
import { toasts } from "./toaster";

const CONFIRM_ROWS = [{ title: "Yes" }, { title: "No" }];

/** The row after an `ask` question's own, which opens a text field; omp offers it on every question. */
const OTHER_ROW = { title: "Other", description: "Type your own answer" };

type AskRequest = Extract<UserRequest, { kind: "ask" }>;
type StepRequest = Exclude<UserRequest, { kind: "ask" }>;

/** omp's own labels can carry Nerd Font glyphs that the page's fonts lack; an answer keeps the label. */
const shownLabel = (label: string): string => label.replace(/\p{Co}/gu, "").trim();

/** The `(N selected) ` count omp puts before a multi-select question for its terminal, which the ticked rows show here. */
const SELECTED_COUNT = /\(\d+ selected\) (?=[^\n]*$)/;

/** The request as one question. Row indices are omp's option indices, so a pick maps back to omp's label. */
function questionOf(request: StepRequest): Question {
	switch (request.kind) {
		case "select": {
			const multi = request.checkboxes > 0;
			const rows = multi ? request.options.slice(0, request.checkboxes) : request.options;
			return {
				kind: "options",
				title: multi ? request.title.replace(SELECTED_COUNT, "") : request.title,
				options: rows.map(option => ({ title: shownLabel(option.label), description: option.description ?? undefined })),
				layout: rows.some(option => (option.description?.length ?? 0) > 48) ? "stacked" : "inline",
				multi,
			};
		}
		case "confirm":
			return { kind: "options", title: request.title, description: request.message || undefined, options: CONFIRM_ROWS, layout: "inline" };
		case "text":
			return {
				kind: "text",
				title: request.title,
				field: request.field,
				placeholder: request.placeholder ?? undefined,
				submitLabel: "Send",
			};
		default: {
			const unhandled: never = request;
			return unhandled;
		}
	}
}

function answerOf(request: StepRequest, answer: QuestionAnswer): UserAnswer | null {
	switch (request.kind) {
		case "select": {
			const option = answer.kind === "option" ? request.options[answer.index] : undefined;
			return option ? { kind: "value", value: option.label } : null;
		}
		case "confirm":
			return answer.kind === "option" ? { kind: "confirm", confirmed: answer.index === 0 } : null;
		case "text":
			return answer.kind === "text" ? { kind: "value", value: answer.text } : null;
		default: {
			const unhandled: never = request;
			return unhandled;
		}
	}
}

/**
 * An omp tool approval, which reaches a host without an approval dialog as a select: the prompt `requestApproval` in
 * omp's `tools/approval.ts` writes, `Allow tool: <name>` then optional `Origin:` and `Reason:` lines and the call's
 * details, and the choices `approvalChoiceLabels` lists, ending in Deny. Any other select is a plain question.
 */
interface ToolApproval {
	tool: string;
	origin?: string;
	reason?: string;
	details: string[];
	/** omp's option index of Deny, the last; every option before it allows. */
	deny: number;
}

function toolApprovalOf(request: StepRequest): ToolApproval | null {
	if (request.kind !== "select") return null;
	const [first = "", ...details] = request.title.split("\n");
	const tool = /^Allow tool: (.+)$/.exec(first)?.[1];
	const deny = request.options.length - 1;
	if (tool === undefined || deny < 1 || request.options[deny]?.label !== "Deny") return null;
	const header = (key: string): string | undefined => (details[0]?.startsWith(key) ? details.shift()?.slice(key.length) : undefined);
	const origin = header("Origin: ");
	const reason = header("Reason: ");
	return { tool, origin, reason, details, deny };
}

/** An allow choice as a button: omp's once and session choices by how long they last, a grant by its own label. */
function scopeLabel(label: string): string {
	if (label === "Approve" || label === "Approve Once") return "Allow once";
	if (/^Approve .+ for this session$/.test(label)) return "Allow for session";
	return shownLabel(label);
}

/** The key that picks an option, while it has one. */
const keyOf = (index: number): string => (index < 9 ? String(index + 1) : "");

interface UserRequestCardProps {
	request: UserRequest;
	/** Names the answer's draft, which every card with this key shares, such as the composer's and the image viewer's; omitted, the card keeps its own. */
	draftKey?: string;
	/** How many more questions wait behind this one. */
	queued: number;
	/** Sends the answer; a rejection lets the card take another, and shows why. */
	onAnswer: (answer: UserAnswer) => Promise<void>;
	/** Whether 1 to 9 pick this card's options: only in the focused pane, so a key never answers another pane's question. */
	shortcuts: boolean;
	/** Where the card leaves what 1 to 9 do while they pick its options, for the composer, which answers with them while its draft is empty; `null` while they pick none. */
	answerKeys?: RefObject<ShortcutHandler | null>;
}

/** 1 to 9 pick the card's options with `answer` page-wide while `on`, and the composer is handed the same answer through `answerKeys`. */
function useAnswerKeys(on: boolean, answer: ShortcutHandler, answerKeys: RefObject<ShortcutHandler | null> | undefined): void {
	useShortcuts(on ? { answer } : {});
	useEffect(() => {
		if (!answerKeys) return;
		answerKeys.current = on ? answer : null;
		return () => {
			answerKeys.current = null;
		};
	});
}

/** Sends one answer at a time: the roster drops an answered request a moment later, and until then every card of the question ignores more input. */
const replyWith =
	({ read, change }: RequestDraftHandle, onAnswer: (answer: UserAnswer) => Promise<void>) =>
	(answer: UserAnswer): void => {
		if (read().sent) return;
		change({ sent: true });
		onAnswer(answer).catch((error: unknown) => {
			change({ sent: false });
			toasts({ title: "Could not answer", description: errorText(error) });
		});
	};

/** The card's top line: what the question is, when omp stops waiting, and how many more wait. */
function statusOf(request: UserRequest, queued: number, prefix: string[] = []): string {
	return [
		...prefix,
		request.deadline === null ? "Waiting for your answer" : `Answer by ${new Date(request.deadline).toLocaleTimeString()}`,
		queued > 0 && `${queued} more waiting`,
	]
		.filter(Boolean)
		.join(" · ");
}

function CardHeader({ status, sent, onDismiss }: { status: string; sent: boolean; onDismiss: () => void }) {
	return (
		<>
			<span role="status">{status}</span>
			<Button variant="ghost" size="compact" className="-my-1 ml-auto" disabled={sent} onClick={onDismiss}>
				Dismiss
			</Button>
		</>
	);
}

/**
 * A question the session waits on, answered here instead of in the omp terminal. Keyed by request id: a terminal
 * session sends each step of an `ask` as a new request, and a multi-select pick comes back as a fresh copy with the row
 * checked; a dashboard session sends the whole `ask` as one request.
 */
export function UserRequestCard(props: UserRequestCardProps) {
	const { request } = props;
	return request.kind === "ask" ? <AskCard {...props} request={request} /> : <StepCard {...props} request={request} />;
}

function StepCard({ request, draftKey, queued, onAnswer, shortcuts, answerKeys }: UserRequestCardProps & { request: StepRequest }) {
	const handle = useRequestDraft(draftKey, []);
	const { sent, picked, text } = handle.draft;
	const reply = replyWith(handle, onAnswer);
	const question = questionOf(request);
	const approval = toolApprovalOf(request);
	const choose = (choice: QuestionAnswer): void => {
		if (choice.kind === "option") handle.change({ picked: choice.index });
		const answer = answerOf(request, choice);
		if (answer) reply(answer);
	};
	useAnswerKeys(
		shortcuts,
		key => {
			if (question.kind !== "options" || key >= question.options.length) return false;
			choose({ kind: "option", index: key });
		},
		answerKeys,
	);
	const header = <CardHeader status={statusOf(request, queued)} sent={sent} onDismiss={() => reply({ kind: "cancel" })} />;
	// A ticked checkbox shows at once and keeps the card live: omp answers it with the same select, its row checked.
	const toggled = request.kind === "select" && picked !== null && picked < request.checkboxes ? picked : null;
	const shared = {
		"aria-busy": sent || undefined,
		className: cn("mb-3", sent && toggled === null && "pointer-events-none opacity-60"),
	};

	if (approval && request.kind === "select") {
		return (
			<PermissionRequest
				{...shared}
				tool={approval.tool}
				reason={approval.reason ?? approval.origin}
				details={approval.details}
				label={header}
				allows={request.options.slice(0, approval.deny).map((option, index) => ({ label: scopeLabel(option.label), hint: keyOf(index) }))}
				denyHint={keyOf(approval.deny)}
				onAllow={index => choose({ kind: "option", index })}
				onDeny={() => choose({ kind: "option", index: approval.deny })}
			/>
		);
	}
	if (request.kind === "confirm") {
		return (
			<ApprovalCard
				{...shared}
				title={request.title}
				description={request.message || undefined}
				label={header}
				actions={[1, 0].map(index => (
					<Button key={index} variant={index === 0 ? "primary" : "ghost"} onClick={() => choose({ kind: "option", index })} className={cn("pr-2", index !== 0 && "text-foreground")}>
						<span className="inline-flex items-center gap-2">
							{CONFIRM_ROWS[index]?.title}
							<KeyHint>{keyOf(index)}</KeyHint>
						</span>
					</Button>
				))}
			/>
		);
	}
	let checked: number[] = picked === null ? [] : [picked];
	let footer: ReactNode = null;
	if (request.kind === "select") {
		checked = toggled === null ? request.checked : request.checked.includes(toggled) ? request.checked.filter(index => index !== toggled) : [...request.checked, toggled];
		if (request.checkboxes > 0) {
			footer = (
				<div className="flex items-center justify-end gap-2 -mx-2 sm:-mx-3">
					{request.options.slice(request.checkboxes).map((option, offset) => (
						<Button key={option.label} size="sm" onClick={() => choose({ kind: "option", index: request.checkboxes + offset })}>
							{/* Without the status mark omp puts before an action, such as the ✓ of Done selecting. */}
							{shownLabel(option.label).replace(/^[^\p{L}\p{N}]+/u, "")}
						</Button>
					))}
				</div>
			);
		}
	}
	return (
		<QuestionCard
			{...shared}
			question={question}
			checked={checked}
			text={text ?? (request.kind === "text" ? request.prefill : "")}
			onTextChange={typed => handle.change({ text: typed })}
			footer={footer}
			onAnswer={choose}
			header={header}
			className={cn(shared.className, "max-w-none")}
		/>
	);
}

/**
 * A whole `ask` call, one question at a time. A single-select pick moves to the next question; a multi-select question
 * toggles its rows and moves on with its button. The last question sends every answer at once, as omp takes them.
 */
function AskCard({ request, draftKey, queued, onAnswer, shortcuts, answerKeys }: UserRequestCardProps & { request: AskRequest }) {
	const handle = useRequestDraft(draftKey, request.questions);
	const { sent, step, replies, typing, text } = handle.draft;
	const reply = replyWith(handle, onAnswer);
	// Each question and its text field start with the answer given before.
	const goTo = (next: number): void => handle.change({ step: next, typing: false, text: null });
	const question = request.questions[step]!;
	const current = replies[step]!;
	const last = step === request.questions.length - 1;

	const advance = (next: AskReply[]): void => {
		if (last) {
			handle.change({ replies: next, typing: false, text: null });
			reply({ kind: "ask", answers: next });
		} else handle.change({ replies: next, step: step + 1, typing: false, text: null });
	};
	const update = (changed: AskReply): AskReply[] => replies.map((existing, index) => (index === step ? changed : existing));

	const rows = question.options.map((option, index) => ({
		title: index === question.recommended && !/\(recommended\)/i.test(option.label) ? `${shownLabel(option.label)} (Recommended)` : shownLabel(option.label),
		description: option.description ?? undefined,
	}));
	// A question with no options, a text field of the `ask` tool's form, only takes typed text; left blank, it keeps the field's value.
	const freeText = question.options.length === 0;
	const shown: Question = typing || freeText
		? {
				kind: "text",
				title: question.question,
				images: question.images,
				description: freeText ? "Leave this blank to keep the value the agent filled in." : undefined,
				field: "line",
				placeholder: "Type your answer…",
				submitLabel: last && !question.multi ? "Send" : "Next",
				allowEmpty: freeText,
			}
		: {
				kind: "options",
				title: question.question,
				images: question.images,
				options: [...rows, OTHER_ROW],
				layout: question.options.some(option => (option.description?.length ?? 0) > 48) ? "stacked" : "inline",
				multi: question.multi,
			};
	const checked = [
		...current.selected.map(label => question.options.findIndex(option => option.label === label)),
		...(current.custom === null ? [] : [question.options.length]),
	];

	const choose = (choice: QuestionAnswer): void => {
		if (choice.kind === "text") {
			// A multi-select question keeps its picks beside the typed text and goes back to its rows.
			if (question.multi) {
				handle.change({ replies: update({ ...current, custom: choice.text }), typing: false, text: null });
			} else advance(update({ ...current, selected: [], custom: choice.text }));
			return;
		}
		if (choice.index === question.options.length) {
			if (question.multi && current.custom !== null) handle.change({ replies: update({ ...current, custom: null }) });
			else handle.change({ typing: true });
			return;
		}
		const label = question.options[choice.index]!.label;
		if (!question.multi) {
			advance(update({ id: question.id, selected: [label], custom: null }));
			return;
		}
		const selected = current.selected.includes(label) ? current.selected.filter(existing => existing !== label) : [...current.selected, label];
		handle.change({ replies: update({ ...current, selected }) });
	};
	useAnswerKeys(
		shortcuts && !typing && !freeText,
		key => {
			if (key > question.options.length) return false;
			choose({ kind: "option", index: key });
		},
		answerKeys,
	);

	const back = step > 0 && (
		<Button
			variant="ghost"
			size="sm"
			onClick={() => goTo(step - 1)}
		>
			Back
		</Button>
	);
	// A single-select question answered before moves on with its pick kept, so Back and Next walk the questions freely.
	const answered = current.selected.length > 0 || current.custom !== null;
	const forward = !question.multi && !freeText && !last && answered && (
		<Button
			variant="ghost"
			size="sm"
			onClick={() => goTo(step + 1)}
		>
			Next
		</Button>
	);
	let footer: ReactNode = null;
	if (freeText) footer = back;
	else if (!typing && (question.multi || back || forward)) {
		footer = (
			<div className="flex items-center justify-end gap-2 -mx-2 sm:-mx-3">
				{back}
				{forward}
				{question.multi && (
					<Button size="sm" onClick={() => advance(replies)}>
						{last ? "Send" : "Next"}
					</Button>
				)}
			</div>
		);
	}

	const position = request.questions.length > 1 ? `Question ${step + 1} of ${request.questions.length}` : "";
	return (
		<QuestionCard
			// Only the rows or the text field start afresh: a remount of the whole card would close the viewer of its pictures.
			answerKey={`${step}:${typing}`}
			question={shown}
			checked={checked}
			text={text ?? current.custom ?? ""}
			footer={footer}
			onAnswer={choose}
			// A free-text question keeps its draft, so Back and Next bring it back.
			onTextChange={typed => handle.change({ text: typed, ...(freeText && { replies: update({ ...current, custom: typed.trim() || null }) }) })}
			// Escape in the text field goes back to the rows. Only Dismiss drops the question: an Escape meant for a window that just closed lands here.
			onKeyDown={event => {
				if (event.key !== "Escape" || !typing) return;
				event.preventDefault();
				handle.change({ typing: false, text: null });
			}}
			header={
				<CardHeader status={statusOf(request, queued, [question.header ?? "", position])} sent={sent} onDismiss={() => reply({ kind: "cancel" })} />
			}
			aria-busy={sent || undefined}
			className={cn("mb-3 max-w-none", sent && "pointer-events-none opacity-60")}
		/>
	);
}
