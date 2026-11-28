import { useEffect, useReducer, useState } from "react";
import { errorText } from "../../../../src/json";
import type {
	ExtensionCatalog,
	ExtensionCatalogEntry,
	ExtensionChange,
	ExtensionContribution,
	ExtensionOperation,
	ExtensionPackage,
	ExtensionsAnswer,
} from "../../../../src/shared/extensions";
import type { ReadOnlyFile } from "../../../../src/shared/models";
import { getJson, putJson, settingsUrl } from "../../../api";
import { followed, NO_OPERATION, nextReadIn, operationBusy, operationError, type OperationState, operationReducer } from "../../../extension-operation";
import { type Refreshable, useRead } from "../../../reads";
import { type InlineConfirm, useInlineConfirm } from "../../../use-inline-confirm";
import { type Confirmation, packageKey, type View } from "./shared";

type Install = { entry: ExtensionCatalogEntry | null };

export interface Extensions {
	view: View;
	setView: (view: View) => void;
	read: Refreshable<ExtensionsAnswer>;
	snapshot: ExtensionsAnswer | null;
	query: string;
	setQuery: (query: string) => void;
	kind: string;
	setKind: (kind: string) => void;
	scopeFilter: string;
	setScopeFilter: (scope: string) => void;
	sourceFilter: string;
	setSourceFilter: (source: string) => void;
	selected: string | null;
	setSelected: (key: string | null) => void;
	catalogSource: string;
	catalogRequest: { cwd: string | null; url: string; version: number } | null;
	catalog: Refreshable<ExtensionCatalog>;
	catalogSelected: string | null;
	setCatalogSelected: (key: string | null) => void;
	install: Install | null;
	setInstall: (install: Install | null) => void;
	confirmation: Confirmation | null;
	setConfirmation: (confirmation: Confirmation | null) => void;
	operation: OperationState;
	job: { cwd: string | null; value: ExtensionOperation } | null;
	sending: boolean;
	error: string | null;
	busy: boolean;
	preview: ExtensionContribution | null;
	setPreview: (preview: ExtensionContribution | null) => void;
	previewRead: Refreshable<ReadOnlyFile>;
	source: string;
	setSource: (source: string) => void;
	registryUrl: string | null;
	setRegistryUrl: (url: string | null) => void;
	armed: InlineConfirm;
	send: (change: ExtensionChange) => Promise<void>;
	approve: (approved: boolean) => Promise<void>;
	retry: () => void;
	refresh: () => void;
	clearFilters: () => void;
	pickCatalog: (source: string) => void;
	packages: ExtensionPackage[];
	filtered: boolean;
	open: ExtensionPackage | null;
	index: number;
	catalogOpen: ExtensionCatalogEntry | null;
	catalogIndex: number;
	discoveredItems: ExtensionContribution[];
	refreshCatalog: (page?: number) => void;
}

export function useExtensions(cwd: string | null, active: boolean, onSaved: () => void): Extensions {
	const [view, setView] = useState<View>("installed");
	const [version, setVersion] = useState(0);
	const read = useRead<ExtensionsAnswer>(active ? settingsUrl("/extensions", cwd) : null, version);
	const snapshot = read.data;
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState("all");
	const [scopeFilter, setScopeFilter] = useState("all");
	const [sourceFilter, setSourceFilter] = useState("all");
	const [selected, setSelected] = useState<string | null>(null);
	const [catalogSource, setCatalogSource] = useState("marketplaces");
	const [catalogRequest, setCatalogRequest] = useState<{ cwd: string | null; url: string; version: number } | null>(null);
	const catalog = useRead<ExtensionCatalog>(catalogRequest?.cwd === cwd ? catalogRequest.url : null, catalogRequest?.version);
	const [catalogSelected, setCatalogSelected] = useState<string | null>(null);
	const [install, setInstall] = useState<{ entry: ExtensionCatalogEntry | null } | null>(null);
	const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
	const [operation, dispatch] = useReducer(operationReducer, NO_OPERATION);
	const job = followed(operation);
	/** A change or an approval answer of yours is on its way. */
	const sending = operation.kind === "sending" || operation.kind === "approving";
	const error = operationError(operation);
	const [preview, setPreview] = useState<ExtensionContribution | null>(null);
	const previewRead = useRead<ReadOnlyFile>(
		preview ? settingsUrl("/extensions/contribution", cwd, { kind: preview.kind, path: preview.path, provider: preview.provider, scope: preview.scope }) : null,
	);
	const [source, setSource] = useState("");
	const [registryUrl, setRegistryUrl] = useState<string | null>(null);
	const armed = useInlineConfirm(cwd ?? "user");
	const busy = operationBusy(operation);
	useEffect(() => {
		setSelected(null);
		setCatalogSelected(null);
		setPreview(null);
		setConfirmation(null);
		setInstall(null);
		setRegistryUrl(null);
		setScopeFilter("all");
		setSourceFilter("all");
	}, [cwd]);
	/** Follows `value`, the server's answer about an operation in scope `scope`, and reads the extensions again once it ends. */
	const land = (scope: string | null, value: ExtensionOperation): void => {
		dispatch({ kind: "answer", cwd: scope, op: value });
		if (value.state === "done" || value.state === "failed") {
			setVersion((version) => version + 1);
			setCatalogRequest(null);
			onSaved();
		}
	};
	useEffect(() => {
		const delay = nextReadIn(operation);
		if (delay === null || !("op" in operation)) return;
		const { cwd: scope, op } = operation;
		let stopped = false;
		const timer = setTimeout(async () => {
			try {
				const value = await getJson<ExtensionOperation>(settingsUrl("/extensions/operation", scope, { id: op.id }));
				if (!stopped) land(scope, value);
			} catch (err) {
				if (!stopped) dispatch({ kind: "fail", error: errorText(err) });
			}
		}, delay);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [operation, onSaved]);
	async function send(change: ExtensionChange) {
		if (operationBusy(operation)) return;
		dispatch({ kind: "send" });
		try {
			const value = await putJson<ExtensionOperation>(settingsUrl("/extensions", cwd), change);
			land(cwd, value);
			setConfirmation(null);
			setInstall(null);
		} catch (err) {
			dispatch({ kind: "refuse", error: errorText(err) });
		}
	}
	async function approve(approved: boolean) {
		if (operation.kind !== "running" && operation.kind !== "stalled") return;
		const { cwd: scope, op } = operation;
		if (op.state !== "needs-approval") return;
		dispatch({ kind: "approve" });
		try {
			land(scope, await putJson<ExtensionOperation>(settingsUrl("/extensions/approval", scope), { id: op.id, token: op.approval.token, approved }));
		} catch (err) {
			dispatch({ kind: "fail", error: errorText(err) });
		}
	}
	const retry = () => dispatch({ kind: "retry" });
	const refresh = () => {
		setVersion((value) => value + 1);
		setCatalogRequest(null);
	};
	const clearFilters = () => {
		setQuery("");
		setKind("all");
		setScopeFilter("all");
		setSourceFilter("all");
	};
	const pickCatalog = (value: string) => {
		setCatalogSource(value);
		setCatalogRequest(null);
		setCatalogSelected(null);
	};
	const packages = (snapshot?.packages ?? []).filter(
		(pkg) =>
			(kind === "all" || pkg.target.kind === kind) &&
			(scopeFilter === "all" || pkg.target.scope === scopeFilter) &&
			(sourceFilter === "all" || pkg.source === sourceFilter) &&
			`${pkg.name} ${pkg.source ?? ""} ${pkg.description} ${pkg.target.scope}`.toLowerCase().includes(query.toLowerCase()),
	);
	const filtered = query !== "" || kind !== "all" || scopeFilter !== "all" || sourceFilter !== "all";
	const open = packages.find((pkg) => packageKey(pkg) === selected) ?? null;
	const index = open ? packages.indexOf(open) : -1;
	const catalogOpen = catalog.data?.entries.find((entry) => entry.key === catalogSelected) ?? null;
	const catalogIndex = catalog.data?.entries.findIndex((entry) => entry.key === catalogSelected) ?? -1;
	const discoveredItems = (snapshot?.items ?? []).filter((item) =>
		`${item.name} ${item.path} ${item.kind} ${item.provider} ${item.state}`.toLowerCase().includes(query.toLowerCase()),
	);
	const refreshCatalog = (page = 1) =>
		setCatalogRequest({
			cwd,
			url: settingsUrl("/extensions/catalog", cwd, { source: catalogSource === "marketplaces" ? "" : "registry", q: query, page: String(page) }),
			version: (catalogRequest?.version ?? 0) + 1,
		});
	return {
		view,
		setView,
		read,
		snapshot,
		query,
		setQuery,
		kind,
		setKind,
		scopeFilter,
		setScopeFilter,
		sourceFilter,
		setSourceFilter,
		selected,
		setSelected,
		catalogSource,
		catalogRequest,
		catalog,
		catalogSelected,
		setCatalogSelected,
		install,
		setInstall,
		confirmation,
		setConfirmation,
		operation,
		job,
		sending,
		error,
		busy,
		preview,
		setPreview,
		previewRead,
		source,
		setSource,
		registryUrl,
		setRegistryUrl,
		armed,
		send,
		approve,
		retry,
		refresh,
		clearFilters,
		pickCatalog,
		packages,
		filtered,
		open,
		index,
		catalogOpen,
		catalogIndex,
		discoveredItems,
		refreshCatalog,
	};
}
