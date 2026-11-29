import type { ExtensionContribution } from "../../../../src/shared/extensions";
import { contributionKey } from "./shared";

export function Contributions({ items, onOpen }: { items: ExtensionContribution[]; onOpen: (item: ExtensionContribution) => void }) {
	return (
		<div className="space-y-5">
			{[...Map.groupBy(items, (item) => item.kind)].map(([kind, group]) => (
				<section key={kind} className="space-y-1">
					<h3 className="text-xs font-medium text-muted-foreground">
						{kind} · {group.length}
					</h3>
					<ul>
						{group.map((item) => (
							<li key={contributionKey(item)}>
								<button
									type="button"
									onClick={() => onOpen(item)}
									className="flex w-full flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md px-2 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
								>
									<span className="min-w-0 flex-1 break-words text-sm">{item.name}</span>
									<span className="text-xs text-muted-foreground">{item.state}</span>
									<span className="w-full break-all font-mono text-xs text-muted-foreground">{item.path}</span>
									{item.invocation && <span className="font-mono text-xs">{item.invocation}</span>}
								</button>
							</li>
						))}
					</ul>
				</section>
			))}
		</div>
	);
}
