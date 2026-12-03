import { IconBrain } from "central-icons";
import type { ModelOption } from "../../src/shared/models";
import { Tooltip } from "@/components/ui/tooltip";
import type { ModelList } from "../reads";
import { Model, MODEL_NAME_TRUNCATE, type ModelMenuOpen, ModelPicker } from "./model-picker";
import type { Subject } from "./subject";

interface ModelSlotProps {
	subject: Subject;
	/** The last model list the server sent for this session; nothing while none has arrived. */
	models: ModelList;
	open: ModelMenuOpen | null;
	onOpenChange: (open: ModelMenuOpen | null) => void;
	/** Switch to `model` and, when `thinking` names one, thinking level. */
	onSetModel: (model: ModelOption, thinking: string | null) => void;
	onSetThinking: (level: string) => void;
	onSetFast: (enabled: boolean) => void;
	onSetAdvisor: (enabled: boolean) => void;
	/** A switch of the model, thinking level, or fast mode is in flight, so the trigger marks it and other changes wait. */
	switching: boolean;
	/** The model and level just picked, which the trigger reads at once while the switch runs; `null` each when none is in flight. */
	picked: { model: string | null; thinking: string | null };
}

/** The composer's model menu for a session this dashboard started; what a terminal session reports, read-only; nothing for a subagent. */
export function ModelSlot({ subject, models, open, onOpenChange, onSetModel, onSetThinking, onSetFast, onSetAdvisor, switching, picked }: ModelSlotProps) {
	if (subject.kind !== "session") return null;
	const { switchable } = subject;
	const model = (switchable && picked.model) || (subject.shown?.model ?? null);
	const thinking = (switchable && picked.thinking) || (subject.shown?.thinkingLevel ?? null);
	if (switchable) {
		return <SwitchableModelSlot model={model} thinking={thinking} models={models} open={open} onOpenChange={onOpenChange} onSetModel={onSetModel} onSetThinking={onSetThinking} onSetFast={onSetFast} onSetAdvisor={onSetAdvisor} switching={switching} switchable={switchable} />;
	}
	if (!model && !thinking) return null;
	return (
		<Tooltip content={`${[model, thinking].filter(Boolean).join(" · ")}. Switch this session's model and thinking level from its omp terminal.`}>
			<span className="flex min-w-0 items-center gap-3 px-2 text-xs text-muted-foreground">
				{model && (
					<span className={MODEL_NAME_TRUNCATE}>
						<Model selector={model} titled={false} />
					</span>
				)}
				{thinking && (
					<span className="flex shrink-0 items-center gap-1">
						<IconBrain aria-hidden="true" className="size-3.5" />
						<span className="sr-only">Thinking level:</span>
						{thinking}
					</span>
				)}
			</span>
		</Tooltip>
	);
}

function SwitchableModelSlot({ model, thinking, models, open, onOpenChange, onSetModel, onSetThinking, onSetFast, onSetAdvisor, switching, switchable }: Omit<ModelSlotProps, "subject" | "picked"> & { model: string | null; thinking: string | null; switchable: NonNullable<Extract<Subject, { kind: "session" }>["switchable"]> }) {
	return (
		<ModelPicker
			current={model}
			list={models}
			open={open}
			onOpenChange={onOpenChange}
			onPick={picked => {
				if (!switching) onSetModel(picked, null);
			}}
			pending={switching}
			control="composer.model"
			effort={{
				current: thinking,
				levels: switchable.thinkingLevels,
				onPick: level => {
					if (level !== null && !switching) onSetThinking(level);
				},
			}}
			fast={{ state: switchable.fast, onChange: onSetFast }}
			advisor={{ state: switchable.advisor, onChange: onSetAdvisor }}
		/>
	);
}
