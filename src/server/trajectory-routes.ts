/** The whole text of a Trajectory step the `turns` stream cut, which the tab reads when a step is expanded. */
import type { View } from "../shared/sessions";
import { fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";
import { parseView } from "./wire";

export interface TrajectoryRoutesEnv {
	/** The whole text under `key` of the trajectory of `view`, while some socket streams it; `null` otherwise. */
	stepText(view: View, key: string): string | null;
}

/** `GET /api/trajectory-step?view=<view as JSON>&key=<Clipped.key>` answers `{ text }`, or 404 once the view's Trajectory no longer streams. */
export function trajectoryRoutes(kit: RouteKit, env: TrajectoryRoutesEnv): Routes {
	return {
		"/api/trajectory-step": {
			GET: kit.get(params => {
				let raw: unknown = null;
				try {
					raw = JSON.parse(params.get("view") ?? "");
				} catch {}
				const view = parseView(raw);
				const key = params.get("key");
				if (!view || !key) return fail(400, "Expected ?view=<view as JSON>&key=");
				const text = env.stepText(view.ok, key);
				return text === null ? fail(404, "Step text not found; open the Trajectory again") : Response.json({ text });
			}),
		},
	};
}
