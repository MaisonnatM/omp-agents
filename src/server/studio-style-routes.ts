/** The routes of a **Studio**'s **Style guide**: read it, save the user's edit, and learn a page's sample. */
import { isObject } from "../json";
import { isStyleSample, STYLE_MAX_CHARS, type StudioStyleView } from "../shared/studio-style";
import type { ArtifactRoutesEnv } from "./artifact-routes";
import { answer, fail } from "./http";
import type { RouteKit, Routes } from "./route-kit";
import { studioDirOf } from "./studio-routes";
import { learnStyle, readStyle, saveStyle } from "./studio-style-store";

export function studioStyleRoutes(kit: RouteKit, env: ArtifactRoutesEnv): Routes {
	return {
		"/api/studio/style": {
			GET: kit.get(params => {
				const dir = studioDirOf(env, params);
				return dir instanceof Response ? dir : answer(async (): Promise<StudioStyleView> => ({ markdown: await readStyle(dir) }));
			}),
			PUT: kit.write(
				(body, params) => {
					const dir = studioDirOf(env, params);
					if (dir instanceof Response) return dir;
					if (!isObject(body) || typeof body.markdown !== "string" || body.markdown.length > STYLE_MAX_CHARS) return fail(400, `Expected { markdown } of at most ${STYLE_MAX_CHARS} characters`);
					return { dir, markdown: body.markdown };
				},
				async ({ dir, markdown }): Promise<StudioStyleView> => {
					await saveStyle(dir, markdown);
					return { markdown };
				},
			),
		},
		"/api/studio/style/learn": {
			POST: kit.write(
				(body, params) => {
					const dir = studioDirOf(env, params);
					if (dir instanceof Response) return dir;
					return isStyleSample(body) ? { dir, sample: body } : fail(400, "Expected a style sample: { colors, radii, fonts, sizes, weights, icons }");
				},
				async ({ dir, sample }): Promise<StudioStyleView> => ({ markdown: await learnStyle(dir, sample) }),
			),
		},
	};
}
