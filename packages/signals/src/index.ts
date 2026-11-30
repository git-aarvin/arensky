export interface Signal<T> {
	(): T;
	(next: T | ((prev: T) => T)): void;
}

export type ReadonlySignal<T> = () => T;

interface EffectNode {
	deps: Set<Set<Subscriber>>;
	active: boolean;
	run: () => void;
	cleanup: (() => void) | null;
}

interface ComputedNode<T = unknown> {
	deps: Set<Set<Subscriber>>;
	subs: Set<Subscriber>;
	dirty: boolean;
	computing: boolean;
	value: T;
	fn: () => T;
}

type Subscriber = EffectNode | ComputedNode<any>;

let activeSub: Subscriber | null = null;
let batchDepth = 0;
const pending = new Set<EffectNode>();
let activeScope: Set<() => void> | null = null;

function track(subs: Set<Subscriber>): void {
	if (activeSub) {
		subs.add(activeSub);
		activeSub.deps.add(subs);
	}
}

function clearDeps(sub: Subscriber): void {
	for (const set of sub.deps) set.delete(sub);
	sub.deps.clear();
}

function notify(subs: Set<Subscriber>): void {
	for (const sub of [...subs]) {
		if ("fn" in sub) {
			if (!sub.dirty) {
				sub.dirty = true;
				notify(sub.subs);
			}
		} else if (sub.active) {
			if (batchDepth > 0) pending.add(sub);
			else sub.run();
		}
	}
}

function flush(): void {
	while (pending.size > 0) {
		const list = [...pending];
		pending.clear();
		for (const item of list) {
			if (item.active) item.run();
		}
	}
}

export function signal<T>(initial: T): Signal<T> {
	let value = initial;
	const subs = new Set<Subscriber>();

	function readWrite(): T;
	function readWrite(next: T | ((prev: T) => T)): void;
	function readWrite(...args: [T | ((prev: T) => T)] | []): T | void {
		if (args.length === 0) {
			track(subs);
			return value;
		}
		const arg = args[0];
		const next = typeof arg === "function" ? (arg as (prev: T) => T)(value) : arg;
		if (!Object.is(value, next)) {
			value = next;
			batchDepth++;
			try {
				notify(subs);
			} finally {
				if (--batchDepth === 0) flush();
			}
		}
	}

	return readWrite;
}

export function computed<T>(fn: () => T): ReadonlySignal<T> {
	const node: ComputedNode<T> = {
		deps: new Set(),
		subs: new Set(),
		dirty: true,
		computing: false,
		value: undefined as unknown as T,
		fn,
	};

	return () => {
		track(node.subs);
		if (node.dirty) {
			if (node.computing) throw new Error("Circular computed dependency");
			node.computing = true;
			const prev = activeSub;
			activeSub = node;
			clearDeps(node);
			try {
				node.value = node.fn();
				node.dirty = false;
			} finally {
				activeSub = prev;
				node.computing = false;
			}
		}
		return node.value;
	};
}

function runCleanup(node: EffectNode): void {
	if (!node.cleanup) return;
	try {
		node.cleanup();
	} finally {
		node.cleanup = null;
	}
}

export function effect(fn: () => void | (() => void)): () => void {
	const node: EffectNode = {
		deps: new Set(),
		active: true,
		cleanup: null,
		run() {
			if (!node.active) return;
			runCleanup(node);
			const prev = activeSub;
			activeSub = node;
			clearDeps(node);
			try {
				const result = fn();
				if (typeof result === "function") node.cleanup = result;
			} finally {
				activeSub = prev;
			}
		},
	};

	const stop = () => {
		if (!node.active) return;
		node.active = false;
		clearDeps(node);
		pending.delete(node);
		runCleanup(node);
	};

	activeScope?.add(stop);
	node.run();
	return stop;
}

export function effectScope(fn: () => void): () => void {
	const stops = new Set<() => void>();
	const prev = activeScope;
	activeScope = stops;
	try {
		fn();
	} finally {
		activeScope = prev;
	}

	const dispose = () => {
		for (const stop of stops) stop();
		stops.clear();
	};
	prev?.add(dispose);
	return dispose;
}

export function batch<T>(fn: () => T): T {
	batchDepth++;
	try {
		return fn();
	} finally {
		if (--batchDepth === 0) flush();
	}
}

export function untrack<T>(fn: () => T): T {
	const prev = activeSub;
	activeSub = null;
	try {
		return fn();
	} finally {
		activeSub = prev;
	}
}
