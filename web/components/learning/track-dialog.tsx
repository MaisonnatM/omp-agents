/** The Learning page's dialogs: a track's title, start, and target, and its goal; both read as French. */
import { type KeyboardEvent, type ReactNode, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { errorText } from "../../../src/json";
import { EMPTY_GOAL, type LearningChange, type LearningGoal, newTrack, type Track } from "../../../src/shared/learning";
import { ERROR_TEXT, FormDialog, FormDialogHeader, isSubmitChord } from "../form-dialog";
import { FIELD, TEXT_AREA } from "../form-field";

type OnChange = (changes: LearningChange[]) => Promise<void>;

/** A dialog with a French close button and Annuler and Enregistrer; `save` gives the changes to send, or why it cannot, and `onSaved` runs once they are saved. `remove`, when given, adds a delete button that asks once more before it sends those changes and closes. */
function LearningDialog({ title, disabled, onClose, onChange, save, remove, onSaved = onClose, children }: { title: string; disabled: boolean; onClose: () => void; onChange: OnChange; save: () => LearningChange[] | string; remove?: { label: string; confirm: string; changes: LearningChange[] }; onSaved?: () => void; children: ReactNode }) {
	const [saving, setSaving] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const send = (changes: LearningChange[], done: () => void) => {
		setSaving(true);
		onChange(changes).then(done, (err: unknown) => {
			setSaving(false);
			setError(errorText(err));
		});
	};
	const submit = () => {
		const changes = save();
		if (typeof changes === "string") setError(changes);
		else send(changes, onSaved);
	};
	const onKeyDown = (event: KeyboardEvent) => {
		if (!isSubmitChord(event) || disabled || saving) return;
		event.preventDefault();
		submit();
	};
	return (
		<FormDialog busy={saving} onClose={onClose} className="top-[10%] w-[min(34rem,calc(100vw-2rem))]" onKeyDown={onKeyDown}>
			{/* The dialog renders in a portal, outside the page's `lang`. */}
			<div lang="fr" className="flex flex-1 flex-col">
				<FormDialogHeader title={title} busy={saving} closeLabel="Fermer" />
				<div className="flex flex-col gap-4 px-5 pt-1 pb-4">
					{children}
					{error !== null && (
						<p role="alert" className={ERROR_TEXT}>
							{error}
						</p>
					)}
				</div>
				<div className="flex items-center justify-end gap-3 border-t border-border px-4 py-3">
					{remove && (
						<Button className="mr-auto" variant="destructive-outline" size="compact" disabled={disabled || saving} onClick={() => (confirming ? send(remove.changes, onClose) : setConfirming(true))}>
							{confirming ? remove.confirm : remove.label}
						</Button>
					)}
					<Button variant="tertiary" size="compact" disabled={saving} onClick={onClose}>
						Annuler
					</Button>
					<Button size="compact" loading={saving} disabled={disabled || saving} onClick={submit}>
						Enregistrer
					</Button>
				</div>
			</div>
		</FormDialog>
	);
}

/** A labeled one-line field. */
function Line({ label, value, onChange, placeholder, autoFocus = false }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; autoFocus?: boolean }) {
	return (
		<label className="flex flex-col gap-1.5 text-sm font-medium">
			{label}
			<input className={cn(FIELD, "font-normal")} autoFocus={autoFocus} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
		</label>
	);
}

/** A labeled text area. */
function Area({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string }) {
	const id = useId();
	return (
		<div className="flex flex-col gap-1.5">
			<label htmlFor={id} className="text-sm font-medium">
				{label}
			</label>
			<textarea id={id} className={cn(TEXT_AREA, "min-h-16")} value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
		</div>
	);
}

/** The goal's four questions: the real situation, the time and tools at hand, and what success looks like. */
function GoalFields({ goal, onChange }: { goal: LearningGoal; onChange: (goal: LearningGoal) => void }) {
	const set = (key: keyof LearningGoal) => (value: string) => onChange({ ...goal, [key]: value });
	return (
		<>
			<Area label="Situation réelle" value={goal.situation} onChange={set("situation")} placeholder="Où et quand cette compétence va servir, concrètement" />
			<div className="grid grid-cols-2 gap-3">
				<Line label="Temps disponible" value={goal.time} onChange={set("time")} placeholder="30 min par jour, 5 jours sur 7" />
				<Line label="Outils" value={goal.tools} onChange={set("tools")} placeholder="Ce que j'ai sous la main" />
			</div>
			<Area label="Réussite" value={goal.success} onChange={set("success")} placeholder="Ce que je saurai faire, et comment le vérifier" />
		</>
	);
}

/** `goal` with each answer trimmed. */
const trimmedGoal = (goal: LearningGoal): LearningGoal => ({ situation: goal.situation.trim(), time: goal.time.trim(), tools: goal.tools.trim(), success: goal.success.trim() });

/** Makes a new track with its goal, or edits `track`'s title, start, target, and whether it is archived, or deletes it; `onCreated` gets a new track's id. */
export function TrackDialog({ track, disabled, onChange, onClose, onCreated }: { track: Track | null; disabled: boolean; onChange: OnChange; onClose: () => void; onCreated: (id: string) => void }) {
	const [title, setTitle] = useState(track?.title ?? "");
	const [start, setStart] = useState(track?.start ?? "");
	const [target, setTarget] = useState(track?.target ?? "");
	const [archived, setArchived] = useState(track?.archived ?? false);
	const [goal, setGoal] = useState<LearningGoal>(EMPTY_GOAL);
	const created = useRef<string | null>(null);
	const save = (): LearningChange[] | string => {
		if (title.trim() === "") return "Donne un titre au parcours.";
		const fields = { title: title.trim(), start: start.trim(), target: target.trim() };
		if (track) return [{ op: "edit-track", trackId: track.id, ...fields, archived }];
		const id = crypto.randomUUID();
		created.current = id;
		const answered = trimmedGoal(goal);
		const add: LearningChange = { op: "add-track", track: newTrack(id, fields.title, fields.start, fields.target, new Date().toISOString()) };
		return Object.values(answered).some(text => text !== "") ? [add, { op: "set-goal", trackId: id, goal: answered }] : [add];
	};
	return (
		<LearningDialog title={track ? "Modifier le parcours" : "Nouveau parcours"} disabled={disabled} onClose={onClose} onChange={onChange} save={save} remove={track ? { label: "Supprimer", confirm: "Supprimer définitivement ?", changes: [{ op: "remove-track", trackId: track.id }] } : undefined} onSaved={() => {
				if (created.current !== null) onCreated(created.current);
				onClose();
			}}>
			<Line label="Titre" value={title} onChange={setTitle} placeholder="Surf : passer du niveau 2 au niveau 4" autoFocus />
			<div className="grid grid-cols-2 gap-3">
				<Line label="Départ" value={start} onChange={setStart} placeholder="niveau 2" />
				<Line label="Cible" value={target} onChange={setTarget} placeholder="niveau 4" />
			</div>
			{track ? (
				<label className="flex items-center gap-2 text-sm">
					<input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} />
					Archivé
				</label>
			) : (
				<fieldset className="flex flex-col gap-4 border-t border-border pt-4">
					<legend className="float-left mb-1 text-xs text-muted-foreground">L'objectif réel, si tu le sais déjà. Sinon, la première séance le pose avec toi.</legend>
					<GoalFields goal={goal} onChange={setGoal} />
				</fieldset>
			)}
		</LearningDialog>
	);
}

/** Edits `track`'s goal: the real situation, the time and tools at hand, and what success looks like. */
export function GoalDialog({ track, disabled, onChange, onClose }: { track: Track; disabled: boolean; onChange: OnChange; onClose: () => void }) {
	const [goal, setGoal] = useState<LearningGoal>(track.goal);
	const save = (): LearningChange[] => [{ op: "set-goal", trackId: track.id, goal: trimmedGoal(goal) }];
	return (
		<LearningDialog title="Objectif" disabled={disabled} onClose={onClose} onChange={onChange} save={save}>
			<GoalFields goal={goal} onChange={setGoal} />
		</LearningDialog>
	);
}
