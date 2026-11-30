import type { Signal } from "@arensky/signals";

export const TYPE_KEY = "__type" as const;

export const KIND = Object.freeze({
	Fn: "$$FUNCTION",
	Signal: "$$SIGNAL",
	Global: "$$GLOBAL",
} as const);

export interface FnRef<Closure extends unknown[] = unknown[]> {
	[TYPE_KEY]: "$$FUNCTION";
	id: string;
	module: string;
	closure: Closure;
	toJSON?: () => Record<string, unknown>;
}

export interface SignalRef {
	[TYPE_KEY]: "$$SIGNAL";
	id: string;
}

export interface GlobalRef {
	[TYPE_KEY]: "$$GLOBAL";
	id: string;
}

export type AnyFn = (...args: any[]) => any;
export type { Signal };

function isKind(v: unknown, kind: string, allowFn = false): boolean {
	return (
		v != null &&
		(typeof v === "object" || (allowFn && typeof v === "function")) &&
		(v as Record<string, unknown>)[TYPE_KEY] === kind
	);
}

export const isFn = (v: unknown): v is FnRef => isKind(v, KIND.Fn, true);
export const isSignal = (v: unknown): v is SignalRef => isKind(v, KIND.Signal, true);
export const isGlobal = (v: unknown): v is GlobalRef => isKind(v, KIND.Global);
