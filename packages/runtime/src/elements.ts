import { computed, effect, effectScope, type Signal } from "@arensky/signals";
import { createSignal, parseJSON, signalStore } from "./core.ts";
import { AfterAdd } from "./await-end.ts";

const Base: typeof HTMLElement =
	typeof HTMLElement !== "undefined" ? HTMLElement : (class {} as unknown as typeof HTMLElement);

const BOOL_PROPS = new Set([
	"disabled", "checked", "selected", "hidden", "readOnly", "multiple", "required", "open",
]);

class ArElement extends Base {
	protected cleanUp: (() => void) | null = null;
	protected _disconnected = false;
	_isConnected = false;

	protected async bindAttr(attr: string, tag: string, onValue: (v: unknown) => boolean): Promise<void> {
		if (this._isConnected) return;
		this._disconnected = false;
		const raw = this.getAttribute(attr);
		if (!raw) throw new Error(`${tag} requires ${attr}`);
		const parsed = await parseJSON(raw);
		if (this._disconnected || (this as { isConnected?: boolean }).isConnected === false) return;
		if (onValue(parsed)) {
			await AfterAdd.register(this);
			if (this._disconnected || (this as { isConnected?: boolean }).isConnected === false) return;
			this._isConnected = true;
			this.render();
		}
	}

	render(): void {}

	disconnectedCallback(): void {
		this._disconnected = true;
		this.cleanUp?.();
		this.cleanUp = null;
		this._isConnected = false;
	}
}

export class ArSignal<T = unknown> extends Base {
	static observedAttributes = ["name", "initial-value", "value"];
	private name?: string;
	private sig?: Signal<T> | (() => T);
	private _disconnected = false;
	initialValue?: T;

	async connectedCallback(): Promise<void> {
		this._disconnected = false;
		const name = this.getAttribute("name") || this.getAttribute("id");
		if (!name) throw new Error("ar-signal requires name");
		this.name = name;

		const valueAttr = this.getAttribute("value");
		if (valueAttr) {
			const fn = await parseJSON(valueAttr);
			if (this._disconnected || (this as { isConnected?: boolean }).isConnected === false) return;
			if (typeof fn === "function") {
				this.sig = computed(fn);
				signalStore.set(name, this.sig as Signal<any>);
				return;
			}
		}

		this.initialValue = JSON.parse(this.getAttribute("initial-value") || "null") as T;
		this.sig = createSignal(name, this.initialValue);
		signalStore.set(name, this.sig as Signal<any>);
	}

	attributeChangedCallback(attr: string, oldValue: string | null, newValue: string | null): void {
		if (!this.sig) return;
		if (attr === "name" && oldValue !== newValue && newValue) {
			if (oldValue) signalStore.delete(oldValue);
			this.name = newValue;
			signalStore.set(newValue, this.sig as Signal<any>);
		} else if (attr === "initial-value" && newValue != null) {
			(this.sig as Signal<T>)(JSON.parse(newValue) as T);
		}
	}

	getSignal(): Signal<T> | (() => T) | undefined {
		if (!this.sig && this.name != null && this.initialValue !== undefined) {
			this.sig = createSignal(this.name, this.initialValue);
			signalStore.set(this.name, this.sig as Signal<any>);
		}
		return this.sig;
	}

	disconnectedCallback(): void {
		this._disconnected = true;
		if (this.name != null) signalStore.delete(this.name);
	}
}

export class ArText extends ArElement {
	static observedAttributes = ["value"];
	private fn?: () => unknown;

	connectedCallback(): Promise<void> {
		return this.bindAttr("value", "ar-text", (v) => {
			if (typeof v !== "function") return false;
			this.fn = v as () => unknown;
			return true;
		});
	}

	render(): void {
		this.cleanUp?.();
		const fn = this.fn;
		if (!fn) return;
		this.cleanUp = effectScope(() => {
			effect(() => {
				const value = fn();
				this.textContent = value == null ? "" : String(value);
			});
		});
	}
}

export class ArAttrs extends ArElement {
	static observedAttributes = ["value"];
	private abort = new AbortController();
	value?: Record<string, unknown>;

	connectedCallback(): Promise<void> {
		return this.bindAttr("value", "ar-attrs", (v) => {
			if (!v || typeof v !== "object") return false;
			this.value = v as Record<string, unknown>;
			return true;
		});
	}

	render(): void {
		this.cleanUp?.();
		this.abort.abort();
		this.abort = new AbortController();

		const child = (this.children?.[0] ?? this.firstElementChild) as HTMLElement | null;
		const attrs = this.value;
		if (!child || !attrs) return;

		this.cleanUp = effectScope(() => {
			for (const [key, value] of Object.entries(attrs)) {
				if (value == null) continue;
				if (/^on[A-Z]/.test(key) && typeof value === "function") {
					child.addEventListener(key.slice(2).toLowerCase(), value as EventListener, {
						signal: this.abort.signal,
					});
					continue;
				}
				const read = typeof value === "function" ? (value as () => unknown) : () => value;
				effect(() => applyProp(child, key, read()));
			}
		});
	}

	disconnectedCallback(): void {
		this.abort.abort();
		super.disconnectedCallback();
	}
}

function applyProp(el: HTMLElement, key: string, value: unknown): void {
	if (key === "className" || key === "class") {
		el.className = value == null ? "" : String(value);
	} else if (key === "style" && value && typeof value === "object") {
		for (const [prop, styleValue] of Object.entries(value)) {
			(el.style as unknown as Record<string, string>)[prop] = styleValue == null ? "" : String(styleValue);
		}
	} else if (BOOL_PROPS.has(key)) {
		(el as unknown as Record<string, unknown>)[key] = Boolean(value);
		if (value) el.setAttribute(key.toLowerCase(), "");
		else el.removeAttribute(key.toLowerCase());
	} else if (key in el) {
		(el as unknown as Record<string, unknown>)[key] = value ?? "";
	} else if (value == null || value === false) {
		el.removeAttribute(key);
	} else {
		el.setAttribute(key, String(value));
	}
}

export class ArWhen extends ArElement {
	static observedAttributes = ["condition"];
	private check?: () => unknown;
	private thenHTML = "";
	private elseHTML = "";
	private initialBranch?: boolean;

	connectedCallback(): Promise<void> {
		return this.bindAttr("condition", "ar-when", (v) => {
			if (typeof v !== "function") return false;
			this.check = v as () => unknown;
			return true;
		});
	}

	render(): void {
		this.cleanUp?.();
		if (this.initialBranch === undefined) {
			const thenNode =
				this.querySelector?.(":scope > template[data-then]") ??
				(this.children?.length === 1 && this.children[0]?.tagName === "TEMPLATE"
					? this.children[0]
					: null);
			const elseNode = this.querySelector?.(":scope > template[data-else]");
			if (elseNode) {
				this.elseHTML = elseNode.innerHTML;
				elseNode.remove?.();
			}
			if (thenNode) {
				this.thenHTML = thenNode.innerHTML;
				thenNode.remove?.();
				this.initialBranch = false;
			} else {
				this.thenHTML = this.innerHTML;
				this.initialBranch = true;
			}
		}
		const check = this.check;
		if (!check) return;

		this.cleanUp = effectScope(() => {
			effect(() => {
				const next = Boolean(check());
				if (next === this.initialBranch) return;
				this.initialBranch = next;
				this.innerHTML = next ? this.thenHTML : this.elseHTML;
			});
		});
	}
}

export class ArEach extends ArElement {
	static observedAttributes = ["items"];
	private items?: () => unknown[];
	private itemHTML = "";

	connectedCallback(): Promise<void> {
		return this.bindAttr("items", "ar-each", (v) => {
			if (typeof v !== "function" && !Array.isArray(v)) return false;
			this.items = typeof v === "function" ? (v as () => unknown[]) : () => v;
			return true;
		});
	}

	render(): void {
		this.cleanUp?.();
		if (!this.itemHTML) {
			const node = this.querySelector?.(":scope > template") ?? this.children?.[0];
			this.itemHTML = node ? node.innerHTML : this.innerHTML;
		}
		const items = this.items;
		if (!items) return;

		const itemKey = this.getAttribute("item-name") || "__ITEM__";
		const indexKey = this.getAttribute("index-name") || "__INDEX__";

		this.cleanUp = effectScope(() => {
			effect(() => {
				const list = items() ?? [];
				const propRe = new RegExp(`${itemKey}\\.([A-Za-z_$][\\w$]*)`, "g");
				this.innerHTML = list
					.map((item, i) => {
						let html = this.itemHTML.replaceAll(indexKey, String(i));
						if (item && typeof item === "object") {
							const rec = item as Record<string, unknown>;
							html = html.replace(propRe, (_, k) => escapeText(String(rec[k] ?? "")));
						}
						return html.replaceAll(itemKey, escapeText(String(item)));
					})
					.join("");
				for (const el of this.querySelectorAll?.("[checked]") ?? []) {
					if (el.getAttribute("checked") === "false") {
						(el as HTMLInputElement).checked = false;
						el.removeAttribute("checked");
					}
				}
			});
		});
	}
}

const escapeText = (s: string): string =>
	s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export class ArSuspense extends Base {
	static pending = new Map<string, ArSuspense>();

	static resolve(id: string, html: string): boolean {
		const target = ArSuspense.pending.get(id);
		if (!target) return false;
		target.innerHTML = html;
		ArSuspense.pending.delete(id);
		return true;
	}

	connectedCallback(): void {
		const id = this.getAttribute("id");
		if (id) ArSuspense.pending.set(id, this);
	}

	disconnectedCallback(): void {
		const id = this.getAttribute("id");
		if (id && ArSuspense.pending.get(id) === this) ArSuspense.pending.delete(id);
	}
}

export class ArContext extends Base {
	private value: unknown;

	async connectedCallback(): Promise<void> {
		const raw = this.getAttribute("value");
		if (raw != null) this.value = await parseJSON(raw);
	}

	getValue(): unknown {
		return this.value;
	}

	static consume(el: HTMLElement | null, name: string): unknown {
		let cur = el?.parentElement ?? null;
		while (cur) {
			if (cur.tagName?.toLowerCase() === "ar-context" && cur.getAttribute("name") === name) {
				return (cur as ArContext).getValue();
			}
			cur = cur.parentElement;
		}
		return undefined;
	}
}

export function registerElements(
	registry: CustomElementRegistry | undefined = globalThis.customElements,
): void {
	if (!registry) return;
	const defs: Array<[string, unknown]> = [
		["ar-signal", ArSignal],
		["ar-text", ArText],
		["ar-attrs", ArAttrs],
		["ar-when", ArWhen],
		["ar-each", ArEach],
		["ar-suspense", ArSuspense],
		["ar-context", ArContext],
	];
	for (const [tag, elementClass] of defs) {
		if (!registry.get(tag)) registry.define(tag, elementClass as CustomElementConstructor);
	}
}
