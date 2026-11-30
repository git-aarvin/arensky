const KEYWORDS = new Set([
	"await", "break", "case", "catch", "class", "const", "continue", "debugger",
	"default", "delete", "do", "else", "export", "extends", "false", "finally",
	"for", "function", "if", "import", "in", "instanceof", "let", "new", "null",
	"return", "super", "switch", "this", "throw", "true", "try", "typeof",
	"undefined", "var", "void", "while", "with", "yield", "async", "of", "from",
]);

const GLOBALS = new Set([
	"Array", "Boolean", "Date", "Error", "JSON", "Map", "Math", "Number",
	"Object", "Promise", "RegExp", "Set", "String", "Symbol", "console",
	"document", "globalThis", "isFinite", "isNaN", "parseFloat", "parseInt",
	"window", "fetch", "setTimeout", "clearTimeout", "URL", "URLSearchParams",
]);

export interface ArrowAnalysis {
	closures: string[];
	globals: string[];
	locals: string[];
}

export interface CompiledArrow {
	id: string;
	hoisted: string;
	call: string;
	closures: string[];
	globals: string[];
}

export interface TransformResult {
	code: string;
	hoisted: string[];
	fns: Record<string, string>;
}

/** 32-bit FNV-1a base-36 identifier. */
export function hashId(input: string): string {
	let h = 0x811c9dc5;
	for (let i = 0; i < input.length; i++) {
		h = Math.imul(h ^ input.charCodeAt(i), 0x01000193) >>> 0;
	}
	return `_${h.toString(36)}`;
}

function maskStrings(code: string): { masked: string; saved: string[] } {
	const saved: string[] = [];
	let masked = "";
	let i = 0;
	const save = (s: string) => `\u0000S${saved.push(s) - 1}\u0000`;

	while (i < code.length) {
		const ch = code[i];
		if (ch === "'" || ch === '"') {
			const start = i++;
			while (i < code.length && code[i] !== ch) i += code[i] === "\\" ? 2 : 1;
			i++;
			masked += save(code.slice(start, i));
			continue;
		}
		if (ch === "`") {
			let segStart = i++;
			while (i < code.length) {
				if (code[i] === "\\") {
					i += 2;
					continue;
				}
				if (code[i] === "`") {
					i++;
					masked += save(code.slice(segStart, i));
					break;
				}
				if (code[i] === "$" && code[i + 1] === "{") {
					masked += save(code.slice(segStart, i + 2));
					i += 2;
					let depth = 1;
					while (i < code.length && depth > 0) {
						if (code[i] === "{") depth++;
						else if (code[i] === "}") depth--;
						if (depth > 0) masked += code[i];
						i++;
					}
					segStart = i - 1;
					continue;
				}
				i++;
			}
			continue;
		}
		masked += ch;
		i++;
	}

	return { masked, saved };
}

function isInCommentOrString(code: string, target: number): boolean {
	let i = 0;
	while (i < target) {
		const ch = code[i];
		if (ch === "/" && code[i + 1] === "/") {
			const end = code.indexOf("\n", i + 2);
			if (end === -1 || end >= target) return true;
			i = end + 1;
			continue;
		}
		if (ch === "/" && code[i + 1] === "*") {
			const end = code.indexOf("*/", i + 2);
			if (end === -1 || end + 2 > target) return true;
			i = end + 2;
			continue;
		}
		if (ch === "'" || ch === '"' || ch === "`") {
			const q = ch;
			i++;
			while (i < code.length && code[i] !== q) {
				if (q === "`" && code[i] === "$" && code[i + 1] === "{") {
					i += 2;
					if (i > target) return true;
					let depth = 1;
					while (i < code.length && depth > 0) {
						if (code[i] === "{") depth++;
						else if (code[i] === "}") depth--;
						i++;
						if (i > target && depth > 0) break;
					}
					continue;
				}
				i += code[i] === "\\" ? 2 : 1;
			}
			if (i >= target) return true;
			i++;
			continue;
		}
		i++;
	}
	return false;
}

function isInsideTypeDecl(code: string, target: number): boolean {
	const before = code.slice(0, target);
	const ifaceRe = /\binterface\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?(?:\s+extends\s+[^{]+)?\s*\{/g;
	let m: RegExpExecArray | null;
	while ((m = ifaceRe.exec(before)) !== null) {
		let depth = 1;
		let i = m.index + m[0].length;
		while (i < code.length && depth > 0) {
			if (code[i] === "{") depth++;
			else if (code[i] === "}") depth--;
			i++;
		}
		if (target >= m.index + m[0].length && target < i) return true;
	}
	const lastStmt = before.split(/[;\n]/).pop() ?? "";
	if (/^\s*(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?\s*=/.test(lastStmt)) return true;
	return false;
}

export function analyzeArrow(
	params: string[],
	body: string,
	outerLocals: Set<string> = new Set(),
): ArrowAnalysis {
	const paramSet = new Set(params);
	const locals = new Set<string>();
	for (const m of body.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g)) {
		locals.add(m[1]);
	}

	const stripped = body
		.replace(/\/\/[^\n]*/g, " ")
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/(["'`])(?:\\.|(?!\1)[\s\S])*\1/g, " ");

	const closures: string[] = [];
	const globals: string[] = [];
	const seen = new Set<string>();

	for (const m of stripped.matchAll(/(?:(?<!\.)|(?<=\.\.\.))(?<![\w$])([A-Za-z_$][\w$]*)/g)) {
		const name = m[1];
		const after = stripped.slice(m.index! + name.length).trimStart();
		if (after.startsWith(":") && !after.startsWith("::")) continue;
		if (KEYWORDS.has(name) || paramSet.has(name) || locals.has(name) || seen.has(name)) continue;
		seen.add(name);

		if (GLOBALS.has(name) && !outerLocals.has(name)) globals.push(name);
		else closures.push(name);
	}

	return { closures, globals, locals: [...locals] };
}

export function compileArrow(input: {
	params: string[];
	body: string;
	isBlock?: boolean;
	outerLocals?: Set<string>;
}): CompiledArrow {
	const { params, body, isBlock = false, outerLocals = new Set() } = input;
	const { closures, globals } = analyzeArrow(params, body, outerLocals);
	const captured = [...closures, ...globals];

	const { masked, saved } = maskStrings(body);
	let rewritten = masked;
	const renames = new Map<string, string>();
	captured.forEach((n, i) => renames.set(n, `$c${i}`));
	params.forEach((n, i) => renames.set(n, `$p${i}`));
	for (const [orig, next] of renames) {
		rewritten = rewritten.replace(
			new RegExp(`(?:(?<!\\.)|(?<=\\.\\.\\.))(?<![\\w$])${orig}(?![\\w$])`, "g"),
			(match, offset: number, str: string) => {
				const before = str.slice(0, offset).trimEnd();
				const after = str.slice(offset + match.length).trimStart();
				if (after.startsWith(":") && !after.startsWith("::") && (before.endsWith("{") || before.endsWith(","))) {
					return match;
				}
				if ((before.endsWith("{") || before.endsWith(",")) && (after.startsWith(",") || after.startsWith("}"))) {
					return `${match}: ${next}`;
				}
				return next;
			},
		);
	}

	rewritten = rewritten.replace(/\u0000S(\d+)\u0000/g, (_, idx) => saved[Number(idx)]);

	const closureArgs = captured.map((_, i) => `$c${i}`).join(", ");
	const fnArgs = params.map((_, i) => `$p${i}`).join(", ");
	const factory = `(${closureArgs}) => (${fnArgs}) => ${isBlock ? rewritten : `(${rewritten})`}`;
	const id = hashId(factory);
	const capturedList = [...closures, ...globals.map((g) => `globalRef(${JSON.stringify(g)})`)].join(", ");

	return {
		id,
		hoisted: `const ${id} = ${factory};`,
		call: `wrapFn({ fn: ${id}, closure: () => [${capturedList}], id: ${JSON.stringify(id)} })`,
		closures,
		globals,
	};
}

const TS_RETURN_TYPE_RE =
	/^(?:void|boolean|string|number|any|unknown|never|null|undefined|object|symbol|bigint|(?:Promise|Record|Array|ReadonlySignal|Signal)<[\s\S]*>)(?:\[\])?(?:\s*[|&]\s*[\s\S]+)?$/;

/** Rewrite template signal reads and hoist arrow functions into `wrapFn` calls. */
export function transform(source: string, options: { runtimePkg?: string } = {}): TransformResult {
	const runtime = options.runtimePkg ?? "@arensky/server";
	const hoisted: string[] = [];
	const fns: Record<string, string> = {};
	const outerLocals = new Set(
		[...source.matchAll(/\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
	);

	let code = source.replace(/\$\{([A-Za-z_$][\w$]*)\(\)\}/g, "${$1}");
	const headRe = /\(([^()]*)\)\s*=>\s*/g;
	let out = "";
	let last = 0;
	let m: RegExpExecArray | null;

	while ((m = headRe.exec(code)) !== null) {
		if (isInCommentOrString(code, m.index) || isInsideTypeDecl(code, m.index)) continue;

		let i = m.index + m[0].length;
		const isBlock = code[i] === "{";
		let parens = 0;
		let braces = isBlock ? 1 : 0;
		let brackets = 0;
		if (isBlock) i++;

		while (i < code.length) {
			const ch = code[i];
			if (ch === '"' || ch === "'" || ch === "`") {
				const q = ch;
				i++;
				while (i < code.length && code[i] !== q) i += code[i] === "\\" ? 2 : 1;
				i++;
				continue;
			}
			if (ch === "(") parens++;
			else if (ch === ")") {
				if (!isBlock && parens === 0 && braces === 0 && brackets === 0) break;
				parens = Math.max(0, parens - 1);
			} else if (ch === "{") braces++;
			else if (ch === "}") {
				braces--;
				if (isBlock && braces === 0) {
					i++;
					break;
				}
				if (!isBlock && braces < 0) break;
			} else if (ch === "[") brackets++;
			else if (ch === "]") brackets = Math.max(0, brackets - 1);
			else if (!isBlock && parens === 0 && braces === 0 && brackets === 0 && (ch === "," || ch === ";" || ch === "\n")) {
				break;
			}
			i++;
		}

		const body = code.slice(m.index + m[0].length, i).trim();
		if (body.startsWith("html`") || TS_RETURN_TYPE_RE.test(body)) continue;

		const params = m[1].split(",").map((s) => s.split(":")[0].trim()).filter(Boolean);
		const res = compileArrow({ params, body, isBlock, outerLocals });
		if (!fns[res.id]) {
			fns[res.id] = res.hoisted;
			hoisted.push(res.hoisted);
		}
		out += code.slice(last, m.index) + res.call;
		last = i;
		headRe.lastIndex = i;
	}
	code = out + code.slice(last);

	const header =
		hoisted.length > 0 && !source.includes("wrapFn")
			? `import { wrapFn, globalRef } from ${JSON.stringify(runtime)};\n`
			: "";
	const hoistedBlock = hoisted.length ? `${hoisted.join("\n")}\n\n` : "";

	return { code: `${header}${hoistedBlock}${code}`, hoisted, fns };
}
