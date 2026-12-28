/** Python calls that write no file, beside `open`, `write_text`, and `write_bytes`, whose path `pythonWrites` reads, and the keywords a parenthesis may follow. */
const PYTHON_CALLS: Record<string, true> = {
	Path: true, read: true, read_text: true, read_bytes: true, write: true, close: true, replace: true, sub: true, compile: true, escape: true, print: true, len: true, str: true, count: true, index: true,
	strip: true, split: true, splitlines: true, join: true, encode: true, decode: true, startswith: true, endswith: true, exit: true, if: true, elif: true, in: true, and: true, or: true, not: true, assert: true,
};

/** The paths a Python script writes, or `undefined` when one is not a literal or a variable set once to a literal, or when the script holds anything that could write unseen. */
export function pythonWrites(script: string): string[] | undefined {
	const strings: string[] = [];
	let unread = false;
	// Each string becomes its number in double quotes, so no text inside one reads as code.
	const code = script.replace(/#[^\n]*|([A-Za-z]*)("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*')/g, (_whole, prefix: string | undefined, text: string | undefined) => {
		if (text === undefined) return "";
		if (prefix && !/^[rb]+$/i.test(prefix)) unread = true;
		const width = /^(?:"""|''')/.test(text) ? 3 : 1;
		return `"${strings.push(text.slice(width, -width)) - 1}"`;
	});
	if (unread || /['"]/.test(code.replace(/"\d+"/g, "")) || /\\|[)\]"]\s*\(|"\s*"|\b(?:def|lambda|class)\b/.test(code)) return undefined;
	// `Path.replace`, which moves a file, takes one argument, where a text's takes two.
	if ([...code.matchAll(/\.\s*replace\s*\(/g)].some(({ index, 0: call }) => !/^\s*(?:"\d+"|\w+)\s*,/.test(code.slice(index + call.length)))) return undefined;
	const literal = (text: string | undefined) => {
		const path = text === undefined ? undefined : strings[Number(text)];
		return path?.includes("\\") ? undefined : path;
	};
	const variable = (name: string) => {
		const sets = code.match(new RegExp(`\\b${name}\\b\\s*[-+*/%&|^@:<>]*=(?!=)`, "g")) ?? [];
		if (sets.length !== 1 || new RegExp(`\\bas\\s+${name}\\b|\\b${name}\\s*,[\\w\\s,]*=(?!=)`).test(code)) return undefined;
		return literal(code.match(new RegExp(`(?:^|[;\\n])[ \\t]*${name}[ \\t]*=[ \\t]*(?:"(\\d+)"|(?:pathlib\\.)?Path\\("(\\d+)"\\))[ \\t]*(?=[;\\n]|$)`))?.slice(1).find(Boolean));
	};
	const written: string[] = [];
	for (const { index, 1: name = "", 0: call } of code.matchAll(/(\w+)\s*\(/g)) {
		if (PYTHON_CALLS[name] === true) continue;
		let path: string | undefined;
		if (name === "open") {
			const args = code.slice(index + call.length).match(/^\s*(?:"(\d+)"|(\w+))\s*(?:,\s*"(\d+)"\s*)?(?:,\s*(?:encoding|newline|errors)\s*=\s*"\d+"\s*)*\)/);
			if (!args || /\.\s*$/.test(code.slice(0, index))) return undefined;
			if (/^(?:r[bt]?)?$/.test(args[3] === undefined ? "" : strings[Number(args[3])]!)) continue;
			path = args[2] === undefined ? literal(args[1]) : variable(args[2]);
		} else if (name === "write_text" || name === "write_bytes") {
			const on = code.slice(0, index).match(/(?:\bPath\(\s*"(\d+)"\s*\)|(?<![.\w])([A-Za-z_]\w*))\.$/);
			path = on?.[2] === undefined ? literal(on?.[1]) : variable(on[2]);
		}
		if (path === undefined) return undefined;
		written.push(path);
	}
	return written;
}
