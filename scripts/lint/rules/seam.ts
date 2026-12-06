/** The import check `shared-seam` and `desktop-seam` share: which imports of a file land under a banned folder, relative specifiers resolved from the file. */
import { posix } from "node:path";
import { type Finding, lineAt } from "../rule";

const SPECIFIER = /\b(?:from|import)\s+(["'])([^"']+)\1|\bimport\s*\(\s*(["'`])([^"'`]+)\3|\brequire\s*\(\s*(["'`])([^"'`]+)\5/g;

/**
 * Every import in `source` whose specifier, resolved from `path` when relative, lands under one of `banned`, repository-relative prefixes such as `src/server/`,
 * unless it is one of `allowed`: a folder prefix ending in `/`, or a module path with or without its extension.
 */
export function importsUnder(source: string, path: string, banned: string[], allowed: string[] = []): Finding[] {
	const found: Finding[] = [];
	for (const match of source.matchAll(SPECIFIER)) {
		const specifier = match[2] ?? match[4] ?? match[6] ?? "";
		const resolved = specifier.startsWith(".") ? posix.normalize(posix.join(posix.dirname(path), specifier)) : specifier;
		const hit = banned.find(prefix => `${resolved}/`.startsWith(prefix));
		const exempt = allowed.some(entry => (entry.endsWith("/") ? `${resolved}/`.startsWith(entry) : resolved.replace(/\.tsx?$/, "") === entry));
		if (hit && !exempt) found.push({ line: lineAt(source, match.index), message: `${match[0]} reaches into ${hit}` });
	}
	return found;
}
