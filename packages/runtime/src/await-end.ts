/** Resolves once a custom element's closing tag streams in or the document finishes loading. */
export const AfterAdd = (() => {
	let observer: MutationObserver | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const waiting = new Map<HTMLElement, (node: Node | null) => void>();
	let lastNode: Node | null = null;

	const isFollowing = (element: Node, node: Node): boolean =>
		typeof element.compareDocumentPosition === "function"
			? (element.compareDocumentPosition(node) & 4) !== 0
			: true;

	function resolveReady(node: Node | null): void {
		for (const [element, resolve] of waiting) {
			if (node === null || isFollowing(element, node)) {
				resolve(node);
				waiting.delete(element);
			}
		}
	}

	function onMutations(mutations: MutationRecord[]): void {
		for (const { addedNodes } of mutations) {
			for (const node of addedNodes) {
				resolveReady(node);
				if (lastNode == null || isFollowing(lastNode, node)) lastNode = node;
			}
		}
		if (waiting.size === 0 && observer) {
			timer = setTimeout(() => {
				observer?.disconnect();
				observer = null;
				timer = null;
			}, 500);
		}
	}

	function startObserver(): void {
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
		if (typeof MutationObserver === "undefined" || typeof document === "undefined" || observer) return;
		const target = document.body || document.documentElement;
		if (target) {
			observer = new MutationObserver(onMutations);
			observer.observe(target, { childList: true, subtree: true });
		}
	}

	return {
		register(element: HTMLElement): Promise<Node | null> {
			if (typeof document === "undefined" || document.readyState !== "loading") {
				return Promise.resolve(null);
			}
			if (lastNode != null && isFollowing(element, lastNode)) return Promise.resolve(lastNode);
			startObserver();
			return new Promise((resolve) => {
				waiting.set(element, resolve);
				document.addEventListener?.("DOMContentLoaded", () => {
					if (document.readyState !== "loading" && waiting.has(element)) {
						waiting.delete(element);
						resolve(null);
					}
				}, { once: true });
			});
		},
		reset(): void {
			observer?.disconnect();
			observer = null;
			if (timer) clearTimeout(timer);
			timer = null;
			waiting.clear();
			lastNode = null;
		},
	};
})();
