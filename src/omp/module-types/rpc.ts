/** omp's RPC client (pi-coding-agent src/modes/rpc), which drives a dashboard session's omp. */
import type { RpcClient } from "../rpc";
import type { RpcHostTool } from "./rpc-host-tool";

export type { RpcHostTool };

/** omp's `RpcAgentProcess` (src/modes/rpc/rpc-client.ts): the transport `RpcClient` drives, which a session keeper's connection implements. */
export interface RpcProcess {
	readonly pid: number;
	readonly exited: Promise<number>;
	readonly stdin: { write(data: string): unknown; flush?(): unknown };
	readonly stdout: ReadableStream<Uint8Array>;
	peekStderr(): string;
	kill(reason?: unknown, graceMs?: number): void;
}
export interface RpcClientModule {
	/** `customTools` are sent with every `start()`, so a new process for the same session gets them again. */
	RpcClient: new (options: { spawn: (agentArgs: string[]) => Promise<RpcProcess>; args: string[]; customTools: RpcHostTool[] }) => RpcClient;
}
export interface RpcFrameModule {
	/** Reassembles protocol v2 chunk frames from parsed JSONL lines. */
	RpcFrameDecoder: new () => { push(value: unknown): object | undefined };
}
export interface UtilsModule {
	readJsonl(stream: ReadableStream<Uint8Array>): AsyncGenerator<unknown>;
	/** Parses a tool call's streamed arguments so far, or `null` when they did not grow enough since `lastParsedLen` to parse again. */
	parseStreamingJsonThrottled(partialJson: string | undefined, lastParsedLen: number): { value: Record<string, unknown>; parsedLen: number } | null;
}

/** A run of inline text in omp's parsed form (src/tools/html-form/parse.ts). */
export interface FormSpan {
	text: string;
}
/** A radio group, a checkbox group (`multi`) or a `<select>`; `other` when the host adds a free-text "Other" answer. */
export interface ChoiceField {
	kind: "choice";
	name: string;
	multi: boolean;
	other: boolean;
	label: FormSpan[];
	options: { value: string; label: FormSpan[]; checked: boolean; disabled: boolean }[];
}
/** A one-line `<input>` or a `<textarea>` (`multiline`), with its prefilled `value`. */
export interface TextField {
	kind: "text";
	name: string;
	type: string;
	multiline: boolean;
	value: string;
}
export type FormField = ChoiceField | TextField;
/** A unit of a form section or card in document order; `src` of an `<img>` is an http(s), `data:`, or `file:` URL, or a local path. */
export type FormBlock =
	| { kind: "image"; src: string; alt: string }
	| { kind: "field"; field: FormField }
	| { kind: "text" | "list" | "pre" | "table" | "svg" | "mermaid" };
/** One yes/no card of a `<booldeck>` deck: answered `true` (`yes`) or `false` (`no`), left out when skipped; unnamed cards submit nothing. */
export interface SwipeCard {
	name: string;
	blocks: FormBlock[];
	yes: string;
	no: string;
}
export interface HtmlForm {
	/** What the form draws outside its cards, fieldset by fieldset. */
	sections: { blocks: FormBlock[] }[];
	fields: FormField[];
	cards: SwipeCard[];
}
/** One control's submitted value: text, a number for numeric inputs, or a group's checked values. */
export type HtmlFormValue = string | number | string[];
export interface HtmlFormModule {
	parseHtmlForm(html: string): HtmlForm;
	spansText(spans: readonly FormSpan[]): string;
}
export interface HtmlFormDataModule {
	/** A choice field's value from its checked option indices and its "Other" text; `undefined` when it gives none. */
	choiceValue(field: ChoiceField, checked: ReadonlySet<number>, other?: string): HtmlFormValue | undefined;
	textValue(field: TextField, text: string): HtmlFormValue;
	/** Why `value` fails the field's `required`, `min`, `pattern` and like rules; `undefined` when it passes. */
	fieldError(field: FormField, value: HtmlFormValue | undefined): string | undefined;
	/** What the form submits untouched: hidden inputs, checked options and prefilled text. */
	defaultFormData(form: HtmlForm): Record<string, HtmlFormValue>;
	/** The question each field answers: its label, else the text right before it, else its section's title. */
	fieldQuestions(form: HtmlForm): Map<FormField, string>;
	/** The form text each named field carries when a host asks one field at a time: the text since the field before, and the trailing text for the last. */
	fieldContexts(form: HtmlForm): Map<FormField, string>;
	/** The form's titles and text blocks as plain text, leaving out text that already is a field's question. */
	formContext(form: HtmlForm): string[];
	/** The question a card asks: its first text block, else its first picture's alt text, else its name. */
	cardQuestion(card: SwipeCard): string;
	/** A card's text besides its question, for hosts that cannot draw it. */
	cardContext(card: SwipeCard): string;
}
