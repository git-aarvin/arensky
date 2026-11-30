import { signal as makeSignal, type Signal } from "@arensky/signals";
import { isFn, isGlobal, isSignal, type AnyFn } from "./types.ts";

interface GlobalScope {
	__FNS__?: Record<string, AnyFn>;
	signalStore?: SignalStore;
	arensky?: {
		signals?: SignalStore;
		suspense?: (id: string, html: string) => boolean;
	};
	[key: string]: unknown;
}

const root = globalThis as unknown as GlobalScope;
root.__FNS__ ??= {};

export async function hydrate(value: unknown): Promise<unknown> {
	if (Array.isArray(value)) return Promise.all(value.map(hydrate));

	if (typeof value === "object" && value !== null) {
		if (isFn(value)) {
			const key = value.module || value.id;
			let fn = root.__FNS__?.[key];
			if (!fn) {
				const loaded = await import(key);
				fn = loaded.default ?? loaded[value.id] ?? loaded;
			}
			const closure = await Promise.all((value.closure ?? []).map(hydrate));
			const bound = fn!(...closure);
			return (...args: unknown[]) => bound(...args);
		}
		if (isSignal(value)) return signalStore.awaitGet(value.id);
		if (isGlobal(value)) return root[value.id];

		const entries = await Promise.all(
			Object.entries(value).map(async ([k, v]) => [k, await hydrate(v)] as const),
		);
		return Object.fromEntries(entries);
	}

	return value;
}

const cache = new Map<string, unknown>();

export async function parseJSON(raw: string): Promise<any> {
	if (cache.has(raw)) return cache.get(raw);
	const task = (async () => hydrate(JSON.parse(raw)))();
	cache.set(raw, task);
	try {
		const result = await task;
		cache.set(raw, result);
		return result;
	} catch (err) {
		cache.delete(raw);
		throw err;
	}
}

export function clearCache(): void {
	cache.clear();
}

export function createSignal<T>(_id: string, initial: T): Signal<T> {
	return makeSignal(initial);
}

/** Streaming-aware signal registry; `awaitGet` resolves once `<ar-signal>` connects. */
export class SignalStore extends Map<string, Signal<any>> {
	private waiters = new Map<string, Array<(sig: Signal<any>) => void>>();

	set(id: string, sig: Signal<any>): this {
		super.set(id, sig);
		const list = this.waiters.get(id);
		if (list) {
			this.waiters.delete(id);
			for (const resolve of list) resolve(sig);
		}
		return this;
	}

	clear(): void {
		super.clear();
		this.waiters.clear();
	}

	awaitGet(id: string): Promise<Signal<any>> {
		const found = this.get(id);
		if (found != null) return Promise.resolve(found);
		return new Promise((resolve) => {
			const list = this.waiters.get(id) ?? [];
			list.push(resolve);
			this.waiters.set(id, list);
		});
	}
}

export const signalStore = new SignalStore();
root.signalStore = signalStore;
root.arensky ??= {};
root.arensky.signals = signalStore;
