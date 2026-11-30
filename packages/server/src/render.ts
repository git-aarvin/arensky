import type { FnRef } from "@arensky/runtime/types";
import { getContext, newContext, withContext, type RenderContext } from "./context.ts";
import { ForEach, Fragment, Suspense, VOID_TAGS, VNode, When } from "./template.ts";
import { escapeAttr, escapeHtml, findFns } from "./utils.ts";

export interface RenderOptions {
	runtimeSrc?: string;
	document?: boolean;
}

const safeJson = (val: unknown): string => JSON.stringify(val).replace(/</g, "\\u003c");

function stripScripts(s: string): { html: string; scripts: string[] } {
	const scripts: string[] = [];
	const html = s.replace(/<script>[\s\S]*?<\/script>/g, (m) => {
		scripts.push(m);
		return "";
	});
	return { html, scripts };
}

function emitFns(configs: FnRef[], ctx: RenderContext): string {
	const lines: string[] = [];
	for (const fn of configs) {
		if (fn?.id && !ctx.fns.has(fn.id)) {
			ctx.fns.add(fn.id);
			const mod = String(fn.module).replace(/<\/script/gi, "<\\/script");
			lines.push(`(window.__FNS__ ??= {})[${JSON.stringify(String(fn.id))}] = ${mod};`);
		}
	}
	return lines.length ? `<script>\n${lines.join("\n")}\n</script>` : "";
}

async function collect(gen: AsyncGenerator<string>): Promise<string> {
	let out = "";
	for await (const chunk of gen) out += chunk;
	return out;
}

/** Stream a VNode tree as HTML chunks. */
export async function* renderToStream(
	el: unknown,
	options: RenderOptions = {},
): AsyncGenerator<string, void, unknown> {
	const active = getContext();
	if (active) {
		yield* renderNode(el, "0", active);
		return;
	}

	const ctx = newContext();
	if (options.document && options.runtimeSrc) {
		yield `<!DOCTYPE html><html><head><script type="module" src="${escapeAttr(options.runtimeSrc)}"></script></head><body>`;
	}

	yield* renderNode(el, "0", ctx);

	while (ctx.suspenseQueue.length > 0) {
		for (const item of ctx.suspenseQueue.splice(0)) {
			const htmlStr = await renderSubtree(item.children, item.id, ctx, item.context);
			const { html, scripts } = stripScripts(htmlStr);
			for (const s of scripts) yield s;
			yield `<script>window.arensky?.suspense?.(${safeJson(item.id)}, ${safeJson(html)});</script>`;
		}
	}

	if (options.document && options.runtimeSrc) yield "</body></html>";
}

async function renderSubtree(
	node: unknown,
	id: string,
	parent: RenderContext,
	context: Map<string, unknown>,
): Promise<string> {
	const sub = newContext();
	sub.fns = parent.fns;
	sub.contexts = new Map(context);
	sub.id = id;
	const out = await collect(renderNode(node, id, sub));
	if (sub.suspenseQueue.length) parent.suspenseQueue.push(...sub.suspenseQueue);
	return out;
}

async function* renderNode(
	el: unknown,
	id: string,
	ctx: RenderContext,
): AsyncGenerator<string, void, unknown> {
	ctx.id = id;
	ctx.signalCount = 0;

	if (el == null || typeof el === "boolean") return;
	if (typeof el === "string" || typeof el === "number" || (el as any).$$token) {
		yield escapeHtml(String(el));
		return;
	}
	if (Array.isArray(el)) {
		for (let i = 0; i < el.length; i++) yield* renderNode(el[i], `${id}_${i}`, ctx);
		return;
	}
	if (typeof el === "function") {
		const initial = (el as () => unknown)();
		const js = emitFns(findFns(el), ctx);
		if (js) yield js;
		yield `<ar-text value='${escapeAttr(JSON.stringify(el))}'>${initial == null ? "" : escapeHtml(String(initial))}</ar-text>`;
		return;
	}

	const maybeCtx = el as { $$ctx?: boolean; key: string; value: unknown; children: unknown };
	if (maybeCtx.$$ctx) {
		const hadPrev = ctx.contexts.has(maybeCtx.key);
		const prev = ctx.contexts.get(maybeCtx.key);
		ctx.contexts.set(maybeCtx.key, maybeCtx.value);
		const js = emitFns(findFns(maybeCtx.value), ctx);
		if (js) yield js;
		yield `<ar-context name="${escapeAttr(maybeCtx.key)}" value='${escapeAttr(JSON.stringify(maybeCtx.value))}'>`;
		yield* renderNode(maybeCtx.children, `${id}_ctx`, ctx);
		yield "</ar-context>";
		if (hadPrev) ctx.contexts.set(maybeCtx.key, prev);
		else ctx.contexts.delete(maybeCtx.key);
		return;
	}

	const vnode = el as VNode;

	if (vnode.type === Fragment) {
		yield* renderNode(vnode.children, id, ctx);
		return;
	}

	if (vnode.type === When) {
		const { condition, fallback } = vnode.props ?? {};
		const js = emitFns(findFns(condition), ctx);
		if (js) yield js;
		const isTrue = typeof condition === "function" ? Boolean(condition()) : Boolean(condition);
		const thenPart = stripScripts(await collect(renderNode(vnode.children, `${id}_then`, ctx)));
		const elsePart = fallback !== undefined ? stripScripts(await collect(renderNode(fallback, `${id}_else`, ctx))) : { html: "", scripts: [] };
		for (const s of [...thenPart.scripts, ...elsePart.scripts]) yield s;
		const thenHtml = thenPart.html;
		const elseHtml = elsePart.html;

		yield `<ar-when condition='${escapeAttr(JSON.stringify(condition))}'>`;
		if (isTrue) {
			yield thenHtml;
			if (elseHtml) yield `<template data-else>${elseHtml}</template>`;
		} else {
			yield `<template data-then>${thenHtml}</template>`;
			if (elseHtml) yield elseHtml;
		}
		yield "</ar-when>";
		return;
	}

	if (vnode.type === ForEach) {
		const { each, itemName = "__ITEM__", indexName = "__INDEX__" } = vnode.props ?? {};
		const js = emitFns(findFns(each), ctx);
		if (js) yield js;
		const first = vnode.children?.find((c) => typeof c === "function");
		const itemToken = new Proxy({} as Record<string, unknown>, {
			get: (_, prop) => {
				if (prop === "$$token") return true;
				if (prop === "$$ctx" || prop === "then" || prop === "type") return undefined;
				if (prop === Symbol.toPrimitive || prop === "toString" || prop === "valueOf") return () => itemName;
				return `${itemName}.${String(prop)}`;
			},
		});
		const templateNode =
			typeof first === "function"
				? (first as (item: unknown, idx: string) => unknown)(itemToken, indexName)
				: vnode.children;
		const tplPart = stripScripts(await collect(renderNode(templateNode, `${id}_tpl`, ctx)));
		for (const s of tplPart.scripts) yield s;
		yield `<ar-each items='${escapeAttr(JSON.stringify(each))}' item-name="${escapeAttr(itemName)}" index-name="${escapeAttr(indexName)}"><template>${tplPart.html}</template></ar-each>`;
		return;
	}

	if (vnode.type === Suspense) {
		const suspenseId = `suspense-${ctx.suspenseCount++}`;
		yield `<ar-suspense id="${escapeAttr(suspenseId)}">`;
		if (vnode.props?.fallback !== undefined) {
			yield* renderNode(vnode.props.fallback, `${id}_fallback`, ctx);
		}
		yield "</ar-suspense>";
		ctx.suspenseQueue.push({ id: suspenseId, children: vnode.children, context: new Map(ctx.contexts) });
		return;
	}

	if (typeof vnode.type === "function") {
		const renderFn = vnode.type as (props: Record<string, any>) => unknown;
		const output = await withContext(ctx, () => renderFn({ ...vnode.props, children: vnode.children }));
		for (const def of ctx.signals) yield def;
		ctx.signals = [];
		yield* renderNode(output, `${id}_0`, ctx);
		return;
	}

	if (typeof vnode.type === "string") {
		const props = vnode.props ?? {};
		const fnProps = Object.entries(props).filter(([, v]) => typeof v === "function");
		const staticProps = Object.entries(props)
			.filter(([, v]) => typeof v !== "function" && v != null && v !== false)
			.map(([k, v]) => {
				const attr = k === "className" ? "class" : k;
				return v === true ? ` ${attr}` : ` ${attr}="${escapeHtml(String(v))}"`;
			})
			.join("");

		if (fnProps.length) {
			const js = emitFns(fnProps.flatMap(([, v]) => findFns(v)), ctx);
			if (js) yield js;
			yield `<ar-attrs value='${escapeAttr(JSON.stringify(Object.fromEntries(fnProps)))}'>`;
		}

		if (VOID_TAGS.has(vnode.type)) {
			yield `<${vnode.type}${staticProps} />`;
			if (fnProps.length) yield "</ar-attrs>";
			return;
		}

		yield `<${vnode.type}${staticProps}>`;
		for (let i = 0; i < (vnode.children?.length ?? 0); i++) {
			yield* renderNode(vnode.children[i], `${id}_${i}`, ctx);
		}
		yield `</${vnode.type}>`;
		if (fnProps.length) yield "</ar-attrs>";
	}
}

export const renderToString = (el: unknown, options: RenderOptions = {}): Promise<string> =>
	collect(renderToStream(el, options));
