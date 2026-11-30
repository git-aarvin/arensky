import test from "node:test";
import assert from "node:assert/strict";
import { hashId, analyzeArrow, compileArrow, transform } from "../src/index.ts";

test("hashId is deterministic", () => {
	assert.equal(hashId("($c0) => () => $c0() + 1"), hashId("($c0) => () => $c0() + 1"));
	assert.notEqual(hashId("a"), hashId("b"));
});

test("analyzeArrow separates closures, globals, and locals", () => {
	const res = analyzeArrow(
		["evt"],
		"{ const next = count() + Math.floor(evt.detail); return next; }",
	);
	assert.deepEqual(res.closures, ["count"]);
	assert.deepEqual(res.globals, ["Math"]);
	assert.deepEqual(res.locals, ["next"]);
});

test("compileArrow generates isolated factory and wrapFn call", () => {
	const out = compileArrow({ params: ["x"], body: "count() * x + Math.PI" });
	assert.match(out.hoisted, /^const _[a-z0-9]+ = \(\$c0, \$c1\) => \(\$p0\) => \(\$c0\(\) \* \$p0 \+ \$c1\.PI\);$/);
	assert.match(out.call, /wrapFn\(\{ fn: _[a-z0-9]+, closure: \(\) => \[count, globalRef\("Math"\)\]/);
});

test("compileArrow preserves template literal text and object keys", () => {
	const out = compileArrow({
		params: ["x"],
		body: "`count is ${count()} and x is ${x}` + JSON.stringify({ count: 1, x })",
	});
	assert.match(out.hoisted, /`count is \$\{\$c0\(\)\} and x is \$\{\$p0\}`/);
	assert.match(out.hoisted, /\{ count: 1, x: \$p0 \}/);
});

test("transform rewrites tagged template signal reads and arrow functions", () => {
	const src = `
export function Counter() {
	const count = createSignal(0);
	return html\`<button onClick=\${() => count(count() + 1)}>\${count()}</button>\`;
}`;
	const { code, hoisted } = transform(src);
	assert.equal(hoisted.length, 1);
	assert.match(code, /import \{ wrapFn, globalRef \} from "@arensky\/server";/);
	assert.match(code, /\$\{count\}/);
	assert.match(code, /wrapFn\(/);
});

test("transform skips comments and TypeScript type annotations", () => {
	const src = `
export interface Props {
	onSave: (x: number) => Promise<void>;
	onCleanup: () => void | (() => void);
}
export type Handler = (x: number) => CustomResult;
// () => ignoredComment()
export function Demo() {
	const n = createSignal(0);
	return html\`<button onClick=\${() => n(n() + 1)}>\${n()}</button>\`;
}`;
	const { code, hoisted } = transform(src);
	assert.equal(hoisted.length, 1);
	assert.match(code, /onSave: \(x: number\) => Promise<void>;/);
	assert.match(code, /export type Handler = \(x: number\) => CustomResult;/);
	assert.match(code, /\/\/ \(\) => ignoredComment\(\)/);
});
