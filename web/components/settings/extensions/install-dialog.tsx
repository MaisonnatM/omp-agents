import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ExtensionCatalogEntry, ExtensionKind, ExtensionsAnswer, ExtensionScope } from "../../../../src/shared/extensions";
import { FormDialog, FormDialogHeader, isSubmitChord } from "../../form-dialog";
import { Field, FIELD } from "../../form-field";
import { Choice } from "./choice";
import { type Confirmation, KIND } from "./shared";

export function InstallDialog({
	cwd,
	snapshot,
	entry,
	busy,
	onClose,
	onConfirm,
}: {
	cwd: string | null;
	snapshot: ExtensionsAnswer;
	entry: ExtensionCatalogEntry | null;
	busy: boolean;
	onClose: () => void;
	onConfirm: (value: Confirmation) => void;
}) {
	const id = useId();
	const [kind, setKind] = useState<ExtensionKind>(entry?.kind ?? "plugin");
	const [spec, setSpec] = useState(entry?.id ?? "");
	const [source, setSource] = useState(entry?.kind === "marketplace" ? entry.source : (snapshot.sources[0]?.name ?? ""));
	const [linked, setLinked] = useState(false);
	const [scope, setScope] = useState<ExtensionScope>(cwd ? "project" : "user");
	const targetScope = kind === "plugin" ? "user" : scope;
	const target =
		targetScope === "user"
			? snapshot.userTargets[kind === "registry-skill" ? "skills" : "plugins"]
			: snapshot.projectTarget
				? `${snapshot.projectTarget}${kind === "marketplace" ? "/plugins" : ""}`
				: null;
	return (
		<FormDialog busy={busy} onClose={onClose} className="top-[12vh] w-[min(36rem,calc(100vw-2rem))]">
			<FormDialogHeader title="Install extension" busy={busy} />
			<form
				className="space-y-5 p-4"
				onSubmit={(event) => {
					event.preventDefault();
					if (busy) return;
					if (!spec.trim()) return;
					onConfirm({
						title: linked && kind === "plugin" ? "Link extension" : "Install extension",
						detail: `${spec} ${entry?.version ? `· Catalog version ${entry.version}` : "· Version resolved by omp"}.\nTarget: ${target ?? "omp's selected workspace configuration"} (${targetScope}).${kind === "registry-skill" ? `\nRegistry: ${snapshot.registry.url}` : ""}\nPlugins can execute code with your account's permissions. This does not grant project trust or reload running sessions.`,
						change:
							kind === "plugin"
								? { kind: "install", packageKind: kind, spec, source: linked ? "link" : source, scope: "user" }
								: { kind: "install", packageKind: kind, spec, source, scope: targetScope },
					});
				}}
				onKeyDown={(event) => {
					if (isSubmitChord(event)) {
						event.preventDefault();
						if (!busy) event.currentTarget.requestSubmit();
					}
				}}
			>
				<Choice
					id={`${id}-kind`}
					label="Package kind"
					value={kind}
					options={Object.entries(KIND).map(([value, label]) => ({ value, label }))}
					onChange={(value) => setKind(value as ExtensionKind)}
				/>
				{kind === "plugin" && (
					<Choice
						id={`${id}-method`}
						label="Install method"
						value={linked ? "link" : "package"}
						options={[
							{ value: "package", label: "npm or git package" },
							{ value: "link", label: "Link local directory" },
						]}
						onChange={(value) => setLinked(value === "link")}
					/>
				)}
				<Field
					label={kind === "registry-skill" ? "Skill package" : kind === "marketplace" ? "Plugin name" : linked ? "Local directory" : "npm or git package"}
					htmlFor={`${id}-spec`}
					hint={
						kind === "registry-skill"
							? "Use @scope/name with an optional @version or @range."
							: kind === "plugin"
								? "Use a package spec or local directory accepted by omp."
								: "Use the plugin's name in this marketplace."
					}
				>
					<input
						id={`${id}-spec`}
						required
						autoFocus
						className={`${FIELD} w-full`}
						value={spec}
						onChange={(event) => setSpec(event.target.value)}
						placeholder={kind === "registry-skill" ? "@scope/name@^1" : linked ? "/path/to/plugin" : kind === "plugin" ? "@scope/plugin@1.0.0" : "plugin-name"}
					/>
				</Field>
				{kind === "marketplace" && (
					<Choice
						id={`${id}-source`}
						label="Marketplace"
						value={source}
						options={snapshot.sources.map((source) => ({ value: source.name, label: source.name }))}
						onChange={setSource}
					/>
				)}
				{kind !== "plugin" && cwd !== null && (
					<Choice
						id={`${id}-scope`}
						label="Install for"
						value={scope}
						options={[
							{ value: "project", label: "This workspace" },
							{ value: "user", label: "All workspaces" },
						]}
						onChange={(value) => setScope(value as ExtensionScope)}
					/>
				)}
				<p className="break-all font-mono text-xs text-muted-foreground">{target ?? "Pick a workspace with an omp project directory."}</p>
				<div className="flex justify-end gap-2">
					<Button type="button" variant="outline" size="compact" onClick={onClose}>
						Cancel
					</Button>
					<Button type="submit" size="compact" disabled={busy}>
						Review install
					</Button>
				</div>
			</form>
		</FormDialog>
	);
}
