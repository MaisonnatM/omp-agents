import { describe, expect, test } from "bun:test";
import { join } from "node:path";

// The Bun and omp versions this repo is tested with are written in several files.
// `package.json`'s `bun` devDependency is the source of truth for Bun, and `.github/workflows/checks.yml` for omp.
// Every other site must carry the same version.

const root = join(import.meta.dir, "..");
const VERSION = String.raw`\d+\.\d+\.\d+`;
const site = (pattern: string) => new RegExp(pattern.replace("VERSION", `(${VERSION})`), "g");

type Pin = { file: string; pattern: RegExp; count?: number };

const pinsOf = async ({ file, pattern, count = 1 }: Pin): Promise<string[]> => {
	const text = await Bun.file(join(root, file)).text();
	const found = [...text.matchAll(pattern)].map((match) => match[1]!);
	if (found.length !== count) throw new Error(`${file}: expected ${count} match(es) of ${pattern}, found ${found.length}`);
	return found;
};

const bunTruth: Pin = { file: "package.json", pattern: site(String.raw`"bun": "VERSION"`) };
const bunSites: Pin[] = [
	{ file: ".github/workflows/checks.yml", pattern: site("bun-version: VERSION") },
	{ file: ".github/workflows/release.yml", pattern: site("bun-version: VERSION"), count: 3 },
	{ file: "README.md", pattern: site("badge/bun-%E2%89%A5VERSION-") },
	{ file: "README.md", pattern: site(String.raw`\[Bun\]\(https://bun\.sh\) VERSION or later`) },
	{ file: "README.md", pattern: site("Tested with Bun VERSION") },
	{ file: "src/preflight.ts", pattern: site(String.raw`const MIN_BUN = "VERSION"`) },
];

const ompTruth: Pin = { file: ".github/workflows/checks.yml", pattern: site("pi-coding-agent@VERSION") };
const ompSites: Pin[] = [
	{ file: ".github/workflows/release.yml", pattern: site("pi-coding-agent@VERSION") },
	{ file: "README.md", pattern: site("badge/omp-tested%20VERSION-") },
	{ file: "README.md", pattern: site("Tested with omp VERSION") },
	{ file: "templates/omp/README.md", pattern: site("omp VERSION has no per-task") },
];

// The issue template's two version placeholders: Bun's first, omp's second.
const issuePlaceholders: Pin = { file: ".github/ISSUE_TEMPLATE/bug_report.yml", pattern: site(String.raw`placeholder: "VERSION"`), count: 2 };

const expectAgree = async (what: string, truth: Pin, sites: Pin[]) => {
	const [expected] = await pinsOf(truth);
	for (const pin of sites) {
		for (const value of await pinsOf(pin)) {
			expect(value, `${pin.file} pins ${what} ${value}, but ${truth.file} pins ${expected}`).toBe(expected!);
		}
	}
};

describe("tested versions", () => {
	test("every Bun pin equals package.json's bun devDependency", async () => {
		await expectAgree("Bun", bunTruth, bunSites);
		const [expected] = await pinsOf(bunTruth);
		const [bun] = await pinsOf(issuePlaceholders);
		expect(bun, `${issuePlaceholders.file} pins Bun ${bun}, but ${bunTruth.file} pins ${expected}`).toBe(expected!);
	});

	test("every omp pin equals checks.yml's", async () => {
		await expectAgree("omp", ompTruth, ompSites);
		const [expected] = await pinsOf(ompTruth);
		const omp = (await pinsOf(issuePlaceholders))[1];
		expect(omp, `${issuePlaceholders.file} pins omp ${omp}, but ${ompTruth.file} pins ${expected}`).toBe(expected!);
	});
});
