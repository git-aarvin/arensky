export const Fragment = Symbol("Arensky.Fragment");
export const When = Symbol("Arensky.When");
export const ForEach = Symbol("Arensky.ForEach");
export const Suspense = Symbol("Arensky.Suspense");

export type ComponentType = string | ((props: Record<string, any>) => unknown) | symbol;

export const VOID_TAGS = new Set([
	"area", "base", "br", "col", "embed", "hr", "img",
	"input", "link", "meta", "param", "source", "track", "wbr",
]);

export class VNode {
	type: ComponentType;
	props: Record<string, any>;
	children: unknown[];

	constructor(type: ComponentType, props: Record<string, any> = {}, children: unknown[] = []) {
		this.type = type;
		this.props = props;
		this.children = children;
	}
}

export function h(
	type: ComponentType,
	props: Record<string, any> | null = null,
	...rest: unknown[]
): VNode {
	const clean = props ? { ...props } : {};
	const children =
		rest.length === 0 && clean.children !== undefined
			? Array.isArray(clean.children) ? clean.children : [clean.children]
			: rest;
	delete clean.children;
	return new VNode(type, clean, children.flat(Infinity));
}

const SLOT_START = "\u0000AR_";
const SLOT_END = "\u0000";

function parseAttrs(raw: string, values: unknown[]): Record<string, any> {
	const props: Record<string, any> = {};
	const re = /([?@]?[A-Za-z_$][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
	let m: RegExpExecArray | null;
	while ((m = re.exec(raw)) !== null) {
		const name = m[1].startsWith("?") ? m[1].slice(1) : m[1];
		const val = m[2] ?? m[3] ?? m[4];
		if (val === undefined) {
			props[name] = true;
			continue;
		}
		const exact = val.match(/^\u0000AR_(\d+)\u0000$/);
		if (exact) props[name] = values[Number(exact[1])];
		else if (val.includes(SLOT_START)) {
			props[name] = val.replace(/\u0000AR_(\d+)\u0000/g, (_, i) => String(values[Number(i)] ?? ""));
		} else props[name] = val;
	}
	return props;
}

function splitSlots(text: string, values: unknown[]): unknown[] {
	const out: unknown[] = [];
	const re = /\u0000AR_(\d+)\u0000/g;
	let last = 0;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text)) !== null) {
		if (m.index > last) out.push(text.slice(last, m.index));
		out.push(values[Number(m[1])]);
		last = m.index + m[0].length;
	}
	if (last < text.length) out.push(text.slice(last));
	return out;
}

/** Tagged template parser for HTML and component trees. */
export function html(strings: TemplateStringsArray, ...values: unknown[]): VNode {
	let src = "";
	for (let i = 0; i < strings.length; i++) {
		src += strings[i];
		if (i < values.length) src += `${SLOT_START}${i}${SLOT_END}`;
	}

	const root = new VNode(Fragment, {}, []);
	const stack = [root];
	const re = /<\/([^>\s]+)\s*>|<([^\s/>]+)((?:\s+(?:[^>"']|"[^"]*"|'[^']*')*?)?)\s*(\/?)>/g;

	let pos = 0;
	let m: RegExpExecArray | null;
	while ((m = re.exec(src)) !== null) {
		if (m.index > pos) {
			stack[stack.length - 1].children.push(...splitSlots(src.slice(pos, m.index), values));
		}
		pos = m.index + m[0].length;

		if (m[1] !== undefined) {
			if (stack.length > 1) stack.pop();
			continue;
		}

		const slotTag = m[2].match(/^\u0000AR_(\d+)\u0000$/);
		const tag = slotTag ? (values[Number(slotTag[1])] as ComponentType) : m[2];
		const props = parseAttrs(m[3] ?? "", values);
		const selfClose = m[4] === "/" || (typeof tag === "string" && VOID_TAGS.has(tag));
		const node = new VNode(tag, props, []);
		stack[stack.length - 1].children.push(node);
		if (!selfClose) stack.push(node);
	}

	if (pos < src.length) {
		stack[stack.length - 1].children.push(...splitSlots(src.slice(pos), values));
	}

	const items = root.children.filter((c) => !(typeof c === "string" && c.trim() === ""));
	return items.length === 1 && items[0] instanceof VNode ? items[0] : root;
}
