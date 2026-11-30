import { KIND, TYPE_KEY } from "@arensky/runtime/types";
import { getContext } from "./context.ts";
import { escapeAttr } from "./utils.ts";

let fallbackCount = 0;
let contextCount = 0;

export interface ServerSignal<T> {
	(): T;
	(next: T | ((prev: T) => T)): void;
	id: string;
	[TYPE_KEY]: "$$SIGNAL";
	toJSON: () => { [TYPE_KEY]: "$$SIGNAL"; id: string };
}

export function createSignal<T>(initial: T | (() => T)): ServerSignal<T> {
	const ctx = getContext();
	const id = ctx ? `${ctx.id}-${ctx.signalCount++}` : `s-${fallbackCount++}`;
	const val = typeof initial === "function" ? (initial as () => T)() : initial;

	const fn = (() => val) as unknown as ServerSignal<T>;
	fn[TYPE_KEY] = KIND.Signal;
	fn.id = id;
	fn.toJSON = () => ({ [TYPE_KEY]: KIND.Signal, id });

	if (ctx) {
		ctx.signals.push(
			`<ar-signal name="${escapeAttr(id)}" initial-value='${escapeAttr(JSON.stringify(val))}'></ar-signal>`,
		);
	}
	return fn;
}

export function computed<T>(fn: () => T): () => T {
	return fn;
}

export interface Context<T> {
	id: string;
	defaultValue: T;
	Provider: (props: { value: T; children?: unknown }) => {
		$$ctx: true;
		key: string;
		value: T;
		children: unknown;
	};
}

export function createContext<T>(defaultValue: T): Context<T> {
	const key = `ctx-${contextCount++}`;
	return {
		id: key,
		defaultValue,
		Provider: ({ value, children }) => ({ $$ctx: true, key, value, children }),
	};
}

export function useContext<T>(context: Context<T>): T {
	const ctx = getContext();
	return ctx?.contexts.has(context.id) ? (ctx.contexts.get(context.id) as T) : context.defaultValue;
}
