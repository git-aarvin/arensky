import { AsyncLocalStorage } from "node:async_hooks";

export interface SuspenseItem {
	id: string;
	children: unknown;
	context: Map<string, unknown>;
}

export interface RenderContext {
	id: string;
	signalCount: number;
	suspenseCount: number;
	signals: string[];
	fns: Set<string>;
	suspenseQueue: SuspenseItem[];
	contexts: Map<string, unknown>;
}

const storage = new AsyncLocalStorage<RenderContext>();

export const newContext = (): RenderContext => ({
	id: "0",
	signalCount: 0,
	suspenseCount: 0,
	signals: [],
	fns: new Set(),
	suspenseQueue: [],
	contexts: new Map(),
});

export function withContext<T>(ctx: RenderContext, fn: () => T): T {
	return storage.run(ctx, fn);
}

export const getContext = (): RenderContext | undefined => storage.getStore();
