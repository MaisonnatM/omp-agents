/**
 * The **Studio**'s middle: `StudioStage`, the item the filmstrip selects at its frame's size, scaled to fit, with the
 * original over the take's left part up to a line you drag while the original shows; and `Filmstrip`, the original,
 * then each take not dropped, then a slot per take still generating.
 */
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { StudioFrame } from "../../src/shared/studio";
import { cn } from "@/lib/utils";
import { activityControl } from "../activity";
import { mediaSrc } from "../api";
import { fitZoom } from "../browser-model";
import { itemName, ORIGINAL, shownTakes } from "../studio-model";
import { studioMediaUrl } from "../use-studio";
import { Age } from "./age";
import { type TakePoint, useTakePoint } from "./studio-point";
import { Skeleton } from "./ui/skeleton";

/** The room the stage leaves around the item, in pixels. */
const STAGE_PADDING = 32;
/** A filmstrip thumbnail's size, in pixels. */
const THUMB = { width: 136, height: 84 };
/** How far an arrow key moves the wipe line, in percent. */
const WIPE_STEP = 5;

const clampPercent = (value: number): number => Math.min(100, Math.max(0, value));

/** A take of `frame` drawn at the frame's size, as the sandboxed page the server serves, from `src` when given. */
function TakeFrame({ sessionId, frame, take, src, title, className, style, thumbnail = false, ref }: {
	sessionId: string;
	frame: StudioFrame;
	take: string;
	src?: string;
	title: string;
	className?: string;
	style?: React.CSSProperties;
	thumbnail?: boolean;
	ref?: React.Ref<HTMLIFrameElement>;
}) {
	return (
		<iframe
			ref={ref}
			src={mediaSrc(src ?? studioMediaUrl(sessionId, frame.id, take))}
			title={title}
			sandbox="allow-scripts allow-forms allow-modals allow-popups"
			loading={thumbnail ? "lazy" : undefined}
			tabIndex={thumbnail ? -1 : undefined}
			aria-hidden={thumbnail || undefined}
			className={cn("absolute top-0 left-0 origin-top-left border-0 bg-background", thumbnail && "pointer-events-none", className)}
			style={{ width: frame.size.width, height: frame.size.height, ...style }}
		/>
	);
}

/** The share of its size `frame` shows at in the box `ref` renders, at most 100%. */
function useFit(frame: StudioFrame): { ref: (box: HTMLDivElement | null) => void; zoom: number } {
	const [box, setBox] = useState<HTMLDivElement | null>(null);
	const [zoom, setZoom] = useState(1);
	useEffect(() => {
		if (!box) return;
		const measure = (): void => {
			const { width, height } = box.getBoundingClientRect();
			setZoom(Math.max(0.05, fitZoom({ width: width - STAGE_PADDING * 2, height: height - STAGE_PADDING * 2 }, frame.size)));
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(box);
		return () => observer.disconnect();
	}, [box, frame.size.width, frame.size.height]);
	return { ref: setBox, zoom };
}

/**
 * Item `item` of `frame`, scaled to fit; with `original`, the capture covers the take up to the wipe line. `src` shows
 * another page in the take's place, such as a nitpick's preview, named by `label`; `point` picks in the take. Labels
 * sit above the item, never over the page's own nav.
 */
export function StudioStage({ sessionId, frame, item, original, src, label, point }: {
	sessionId: string;
	frame: StudioFrame;
	item: string;
	original: boolean;
	src?: string;
	label?: string;
	point: TakePoint;
}) {
	const fit = useFit(frame);
	const [split, setSplit] = useState(50);
	const layer = useRef<HTMLDivElement>(null);
	const wiping = original && item !== ORIGINAL;
	const [take, setTake] = useState<HTMLIFrameElement | null>(null);
	// The wipe covers the take, so a press there moves the line rather than picking.
	useTakePoint(take, { ...point, on: point.on && !wiping });
	const { width, height } = frame.size;
	const capture = mediaSrc(studioMediaUrl(sessionId, frame.id));
	const splitAt = (event: PointerEvent): void => {
		const rect = layer.current?.getBoundingClientRect();
		if (rect) setSplit(clampPercent(((event.clientX - rect.left) / rect.width) * 100));
	};
	return (
		<div ref={fit.ref} className="flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden bg-muted">
			<div className="relative shrink-0" style={{ width: width * fit.zoom, height: height * fit.zoom }}>
				<div className="absolute inset-0 overflow-hidden rounded-md bg-background shadow-sm ring-1 ring-border">
					<div className="absolute top-0 left-0 origin-top-left" style={{ width, height, transform: `scale(${fit.zoom})` }}>
						{item === ORIGINAL ? (
							<img src={capture} alt={`Original: ${frame.title}`} draggable={false} className="block size-full object-cover object-top-left" />
						) : (
							<TakeFrame key={src ?? item} ref={setTake} sessionId={sessionId} frame={frame} take={item} src={src} title={label ?? itemName(frame, item)} />
						)}
					</div>
					{wiping && (
						<div
							ref={layer}
							className="absolute inset-0 cursor-ew-resize touch-none select-none"
							onPointerDown={event => {
								event.currentTarget.setPointerCapture(event.pointerId);
								splitAt(event);
							}}
							onPointerMove={event => event.currentTarget.hasPointerCapture(event.pointerId) && splitAt(event)}
						>
							<img
								src={capture}
								alt=""
								draggable={false}
								className="absolute top-0 left-0 size-full object-cover object-top-left"
								style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
							/>
							<div
								{...activityControl("studio.wipe")}
								role="slider"
								tabIndex={0}
								aria-label="Original and take"
								aria-valuemin={0}
								aria-valuemax={100}
								aria-valuenow={Math.round(split)}
								aria-valuetext={`${Math.round(split)}% original`}
								onKeyDown={event => {
									const next = { ArrowLeft: split - WIPE_STEP, ArrowRight: split + WIPE_STEP, Home: 0, End: 100 }[event.key];
									if (next === undefined) return;
									event.preventDefault();
									event.stopPropagation();
									setSplit(clampPercent(next));
								}}
								className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-background shadow-[0_0_0_1px_var(--color-border)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
								style={{ left: `${split}%` }}
							/>
						</div>
					)}
				</div>
				{(wiping || label) && (
					// In the stage's padding above the item, so they never cover the page's own nav.
					<div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-full mb-1.5 flex justify-between gap-2 text-xs">
						{wiping && <span className="truncate rounded-full bg-foreground/75 px-2 py-0.5 text-background">Original</span>}
						<span className="ml-auto truncate rounded-full bg-foreground/75 px-2 py-0.5 text-background">{label ?? itemName(frame, item)}</span>
					</div>
				)}
			</div>
		</div>
	);
}

/** One filmstrip item: its thumbnail, name, and what it is. */
function FilmstripItem({ selected, onSelect, name, detail, children }: { selected: boolean; onSelect: () => void; name: string; detail: React.ReactNode; children: React.ReactNode }) {
	return (
		<button
			{...activityControl("studio.take")}
			type="button"
			aria-pressed={selected}
			onClick={onSelect}
			className="group flex shrink-0 flex-col gap-1.5 rounded-lg p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
			style={{ width: THUMB.width + 8 }}
		>
			<span
				className={cn(
					"relative block overflow-hidden rounded-md bg-muted ring-1 ring-border transition-shadow group-hover:ring-foreground/30",
					selected && "ring-2 ring-foreground group-hover:ring-foreground",
				)}
				style={THUMB}
			>
				{children}
			</span>
			<span className="min-w-0 px-0.5">
				<span className="block truncate text-xs font-medium">{name}</span>
				<span className="block truncate text-xs text-muted-foreground">{detail}</span>
			</span>
		</button>
	);
}

/** `frame`'s filmstrip: the original, its takes not dropped, then `generating` slots, which show the session at work when pressed. */
export function Filmstrip({ sessionId, frame, selected, generating, onSelect, onShowSession }: {
	sessionId: string;
	frame: StudioFrame;
	selected: string;
	generating: number;
	onSelect: (item: string) => void;
	onShowSession: () => void;
}) {
	const takes = shownTakes(frame);
	const scale = THUMB.width / frame.size.width;
	return (
		<div role="group" aria-label="Takes" className="flex gap-2 overflow-x-auto px-3 pb-3">
			<FilmstripItem selected={selected === ORIGINAL} onSelect={() => onSelect(ORIGINAL)} name="Original" detail={<>Captured <Age at={frame.capturedAt} className="" /></>}>
				<img src={mediaSrc(studioMediaUrl(sessionId, frame.id))} alt="" draggable={false} className="size-full object-cover object-top-left" />
			</FilmstripItem>
			{takes.map(take => (
				<FilmstripItem
					key={take.file}
					selected={selected === take.file}
					onSelect={() => onSelect(take.file)}
					name={take.name}
					detail={frame.state.kept === take.file ? "Kept" : `Take ${take.number}`}
				>
					<TakeFrame sessionId={sessionId} frame={frame} take={take.file} title={take.name} thumbnail style={{ transform: `scale(${scale})` }} />
				</FilmstripItem>
			))}
			{Array.from({ length: generating }, (_, index) => (
				<button
					key={index}
					{...activityControl("studio.session")}
					type="button"
					onClick={onShowSession}
					className="group flex shrink-0 flex-col gap-1.5 rounded-lg p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
					style={{ width: THUMB.width + 8 }}
				>
					<span className="flex items-center justify-center rounded-md bg-background ring-1 ring-border transition-shadow group-hover:ring-foreground/30" style={THUMB}>
						<Skeleton width="60%" />
					</span>
					<span className="min-w-0 px-0.5">
						<span className="block truncate text-xs font-medium text-muted-foreground">Generating…</span>
						<span className="block truncate text-xs text-muted-foreground group-hover:text-foreground">See the session</span>
					</span>
				</button>
			))}
		</div>
	);
}
