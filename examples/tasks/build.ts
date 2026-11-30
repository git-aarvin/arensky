import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "@arensky/compiler";

const dir = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(dir, "src");
const distDir = path.join(dir, "dist");

export function buildTasks(): string {
	fs.mkdirSync(distDir, { recursive: true });
	let totalFns = 0;
	for (const file of fs.readdirSync(srcDir)) {
		if (!file.endsWith(".ts")) continue;
		const { code, hoisted } = transform(fs.readFileSync(path.join(srcDir, file), "utf8"));
		fs.writeFileSync(path.join(distDir, file), code, "utf8");
		totalFns += hoisted.length;
	}
	return `Built ${distDir} (${totalFns} fns)`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	console.log(buildTasks());
}
