/** The route ship sessions read their PR's status from, so the dashboard reads each PR from GitHub once for all of them. */

import { SHIP_STATUS_PATH } from "../../templates/omp/agent/extensions/ship/status-source";
import { GhBusyError, type ShipStatusRead } from "../ship-status";
import { answer, checked, fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";
import { parsePullRequestQuery } from "./wire";

/** `GET /api/pull-request/ship-status?owner=<o>&repo=<r>&number=<n>[&fresh=1]`: the PR status ship sessions read, through `read`. */
export function shipStatusRoutes({ get }: RouteKit, read: ShipStatusRead): Routes {
	return {
		[SHIP_STATUS_PATH]: {
			GET: get((params) => {
				const pr = checked(parsePullRequestQuery(params), "Expected ?owner=&repo=&number=");
				if (pr instanceof Response) return pr;
				return answer(
					() => read(pr, params.get("fresh") === "1"),
					err => (err instanceof GhBusyError ? fail(503, err.message) : null),
				);
			}),
		},
	};
}
