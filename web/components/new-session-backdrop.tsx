import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStoredState } from "../stored-state";
import { Section } from "./settings/editor";
import { Aurora } from "@/components/dithercn/aurora";
import { BlackHole } from "@/components/dithercn/black-hole";
import { DitherGlobe } from "@/components/dithercn/dither-globe";
import { Eclipse } from "@/components/dithercn/eclipse";
import { Fire } from "@/components/dithercn/fire";
import { Galaxy } from "@/components/dithercn/galaxy";
import { Horizon } from "@/components/dithercn/horizon";
import { RetroGrid } from "@/components/dithercn/retro-grid";

const BACKDROPS = {
	"retro-grid": { label: "Retro grid", draw: (className: string) => <RetroGrid aria-hidden horizon={0.62} sun={0.42} className={className} /> },
	aurora: { label: "Aurora", draw: (className: string) => <Aurora className={className} /> },
	fire: { label: "Fire", draw: (className: string) => <Fire className={className} /> },
	eclipse: { label: "Eclipse", draw: (className: string) => <Eclipse className={className} /> },
	"black-hole": { label: "Black hole", draw: (className: string) => <BlackHole className={className} />, centred: true },
	horizon: { label: "Horizon", draw: (className: string) => <Horizon className={className} /> },
	galaxy: { label: "Galaxy", draw: (className: string) => <Galaxy className={className} /> },
	globe: { label: "Globe", draw: (className: string) => <DitherGlobe className={className} />, centred: true },
} as const;

type BackdropName = keyof typeof BACKDROPS;

const STORAGE_KEY = "omp-agents.new-session-backdrop";

const isBackdrop = (value: string | null): value is BackdropName => value !== null && Object.hasOwn(BACKDROPS, value);

const decodeBackdrop = (stored: string | null): BackdropName => (isBackdrop(stored) ? stored : "retro-grid");

const BACKDROP_ITEMS = Object.entries(BACKDROPS).map(([value, { label }]) => ({ value: value as BackdropName, label }));

// A scene fills the page's lower part and fades out under the title.
const STRIP_BOX = "pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[40%] opacity-70 [mask-image:linear-gradient(to_bottom,transparent,black_35%)]";
// An object such as the globe sits whole behind the page, faded so the title stays readable.
const CENTRED_BOX = "pointer-events-none absolute inset-0 -z-10 opacity-40";

/** The home's New conversation dither backdrop, which Settings › Preferences picks; the pick persists in this browser. */
export function NewSessionBackdrop() {
	const [name] = useStoredState(STORAGE_KEY, decodeBackdrop);
	return <div aria-hidden>{BACKDROPS[name].draw("centred" in BACKDROPS[name] ? CENTRED_BOX : STRIP_BOX)}</div>;
}

/** Settings › Preferences' Background: which backdrop the home's New conversation draft draws. */
export function BackdropSection() {
	const [name, setName] = useStoredState(STORAGE_KEY, decodeBackdrop);
	return (
		<Section title="Background" meta="The animated scene behind the New conversation draft on the home. Saved in this browser.">
			<Select<BackdropName> items={BACKDROP_ITEMS} value={name} onValueChange={next => next && setName(next)}>
				<SelectTrigger aria-label="Background" className="w-fit">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{BACKDROP_ITEMS.map(({ value, label }) => (
						<SelectItem key={value} value={value}>
							{label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</Section>
	);
}
