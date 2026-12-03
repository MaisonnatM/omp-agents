/**
 * `CanvasInspector`: the Canvas's right column, laid out as Figma's Design panel. Above, the element selected in a
 * frame, each style and its text to edit; below, the changes made so far, and **Apply**, which sends them to the session.
 */
import { IconAlignmentCenter, IconAlignmentJustify, IconAlignmentLeft, IconAlignmentRight, IconCornerRadius, IconCrossSmall, IconLineHeight, IconTextSize } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import { Fragment, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useState } from "react";
import { CANVAS_GROUPS, CANVAS_PROPERTIES, CANVAS_PROPERTY_NAMES, type CanvasControl, type CanvasProperty, propertyName } from "../../src/shared/canvas";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { SCREEN_LABELS } from "../browser-model";
import { appliesTo, byElement, type CanvasEdit, editCount, hexOf, sameValue, shownValue, targetName } from "../canvas-model";
import type { Canvas, CanvasSelection, FieldValue } from "../use-canvas";

/** Where a style's control sits in its section: a menu row first, then a color row, then lengths. */
const ORDER: Record<CanvasControl["kind"], number> = { choice: 0, color: 1, length: 2 };

/** Figma's order of a box's sides, top and bottom, then left and right, so Left sits in the left column. */
const SIDES: Record<string, number> = { top: 0, bottom: 1, left: 2, right: 3 };

/** Where `property` stands among its kind: a side of padding or margin in {@link SIDES}' order from its box's top, else in {@link CANVAS_PROPERTIES}' order. */
function rank(property: CanvasProperty): number {
	const [box, side = ""] = property.split("-");
	const top = CANVAS_PROPERTY_NAMES.indexOf(`${box}-top` as CanvasProperty);
	return side in SIDES && top >= 0 ? top + (SIDES[side] ?? 0) : CANVAS_PROPERTY_NAMES.indexOf(property);
}

/** Each inspector section and its properties, by kind of control, then by {@link rank}. */
const SECTIONS = CANVAS_GROUPS.map(group => ({
	group,
	properties: CANVAS_PROPERTY_NAMES.filter(property => CANVAS_PROPERTIES[property].group === group).sort(
		(a, b) => ORDER[CANVAS_PROPERTIES[a].control.kind] - ORDER[CANVAS_PROPERTIES[b].control.kind] || rank(a) - rank(b),
	),
}));

/** What a length field shows inside it before its value, as Figma's W and H; a length missing here gets a row with its label, as a menu does. */
const PREFIXES: Partial<Record<CanvasProperty, string | IconComponent>> = {
	"padding-top": "T",
	"padding-right": "R",
	"padding-bottom": "B",
	"padding-left": "L",
	"margin-top": "T",
	"margin-right": "R",
	"margin-bottom": "B",
	"margin-left": "L",
	width: "W",
	height: "H",
	"border-width": "W",
	"border-radius": IconCornerRadius,
	"font-size": IconTextSize,
	"line-height": IconLineHeight,
	"letter-spacing": "|A|",
};

/** The text alignments a row of icon buttons offers, when the value is one of them. */
const TEXT_ALIGNS: Record<string, IconComponent> = { start: IconAlignmentLeft, center: IconAlignmentCenter, end: IconAlignmentRight, justify: IconAlignmentJustify };

/** A field as Figma draws one: filled, borderless until hovered, ringed in the Canvas's accent while focused, 28px tall. */
const FILLED =
	"flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-muted px-2 text-xs ring-inset hover:ring-1 hover:ring-border focus-within:ring-1 focus-within:ring-(--canvas-accent) hover:focus-within:ring-(--canvas-accent)";

// ui-slop-ignore: a checkerboard behind a see-through color, as Figma's swatch draws one, never a color ramp.
const CHECKER = "repeating-conic-gradient(var(--input) 0 25%, var(--background) 0 50%) 0 0 / 8px 8px";

/** The inspector of `canvas`'s selection, then its changes and **Apply**; `host` is the app's, which each page of the changes list follows. */
export function CanvasInspector({ canvas, host }: { canvas: Canvas; host: string }) {
	const { selection } = canvas;
	return (
		<aside aria-label="Inspector" className="flex w-64 shrink-0 flex-col border-l border-border bg-background">
			<header className="flex h-10 shrink-0 items-center border-b border-border px-3">
				<h2 className="text-xs font-medium">Design</h2>
			</header>
			{/* The fade shows there is more below; the padding lets the last section clear it. */}
			<div className="scroll-fade min-h-0 flex-1 overflow-y-auto pb-6">
				{selection ? (
					<ElementInspector key={`${selection.frameId}\u0000${selection.element.target.selector}`} canvas={canvas} selection={selection} />
				) : (
					<p className="flex h-full items-center justify-center p-6 text-center text-xs text-balance text-muted-foreground">Select an element in a frame to edit it</p>
				)}
			</div>
			<Changes canvas={canvas} host={host} />
		</aside>
	);
}

/** The selected element's name and source, whether new edits hold at its frame's size alone, and a row per field. */
function ElementInspector({ canvas, selection }: { canvas: Canvas; selection: CanvasSelection }) {
	const [onlyHere, setOnlyHere] = useState(false);
	const { target, text } = selection.element;
	const textField = canvas.fieldValue("text");
	const { edit: textEdit } = textField;
	// Rows only flex or grid containers use follow the display shown, an edit included, unless they hold an edit of their own.
	const display = canvas.fieldValue("display").value;
	return (
		<div className="flex flex-col">
			<header className="flex flex-col gap-0.5 border-b border-border px-3 py-3">
				<p className="truncate text-xs font-medium">{target.tag}</p>
				{(target.component || target.source) && (
					<p className="flex min-w-0 gap-1.5 text-2xs text-muted-foreground">
						{target.component && <span className="min-w-0 truncate">in {target.component}</span>}
						{target.source && (
							<Tooltip content={target.source.file}>
							<span className="min-w-0 shrink-0 truncate font-mono">
								{target.source.file.split("/").at(-1)}:{target.source.line}
							</span>
							</Tooltip>
						)}
					</p>
				)}
				<label className="mt-2 flex items-center gap-2 text-xs">
					<input {...activityControl("canvas.only-here")} type="checkbox" checked={onlyHere} onChange={event => setOnlyHere(event.target.checked)} className="size-3.5 accent-(--canvas-accent)" />
					Only at {SCREEN_LABELS[selection.size]}
				</label>
			</header>
			{text !== null && (
				<Section title="Content" edited={textEdit !== null} action={textEdit && <ResetButton name="Text" onReset={() => canvas.remove(textEdit.id)} />}>
					<TextRow field={textField} onCommit={to => canvas.setField("text", to, onlyHere)} />
				</Section>
			)}
			{SECTIONS.map(({ group, properties }) => {
				const shown = properties.filter(property => appliesTo(property, display) || canvas.fieldValue(property).edit !== null);
				return (
					<Section key={group} title={group}>
						{shown.map((property, index) => {
							// Spacing reads as Figma's sub-headed sides: **Padding**, then **Margin**, each over its four sides.
							const side = CANVAS_PROPERTIES[property].label.split(" ")[0];
							const sub = group === "Spacing" && (index === 0 || !CANVAS_PROPERTIES[shown[index - 1] ?? property].label.startsWith(`${side} `));
							return (
								<Fragment key={property}>
									{sub && <p className="col-span-2 text-2xs text-muted-foreground">{side}</p>}
									<PropertyRow property={property} field={canvas.fieldValue(property)} onCommit={to => canvas.setField(property, to, onlyHere)} onReset={canvas.remove} />
								</Fragment>
							);
						})}
					</Section>
				);
			})}
		</div>
	);
}

/** An inspector section: its title, with a dot once `edited`, and `action` at its right, then its rows, two columns wide. */
function Section({ title, edited, action, children }: { title: string; edited?: boolean; action?: ReactNode; children: ReactNode }) {
	return (
		<section className="border-b border-border px-3 pt-2.5 pb-3">
			<div className="mb-1.5 flex h-6 items-center gap-1.5">
				{edited && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
				<h3 className="flex-1 text-xs font-medium">{title}</h3>
				{action}
			</div>
			<div className="grid grid-cols-2 gap-x-2 gap-y-1.5">{children}</div>
		</section>
	);
}

/** **Reset** of the field `name`, which drops its edit. */
function ResetButton({ name, onReset, inField }: { name: string; onReset: () => void; inField?: boolean }) {
	return (
		<Tooltip content={`Reset ${name.toLowerCase()}`}>
			<Button {...activityControl("canvas.reset-field")} variant="ghost" size="icon-xs" aria-label={`Reset ${name.toLowerCase()}`} className={inField ? "-mr-1.5 size-5" : undefined} onClick={onReset}>
				<IconCrossSmall />
			</Button>
		</Tooltip>
	);
}

/** One style of the selection: a full-width row with its label and control in the section's two columns, a full-width color, or a half-width length with its prefix. */
function PropertyRow({ property, field, onCommit, onReset }: { property: CanvasProperty; field: FieldValue; onCommit: (to: string) => void; onReset: (id: string) => void }) {
	const { label, control } = CANVAS_PROPERTIES[property];
	const name = propertyName(property);
	const shown = shownValue(property, field.value);
	// A field left as it was, or set to the same value written another way, changes nothing, so an edit already sent is not sent again.
	const commit = (to: string): void => {
		if (!sameValue(property, to, field.value)) onCommit(to);
	};
	const { edit } = field;
	const Prefix = PREFIXES[property];
	if (control.kind === "length" && Prefix) {
		return (
			<div className={FILLED}>
				<Tooltip content={label}>
				<span aria-hidden className={cn("flex min-w-3 shrink-0 justify-center text-muted-foreground [&_svg]:size-3.5", edit && "text-primary")}>
					{typeof Prefix === "string" ? Prefix : <Prefix />}
				</span>
				</Tooltip>
				<TextField label={name} value={shown} onCommit={commit} />
				{edit && <ResetButton name={name} inField onReset={() => onReset(edit.id)} />}
			</div>
		);
	}
	if (control.kind === "color") {
		return (
			<div className={cn(FILLED, "col-span-2")}>
				<ColorField label={name} value={shown} onCommit={commit} />
				{edit && <ResetButton name={name} inField onReset={() => onReset(edit.id)} />}
			</div>
		);
	}
	return (
		<div className="col-span-2 grid grid-cols-subgrid items-center">
			<span className="flex h-7 min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
				{edit && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
				<span className={cn("truncate", edit && "text-foreground")}>{label}</span>
				{edit && (
					<span className="ml-auto">
						<ResetButton name={name} onReset={() => onReset(edit.id)} />
					</span>
				)}
			</span>
			{control.kind === "length" ? (
				<div className={FILLED}>
					<TextField label={name} value={shown} onCommit={commit} />
				</div>
			) : property === "text-align" && field.value in TEXT_ALIGNS ? (
				<AlignField label={name} value={field.value} onCommit={commit} />
			) : (
				<ChoiceField control={control} label={name} value={field.value} onCommit={commit} />
			)}
		</div>
	);
}

/** A style's menu of `control`'s values, the value first when the source renders one the menu does not list. */
function ChoiceField({ control, label, value, onCommit }: { control: Extract<CanvasControl, { kind: "choice" }>; label: string; value: string; onCommit: (to: string) => void }) {
	const values = control.values.includes(value) ? control.values : [value, ...control.values];
	return (
		<Select value={value} onValueChange={next => next !== null && onCommit(next)}>
			<SelectTrigger {...activityControl("canvas.field")} aria-label={label} className="h-7 w-full min-w-0 border-transparent bg-muted font-mono text-xs hover:border-border">
				<SelectValue className="truncate" />
			</SelectTrigger>
			<SelectContent>
				{values.map(each => (
					<SelectItem key={each} value={each} className="font-mono text-xs">
						{each}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

/** Text alignment as Figma's row of icon buttons, the one pressed being `value`. */
function AlignField({ label, value, onCommit }: { label: string; value: string; onCommit: (to: string) => void }) {
	return (
		<div role="group" aria-label={label} className="flex h-7 min-w-0 rounded-md bg-muted p-0.5">
			{Object.entries(TEXT_ALIGNS).map(([each, Icon]) => (
				<Tooltip key={each} content={`${label} ${each}`}>
					<button
						{...activityControl("canvas.field")}
						type="button"
						aria-label={`${label} ${each}`}
						aria-pressed={each === value}
						onClick={() => onCommit(each)}
						className="flex min-w-0 flex-1 items-center justify-center rounded-[5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-(--canvas-accent) aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-border [&_svg]:size-3.5"
					>
						<Icon />
					</button>
				</Tooltip>
			))}
		</div>
	);
}

/** Enter keeps what was typed and Esc puts the value back, each leaving the field, whose blur commits it. */
function commitKeys(value: string, commitsOn: (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => boolean) {
	return (event: ReactKeyboardEvent<HTMLInputElement | HTMLTextAreaElement>): void => {
		if (commitsOn(event)) event.currentTarget.blur();
		else if (event.key === "Escape") {
			// The Canvas would take the Esc to clear its selection.
			event.preventDefault();
			event.currentTarget.value = value;
			event.currentTarget.blur();
		}
	};
}

/** A text field of a style, inside a filled field, committed on Enter or once it loses the focus; a new `value` resets it. */
function TextField({ label, value, onCommit }: { label: string; value: string; onCommit: (to: string) => void }) {
	return (
		<input
			{...activityControl("canvas.field")}
			key={value}
			aria-label={label}
			defaultValue={value}
			spellCheck={false}
			autoComplete="off"
			onBlur={event => onCommit(event.currentTarget.value)}
			onKeyDown={commitKeys(value, event => event.key === "Enter")}
			className="h-full w-full min-w-0 flex-1 bg-transparent font-mono outline-none"
		/>
	);
}

/**
 * A color of a style, as Figma's fill row: a swatch, which picks a color when the value is one a color input takes, and
 * its text. A color something shows through sits on a checkerboard, so `transparent` never reads as white.
 */
function ColorField({ label, value, onCommit }: { label: string; value: string; onCommit: (to: string) => void }) {
	const hex = hexOf(value);
	return (
		<>
			{hex === null ? (
				<span aria-hidden className="relative size-4 shrink-0 overflow-hidden rounded-sm ring-1 ring-border" style={{ background: CHECKER }}>
					<span className="absolute inset-0" style={{ background: value }} />
				</span>
			) : (
				<input
					{...activityControl("canvas.field")}
					key={hex}
					type="color"
					aria-label={`${label} picker`}
					defaultValue={hex}
					// React's `onChange` fires on every move in the picker; the native `change` fires once a color is chosen, one edit.
					ref={input => {
						if (!input) return;
						const chosen = (): void => onCommit(input.value);
						input.addEventListener("change", chosen);
						return () => input.removeEventListener("change", chosen);
					}}
					className="size-4 shrink-0 cursor-pointer rounded-sm border-0 bg-transparent p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:ring-1 [&::-webkit-color-swatch-wrapper]:p-0"
				/>
			)}
			<TextField label={label} value={value} onCommit={onCommit} />
		</>
	);
}

/** The text of an element that holds text alone, committed on ⌘Enter or once it loses the focus. */
function TextRow({ field, onCommit }: { field: FieldValue; onCommit: (to: string) => void }) {
	return (
		<textarea
			{...activityControl("canvas.field")}
			key={field.value}
			aria-label="Text"
			defaultValue={field.value}
			onBlur={event => {
				if (event.currentTarget.value !== field.value) onCommit(event.currentTarget.value);
			}}
			onKeyDown={commitKeys(field.value, event => event.key === "Enter" && (event.metaKey || event.ctrlKey))}
			className="col-span-2 field-sizing-content min-h-14 min-w-0 resize-none rounded-md bg-muted px-2 py-1.5 text-xs outline-none ring-inset hover:ring-1 hover:ring-border focus-visible:ring-1 focus-visible:ring-(--canvas-accent)"
		/>
	);
}

/** The Canvas's changes by element, **Check source** while some await the session, and **Apply**. */
function Changes({ canvas, host }: { canvas: Canvas; host: string }) {
	const { edits } = canvas.doc;
	const unsent = canvas.unsent.length;
	return (
		<section aria-label="Changes" className="flex max-h-[35%] shrink-0 flex-col border-t border-border">
			<header className="flex h-10 shrink-0 items-center gap-2 px-3">
				<h3 className="text-xs font-medium">Changes</h3>
				{edits.some(edit => edit.status === "sent") && (
					<Button {...activityControl("canvas.check")} variant="ghost" size="xs" className="ml-auto" loading={canvas.checking} onClick={canvas.check}>
						Check source
					</Button>
				)}
			</header>
			<div className="min-h-0 flex-1 overflow-y-auto px-3">
				{edits.length === 0 && <p className="pb-2 text-xs text-muted-foreground">No changes yet</p>}
				{byElement(edits).map(group => (
					<div key={group.key} className="pb-2">
						<p className="flex min-w-0 items-baseline gap-1.5 text-xs">
							<span className="shrink-0 font-medium">{targetName(group.target)}</span>
							<Tooltip content={host + group.page}>
							<span className="min-w-0 truncate text-muted-foreground">
								{host + group.page}
							</span>
							</Tooltip>
						</p>
						<ul>
							{group.edits.map(edit => (
								<ChangeRow key={edit.id} edit={edit} onRemove={() => canvas.remove(edit.id)} />
							))}
						</ul>
					</div>
				))}
			</div>
			<footer className="flex shrink-0 flex-col gap-1.5 border-t border-border p-3">
				<Button {...activityControl("canvas.apply")} variant="primary" size="compact" loading={canvas.applying} disabled={unsent === 0} onClick={canvas.apply}>
					{unsent === 0 ? "Apply" : `Apply ${editCount(unsent)}`}
				</Button>
				<p className="text-center text-2xs text-muted-foreground">Sends one message to the session</p>
			</footer>
		</section>
	);
}

/** One edit: its field, from and to, the size it holds at alone, where it stands, and its **Remove**. */
function ChangeRow({ edit, onRemove }: { edit: CanvasEdit; onRemove: () => void }) {
	const { field } = edit;
	const shown = (value: string): string => (field === "text" ? JSON.stringify(value) : shownValue(field, value));
	const name = edit.field === "text" ? "Text" : propertyName(edit.field);
	const values = `${shown(edit.from)} → ${shown(edit.to)}`;
	return (
		<li className="flex min-w-0 items-center gap-1.5 text-xs">
			<Tooltip content={`${name}: ${values}`}>
			<span className="min-w-0 flex-1 truncate">
				{name}: <span className="font-mono">{values}</span>
			</span>
			</Tooltip>
			{edit.only && <span className="shrink-0 rounded-sm bg-muted px-1 text-2xs text-muted-foreground">{SCREEN_LABELS[edit.only]} only</span>}
			{edit.status === "sent" && <span className="shrink-0 text-2xs text-muted-foreground">Sent</span>}
			{edit.status === "missed" && <span className="shrink-0 text-2xs text-destructive">Not in the source</span>}
			<Tooltip content="Remove change">
				<Button {...activityControl("canvas.remove-change")} variant="ghost" size="icon-xs" aria-label="Remove change" onClick={onRemove}>
					<IconCrossSmall />
				</Button>
			</Tooltip>
		</li>
	);
}
