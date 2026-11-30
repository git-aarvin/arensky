import test from "node:test";
import assert from "node:assert/strict";
import {
	html,
	createSignal,
	createContext,
	useContext,
	wrapFn,
	When,
	ForEach,
	Suspense,
	renderToString,
	renderToStream,
} from "../src/index.ts";

test("renders tagged template with signal, ar-text, and ar-attrs", async () => {
	function Counter() {
		const count = createSignal(0);
		const double = wrapFn({ id: "fn_double", closure: () => [count], fn: ($c0) => () => $c0() * 2 });
		const onClick = wrapFn({ id: "fn_inc", closure: () => [count], fn: ($c0) => () => $c0($c0() + 1) });

		return html`
			<div class="counter">
				<button type="button" onClick=${onClick}>Inc</button>
				<p>Count: ${count}</p>
				<p>Double: ${double}</p>
			</div>
		`;
	}

	const rendered = await renderToString(html`<${Counter} />`);
	assert.match(rendered, /<ar-signal name="0-0" initial-value='0'><\/ar-signal>/);
	assert.match(rendered, /<ar-attrs value='[^']*fn_inc[^']*'>/);
	assert.match(rendered, /<ar-text value='[^']*"id":"0-0"[^']*'>0<\/ar-text>/);
	assert.match(rendered, /<ar-text value='[^']*"module":"fn_double"[^']*'>0<\/ar-text>/);
	assert.match(rendered, /window\.__FNS__.*?"fn_double"/);
	assert.match(rendered, /window\.__FNS__.*?"fn_inc"/);
});

test("renders When, ForEach, Context, and streaming Suspense via tagged templates", async () => {
	const ThemeCtx = createContext("light");

	async function AsyncUser() {
		await new Promise((r) => setTimeout(r, 15));
		return html`<span class=${useContext(ThemeCtx)}>Ada</span>`;
	}

	function App() {
		const visible = createSignal(true);
		const items = createSignal(["a", "b"]);
		const showCond = wrapFn({ id: "fn_cond", closure: () => [visible], fn: ($c0) => () => $c0() });

		return html`
			<${ThemeCtx.Provider} value=${"dark"}>
				<${When} condition=${showCond} fallback=${html`<em>Hidden</em>`}><b>Shown</b></${When}>
				<${ForEach} each=${items}>${(item: string, idx: string) => html`<li>${idx}: ${item}</li>`}</${ForEach}>
				<${Suspense} fallback=${html`<span>Loading...</span>`}><${AsyncUser} /></${Suspense}>
			</${ThemeCtx.Provider}>
		`;
	}

	const chunks: string[] = [];
	for await (const chunk of renderToStream(html`<${App} />`)) chunks.push(chunk);
	const full = chunks.join("");

	assert.match(full, /<ar-context name="ctx-0" value='"dark"'>/);
	assert.match(full, /<ar-when condition='[^']*fn_cond[^']*'><b>Shown<\/b><template data-else><em>Hidden<\/em><\/template><\/ar-when>/);
	assert.match(full, /<ar-each items='[^']*"id":"0-1"[^']*'[^>]*><template><li>__INDEX__: __ITEM__<\/li><\/template><\/ar-each>/);
	assert.match(full, /<ar-suspense id="suspense-0"><span>Loading\.\.\.<\/span><\/ar-suspense>/);
	assert.match(full, /window\.arensky\?\.suspense\?\.\("suspense-0", "\\u003cspan class=\\"dark\\">Ada\\u003c\/span>/);
});

test("concurrent renderToStream calls do not collide on signal IDs", async () => {
	async function SlowComp({ label, delayMs }: { label: string; delayMs: number }) {
		const s = createSignal(label);
		await new Promise((r) => setTimeout(r, delayMs));
		return html`<div>${s}</div>`;
	}

	const [a, b] = await Promise.all([
		renderToString(html`<${SlowComp} label="first" delayMs=${20} />`),
		renderToString(html`<${SlowComp} label="second" delayMs=${5} />`),
	]);

	assert.match(a, /initial-value='"first"'/);
	assert.match(b, /initial-value='"second"'/);
});

test("standalone ForEach hoists wrapFn scripts outside <template>", async () => {
	const items = createSignal(["a", "b"]);
	const onClick = wrapFn({ id: "fn_row_click", closure: () => [], fn: () => () => {} });
	const out = await renderToString(
		html`<${ForEach} each=${items}>${(item: string) => html`<button onClick=${onClick}>${item}</button>`}</${ForEach}>`,
	);
	const tplIdx = out.indexOf("<template>");
	const scriptIdx = out.indexOf('window.__FNS__ ??= {})["fn_row_click"]');
	assert.ok(scriptIdx !== -1 && scriptIdx < tplIdx);
	assert.doesNotMatch(out.slice(tplIdx), /<script>/);
});

test("Suspense hoists wrapFn scripts out of innerHTML payload and escapes </script>", async () => {
	async function AsyncBtn() {
		const onClick = wrapFn({ id: "fn_suspense_click", closure: () => [], fn: () => () => {} });
		return html`<button onClick=${onClick}>Go</button>`;
	}

	const out = await renderToString(
		html`<${Suspense} fallback=${html`<span>Wait</span>`}><${AsyncBtn} /></${Suspense}>`,
	);
	assert.match(out, /window\.__FNS__ \?\?= \{\}\)\["fn_suspense_click"\]/);
	assert.doesNotMatch(out, /window\.arensky\?\.suspense\?\.\([^)]*<script>/);
});
