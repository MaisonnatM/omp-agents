import { IconArrowRotateClockwise } from "central-icons";
import { Fragment, type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { type IntegrationsAnswer, MCP_INTEGRATIONS, signedIn } from "../../../src/shared/accounts";
import { readTime } from "../../labels";
import { integrationsStore } from "../../reads";
import { IntegrationList, useHeldConnected } from "../integrations/integration-row";
import { McpIntegrationRow } from "../integrations/mcp-integration";
import { LoadNote } from "../sheet-details";
import { Section } from "./editor";

interface Entry {
	key: string;
	connected: boolean;
	row: ReactNode;
}

/** A titled list of rows, absent while it has none. */
function Group({ title, entries }: { title: string; entries: Entry[] }) {
	if (entries.length === 0) return null;
	return (
		<section className="space-y-2.5">
			<h4 className="flex items-baseline gap-2 px-1 text-sm font-medium">
				{title}
				<span className="text-muted-foreground tabular-nums">{entries.length}</span>
			</h4>
			<IntegrationList label={title}>
				{entries.map(entry => (
					<Fragment key={entry.key}>{entry.row}</Fragment>
				))}
			</IntegrationList>
		</section>
	);
}

/** The integrations a sign-in holds, then the rest, then where their credentials live; a row keeps its group until `epoch` changes. */
function Groups({ answer, epoch }: { answer: IntegrationsAnswer; epoch: number }) {
	const integrations = MCP_INTEGRATIONS.map(id => answer.integrations[id]);
	const connected = useHeldConnected(integrations, integration => integration.id, integration => signedIn(integration.connection), epoch);
	const entries: Entry[] = integrations.map(integration => ({
		key: integration.id,
		connected: connected(integration),
		row: <McpIntegrationRow integration={integration} />,
	}));
	return (
		<div className="space-y-8">
			<Group title="Connected" entries={entries.filter(entry => entry.connected)} />
			<Group title="Available" entries={entries.filter(entry => !entry.connected)} />
			<p className="px-1 text-xs text-pretty text-muted-foreground">
				omp keeps its MCP sign-ins in its own credential store, so every omp session can use them.
			</p>
		</div>
	);
}

/** The services omp connects to through its MCP servers, each checked by listing its tools. */
export function IntegrationsTab({ active }: { active: boolean }) {
	const poll = integrationsStore.usePolling(null, active);
	const { read, error, refreshing } = poll;
	// Refresh regroups the rows; a sign-in alone leaves its row where it is.
	const [epoch, setEpoch] = useState(0);
	const meta = "Services omp and this dashboard connect to";
	return (
		<Section
			meta={read ? `${meta} · updated ${readTime(read.at)}` : meta}
			actions={
				<Button
					variant="ghost"
					size="compact"
					leadingIcon={IconArrowRotateClockwise}
					disabled={refreshing}
					onClick={() => {
						setEpoch(current => current + 1);
						void integrationsStore.refresh(null, { fresh: true });
					}}
				>
					{refreshing ? "Refreshing…" : "Refresh"}
				</Button>
			}
		>
			{read ? (
				<>
					{error && <p role="alert" className="text-xs text-destructive-foreground">Cannot refresh the integrations: {error}</p>}
					<Groups answer={read.data} epoch={epoch} />
				</>
			) : (
				<LoadNote loading="Checking omp's MCP servers…" error={error && `Cannot load the integrations: ${error}`} />
			)}
		</Section>
	);
}
