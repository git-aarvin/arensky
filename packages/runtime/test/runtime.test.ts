import test from "node:test";
import assert from "node:assert/strict";
import {
	TYPE_KEY,
	KIND,
	parseJSON,
	clearCache,
	createSignal,
	signalStore,
	ArSuspense,
	ArText,
	ArWhen,
} from "../src/index.ts";

test.beforeEach(() => {
	(globalThis as Record<string, unknown>).__FNS__ = {};
	signalStore.clear();
	clearCache();
});

test("signalStore.awaitGet resolves when signal is registered later", async () => {
	let resolved: unknown = null;
	const p = signalStore.awaitGet("late-sig").then((s) => {
		resolved = s;
		return s;
	});

	await new Promise((r) => setTimeout(r, 5));
	assert.equal(resolved, null);

	const sig = createSignal("late-sig", 42);
	signalStore.set("late-sig", sig);

	const result = await p;
	assert.equal(result, sig);
	assert.equal(result(), 42);
});

test("parseJSON hydrates plain JSON, signals, functions, and globals", async () => {
	const count = createSignal("c1", 3);
	signalStore.set("c1", count);

	const g = globalThis as Record<string, any>;
	g.__FNS__.mul = (s: () => number) => (factor: number) => s() * factor;
	g.AR_TEST_GLOBAL = "hello-global";

	const payload = JSON.stringify({
		plain: [1, "two", { ok: true }],
		sig: { [TYPE_KEY]: KIND.Signal, id: "c1" },
		fn: {
			[TYPE_KEY]: KIND.Fn,
			module: "mul",
			closure: [{ [TYPE_KEY]: KIND.Signal, id: "c1" }],
		},
		glob: { [TYPE_KEY]: KIND.Global, id: "AR_TEST_GLOBAL" },
	});

	const hydrated = await parseJSON(payload);
	assert.deepEqual(hydrated.plain, [1, "two", { ok: true }]);
	assert.equal(hydrated.sig(), 3);
	assert.equal(hydrated.fn(4), 12);
	assert.equal(hydrated.glob, "hello-global");

	count(5);
	assert.equal(hydrated.fn(4), 20);
	delete g.AR_TEST_GLOBAL;
});

test("ArSuspense.resolve updates pending suspense boundary", () => {
	const fakeEl = { innerHTML: "Loading..." } as unknown as ArSuspense;
	ArSuspense.pending.set("s-1", fakeEl);
	assert.equal(ArSuspense.resolve("s-1", "<p>Loaded!</p>"), true);
	assert.equal(fakeEl.innerHTML, "<p>Loaded!</p>");
	assert.equal(ArSuspense.pending.has("s-1"), false);
});

test("ArText does not mount effects if disconnected before hydration resolves", async () => {
	const el = new ArText();
	let text = "init";
	Object.assign(el, {
		isConnected: true,
		textContent: "",
		getAttribute: (name: string) =>
			name === "value" ? JSON.stringify({ [TYPE_KEY]: KIND.Signal, id: "late-text" }) : null,
	});

	const pending = el.connectedCallback();
	(el as unknown as { isConnected: boolean }).isConnected = false;
	el.disconnectedCallback();

	const sig = createSignal("late-text", "updated");
	signalStore.set("late-text", sig);
	await pending;

	assert.equal(el._isConnected, false);
	assert.equal(el.textContent, text === "init" ? "" : text);
});

test("ArWhen preserves SSR-rendered innerHTML on initial hydration", async () => {
	const sig = createSignal("when-sig", true);
	signalStore.set("when-sig", sig);

	const el = new ArWhen();
	let sets = 0;
	let html = "<b>Shown</b>";
	Object.defineProperty(el, "innerHTML", {
		get: () => html,
		set: (v: string) => {
			sets++;
			html = v;
		},
	});
	Object.assign(el, {
		isConnected: true,
		children: [{ tagName: "B" }],
		querySelector: (sel: string) =>
			sel === ":scope > template[data-else]"
				? { innerHTML: "<em>Hidden</em>", remove: () => {} }
				: null,
		getAttribute: (name: string) =>
			name === "condition" ? JSON.stringify({ [TYPE_KEY]: KIND.Signal, id: "when-sig" }) : null,
	});

	await el.connectedCallback();
	assert.equal(sets, 0);
	assert.equal(html, "<b>Shown</b>");

	sig(false);
	assert.equal(sets, 1);
	assert.equal(html, "<em>Hidden</em>");
});
