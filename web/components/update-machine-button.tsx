/** **Update**: runs Update dashboard on a paired machine whose frame protocol differs, from Settings › Machines or its sidebar folder. */
import { IconArrowsRepeat } from "central-icons";
import { shortCommit } from "../../src/shared/dashboard-update";
import { updateMachine } from "../reads";
import { useAction } from "../use-action";
import { Button } from "@/components/ui/button";
import { toasts } from "./toaster";

/** The button, which says what the machine did in a toast and a failure in a toast titled with the machine's name. */
export function UpdateMachineButton({ id, name }: { id: string; name: string }) {
	const update = useAction(async () => {
		const outcome = await updateMachine(id);
		toasts({ title: outcome.kind === "current" ? `${name} has no newer version to load` : `${name} is restarting on ${shortCommit(outcome.to)}` });
	}, `${name} did not update`);
	return (
		<Button variant="secondary" size="compact" leadingIcon={IconArrowsRepeat} loading={update.pending} aria-label={`Update the dashboard on ${name}`} onClick={() => update.run()}>
			Update
		</Button>
	);
}
