import { ArSuspense, registerElements } from "./elements.ts";

export * from "./types.ts";
export * from "./core.ts";
export * from "./await-end.ts";
export * from "./elements.ts";

const scope = globalThis as unknown as {
	arensky?: { suspense?: typeof ArSuspense.resolve };
};
scope.arensky ??= {};
scope.arensky.suspense = ArSuspense.resolve;

registerElements();
