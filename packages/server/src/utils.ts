import {
	KIND,
	TYPE_KEY,
	isFn,
	isGlobal,
	isSignal,
	type AnyFn,
	type FnRef,
	type GlobalRef,
} from "@arensky/runtime/types";

export interface SerializeKeys<C extends unknown[] = unknown[], A extends AnyFn = AnyFn> {
	fn: (...closure: C) => A;
	closure: C | (() => C);
	id: string;
}

export function wrapFn<C extends unknown[], A extends AnyFn>({
	fn,
	closure,
	id,
}: SerializeKeys<C, A>): A & FnRef<C> {
	const captured = typeof closure === "function" ? closure() : closure;
	const serverArgs = captured.map((c) =>
		isGlobal(c) ? (globalThis as Record<string, unknown>)[c.id] : c,
	) as C;
	const bound = fn(...serverArgs);

	return Object.assign(bound, {
		[TYPE_KEY]: KIND.Fn,
		closure: captured,
		id,
		module: fn.toString(),
		toJSON: () => ({ [TYPE_KEY]: KIND.Fn, module: id, closure: captured }),
	});
}

export const globalRef = (id: string): GlobalRef => ({ [TYPE_KEY]: KIND.Global, id });

export function findFns(val: unknown): FnRef[] {
	if (Array.isArray(val)) return val.flatMap(findFns);
	if ((typeof val === "object" && val !== null) || typeof val === "function") {
		if (isFn(val)) return [...(val.closure ?? []).flatMap(findFns), val];
		if (isSignal(val)) return [];
		if (typeof val === "object") return Object.values(val).flatMap(findFns);
	}
	return [];
}

export const escapeAttr = (s: string): string =>
	String(s)
		.replaceAll("&", "&amp;")
		.replaceAll("'", "&#39;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");

export const escapeHtml = (s: string): string =>
	String(s)
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
