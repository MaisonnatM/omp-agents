/** `SessionQuestionCard`, the question a live session waits on, and `SessionQuestion`, which has the image viewer opened from the session's content show it too. */
import type { ReactNode, RefObject } from "react";
import type { LiveView, UserRequest } from "../../src/shared/sessions";
import type { ShortcutHandler } from "../shortcuts";
import { useDashboardActions } from "./dashboard-context";
import { ViewerQuestion } from "./media-viewer";
import { UserRequestCard } from "./user-request";

interface SessionQuestionCardProps {
	view: LiveView;
	/** The questions the session waits on; the first shows. */
	requests: UserRequest[];
	shortcuts: boolean;
	answerKeys?: RefObject<ShortcutHandler | null>;
}

/** The first of `requests`, answered to the session. Every card of one question shares its draft. */
export function SessionQuestionCard({ view, requests, shortcuts, answerKeys }: SessionQuestionCardProps) {
	const { request: send } = useDashboardActions();
	const [request] = requests;
	if (!request) return null;
	const { instanceId } = view;
	return (
		<UserRequestCard
			key={request.id}
			request={request}
			draftKey={`${instanceId}/${request.id}`}
			queued={requests.length - 1}
			onAnswer={answer => send({ t: "answer", instanceId, requestId: request.id, answer })}
			shortcuts={shortcuts}
			answerKeys={answerKeys}
		/>
	);
}

/** Without the pictures its questions show, which would open a second viewer over the first. */
const withoutPictures = (request: UserRequest): UserRequest => (request.kind === "ask" ? { ...request, questions: request.questions.map(question => ({ ...question, images: undefined })) } : request);

/** Has every image viewer opened from `children` show the first of `requests` under its image. */
export function SessionQuestion({ view, requests, children }: Pick<SessionQuestionCardProps, "view" | "requests"> & { children: ReactNode }) {
	const card = requests.length === 0 ? null : <SessionQuestionCard view={view} requests={requests.map(withoutPictures)} shortcuts />;
	return <ViewerQuestion.Provider value={card}>{children}</ViewerQuestion.Provider>;
}
