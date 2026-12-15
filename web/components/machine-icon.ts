/** A machine's system as the page draws and names it: its icon in the sidebar, the session header, the machine picker, and Settings › Machines. */
import { IconApple, IconImac, IconLinux, IconWindows } from "central-icons";
import type { IconComponent } from "@/lib/icon-context";
import type { MachineOs } from "../../src/shared/machines";

const OS_ICONS: Record<MachineOs, IconComponent> = { mac: IconApple, windows: IconWindows, linux: IconLinux };

/** The icon of a machine on system `os`: a plain computer before it said, and for this computer. */
export const machineIcon = (os: MachineOs | null): IconComponent => (os === null ? IconImac : OS_ICONS[os]);

/** Each system's name, as Settings › Machines writes it. */
export const OS_LABELS: Record<MachineOs, string> = { mac: "macOS", windows: "Windows", linux: "Linux" };
