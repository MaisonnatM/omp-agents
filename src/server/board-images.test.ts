import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepBoardImages } from "./board-images";

describe("keepBoardImages", () => {
	test("a screenshot a message shows still shows once its worktree file is gone", async () => {
		const root = mkdtempSync(join(tmpdir(), "omp-board-images-"));
		try {
			const dir = join(root, "board-images");
			const shot = join(root, "worktree", "tmp", "shot one.png");
			const bare = join(root, "worktree", "tmp", "bare.jpg");
			await Bun.write(shot, "png bytes");
			await Bun.write(bare, "jpg bytes");
			const text = `Here:\n![Bare](${bare})\n![Wrapped](<${shot}>)\n![Missing](${root}/gone.png)\n![Web](https://example.com/a.png)`;
			const kept = await keepBoardImages(text, dir);
			rmSync(join(root, "worktree"), { recursive: true });

			const wrapped = /!\[Wrapped\]\(<([^>]+)>\)/.exec(kept)![1]!;
			expect(wrapped.startsWith(`${dir}/`)).toBe(true);
			expect(readFileSync(wrapped, "utf8")).toBe("png bytes");
			const kepBare = /!\[Bare\]\(([^)]+)\)/.exec(kept)![1]!;
			expect(readFileSync(kepBare, "utf8")).toBe("jpg bytes");
			expect(kept).toContain(`![Missing](${root}/gone.png)`);
			expect(kept).toContain("![Web](https://example.com/a.png)");
			expect(await keepBoardImages(kept, dir)).toBe(kept);
			expect(existsSync(kepBare)).toBe(true);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
