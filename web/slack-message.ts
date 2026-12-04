/** One run of a Slack message's line: plain text, a link, bold text, or inline code. */
export type SlackInline = { kind: "text"; text: string } | { kind: "link"; href: string; label: string } | { kind: "bold"; text: string } | { kind: "code"; text: string };

type Line = SlackInline[];

/** A Slack message's block: a paragraph of lines, or a bulleted or numbered list. */
export type SlackBlock = { kind: "paragraph"; lines: Line[] } | { kind: "bullets" | "numbers"; items: Line[] };

const INLINE = /<(https?:\/\/[^|>\s]+)(?:\|([^>]+))?>|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<>]*[^\s<>.,;:!?)'"])|`([^`\n]+)`|\*\*?([^*\n]+?)\*\*?/g;

function inlines(line: string): Line {
	const runs: Line = [];
	let at = 0;
	for (const match of line.matchAll(INLINE)) {
		if (match.index > at) runs.push({ kind: "text", text: line.slice(at, match.index) });
		const [, slackHref, slackLabel, mdLabel, mdHref, bare, code, bold] = match;
		if (slackHref) runs.push({ kind: "link", href: slackHref, label: slackLabel ?? slackHref });
		else if (mdHref) runs.push({ kind: "link", href: mdHref, label: mdLabel as string });
		else if (bare) runs.push({ kind: "link", href: bare, label: bare });
		else if (code) runs.push({ kind: "code", text: code });
		else runs.push({ kind: "bold", text: bold as string });
		at = match.index + match[0].length;
	}
	if (at < line.length) runs.push({ kind: "text", text: line.slice(at) });
	return runs;
}

const BULLET = /^\s*[•\-*]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;

/** A `slack` fence's text as blocks: blank lines split paragraphs, and `•`, `-`, `*`, or `1.` lines make lists. */
export function parseSlackMessage(source: string): SlackBlock[] {
	const blocks: SlackBlock[] = [];
	for (const raw of source.split("\n")) {
		const last = blocks.at(-1);
		if (raw.trim() === "") {
			if (last) blocks.push({ kind: "paragraph", lines: [] });
			continue;
		}
		const kind = BULLET.test(raw) ? "bullets" : NUMBER.test(raw) ? "numbers" : "paragraph";
		if (kind === "paragraph") {
			const line = inlines(raw);
			if (last?.kind === "paragraph") last.lines.push(line);
			else blocks.push({ kind, lines: [line] });
		} else {
			const item = inlines(raw.replace(kind === "bullets" ? BULLET : NUMBER, ""));
			if (last?.kind === kind) last.items.push(item);
			else blocks.push({ kind, items: [item] });
		}
	}
	return blocks.filter(block => block.kind !== "paragraph" || block.lines.length > 0);
}

const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const htmlOf = (line: Line): string =>
	line
		.map(run => {
			switch (run.kind) {
				case "text":
					return escape(run.text);
				case "link":
					return `<a href="${escape(run.href)}">${escape(run.label)}</a>`;
				case "bold":
					return `<b>${escape(run.text)}</b>`;
				case "code":
					return `<code>${escape(run.text)}</code>`;
			}
		})
		.join("");

const textOf = (line: Line): string =>
	line
		.map(run => {
			switch (run.kind) {
				case "text":
					return run.text;
				case "link":
					return run.label === run.href ? run.href : `${run.label} (${run.href})`;
				case "bold":
					return `*${run.text}*`;
				case "code":
					return `\`${run.text}\``;
			}
		})
		.join("");

/** The HTML Slack's composer turns into real bullets, numbers, links, bold, and code when it is pasted. */
export function slackHtml(blocks: SlackBlock[]): string {
	return blocks
		.map(block => {
			if (block.kind === "paragraph") return `<p>${block.lines.map(htmlOf).join("<br>")}</p>`;
			const tag = block.kind === "bullets" ? "ul" : "ol";
			return `<${tag}>${block.items.map(item => `<li>${htmlOf(item)}</li>`).join("")}</${tag}>`;
		})
		.join("");
}

/** The plain-text twin for apps that take no HTML: `•` bullets, numbers, and each link's address. */
export function slackText(blocks: SlackBlock[]): string {
	return blocks
		.map(block => {
			if (block.kind === "paragraph") return block.lines.map(textOf).join("\n");
			return block.items.map((item, index) => `${block.kind === "bullets" ? "•" : `${index + 1}.`} ${textOf(item)}`).join("\n");
		})
		.join("\n\n");
}
