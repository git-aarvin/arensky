import test from "node:test";
import assert from "node:assert/strict";
import { signal, computed, effect, effectScope, batch, untrack } from "../src/index.ts";

test("signal reads, writes, and functional updates", () => {
	const count = signal(1);
	assert.equal(count(), 1);
	count(5);
	assert.equal(count(), 5);
	count((prev) => prev + 2);
	assert.equal(count(), 7);
});

test("computed caches and updates lazily", () => {
	const count = signal(2);
	let runs = 0;
	const doubled = computed(() => {
		runs++;
		return count() * 2;
	});

	assert.equal(runs, 0);
	assert.equal(doubled(), 4);
	assert.equal(runs, 1);
	assert.equal(doubled(), 4);
	assert.equal(runs, 1);

	count(10);
	assert.equal(runs, 1);
	assert.equal(doubled(), 20);
	assert.equal(runs, 2);
});

test("effect tracks dependencies, runs cleanups, and stops cleanly", () => {
	const name = signal("Ada");
	const observed: string[] = [];
	let cleanups = 0;

	const stop = effect(() => {
		observed.push(name());
		return () => {
			cleanups++;
		};
	});

	assert.deepEqual(observed, ["Ada"]);
	assert.equal(cleanups, 0);

	name("Grace");
	assert.deepEqual(observed, ["Ada", "Grace"]);
	assert.equal(cleanups, 1);

	stop();
	assert.equal(cleanups, 2);
	name("Linus");
	assert.deepEqual(observed, ["Ada", "Grace"]);
});

test("batch coalesces multiple signal writes", () => {
	const a = signal(1);
	const b = signal(2);
	let runs = 0;
	let sum = 0;

	effect(() => {
		runs++;
		sum = a() + b();
	});

	assert.equal(runs, 1);
	assert.equal(sum, 3);

	batch(() => {
		a(10);
		b(20);
	});

	assert.equal(runs, 2);
	assert.equal(sum, 30);
});

test("effectScope disposes nested effects together", () => {
	const a = signal(0);
	const b = signal(0);
	let hits = 0;

	const dispose = effectScope(() => {
		effect(() => {
			a();
			hits++;
		});
		effect(() => {
			b();
			hits++;
		});
	});

	assert.equal(hits, 2);
	a(1);
	b(1);
	assert.equal(hits, 4);

	dispose();
	a(2);
	b(2);
	assert.equal(hits, 4);
});

test("untrack reads without subscribing", () => {
	const a = signal(1);
	const b = signal(10);
	let runs = 0;

	effect(() => {
		runs++;
		a();
		untrack(() => b());
	});

	assert.equal(runs, 1);
	b(20);
	assert.equal(runs, 1);
	a(2);
	assert.equal(runs, 2);
});
