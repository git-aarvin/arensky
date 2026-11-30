import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { html, renderToStream } from "@arensky/server";
import { App } from "./dist/App.ts";

const dir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(dir, "../..");
const MIME: Record<string, string> = {
	".ts": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
};

const rawHtml = String.raw;

const CLIENT_BOOT = rawHtml`<script type="module">
const sync = async () => {
	const store = window.arensky?.signals;
	if (!store) return;
	const [items, filter] = await Promise.all([store.awaitGet("0-0"), store.awaitGet("0-1")]);
	try {
		const saved = JSON.parse(localStorage.getItem("tasks-arensky") || "[]");
		if (Array.isArray(saved) && saved.length) items(saved);
	} catch {}
	const applyHash = () => {
		const h = location.hash;
		filter(h === "#/active" ? "active" : h === "#/completed" ? "completed" : "all");
	};
	applyHash();
	addEventListener("hashchange", applyHash);
};
sync();
</script>`;

function serveFile(res: http.ServerResponse, full: string): void {
	if (!full.startsWith(rootDir) || !fs.existsSync(full)) {
		res.writeHead(404).end("Not Found");
		return;
	}
	res.writeHead(200, { "Content-Type": MIME[path.extname(full)] || "application/octet-stream" });
	fs.createReadStream(full).pipe(res);
}

export function createServer(): http.Server {
	return http.createServer(async (req, res) => {
		const url = new URL(req.url ?? "/", "http://localhost");
		if (url.pathname === "/style.css") return serveFile(res, path.join(dir, "src/style.css"));
		if (url.pathname.startsWith("/packages/")) return serveFile(res, path.join(rootDir, url.pathname.slice(1)));

		if (url.pathname === "/") {
			res.writeHead(200, {
				"Content-Type": "text/html; charset=utf-8",
				"Transfer-Encoding": "chunked",
			});
			const importMap = rawHtml`<script type="importmap">{"imports":{"@arensky/signals":"/packages/signals/src/index.ts","@arensky/runtime":"/packages/runtime/src/index.ts"}}</script>`;
			res.write(rawHtml`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Arensky • Tasks</title><link rel="stylesheet" href="/style.css">${importMap}<script type="module" src="/packages/runtime/src/index.ts"></script></head><body>`);

			for await (const chunk of renderToStream(html`<${App} />`)) {
				res.write(chunk);
			}

			for await (const chunk of renderToStream(html`<footer class="info"><p>Double-click to edit a task</p></footer>`)) {
				res.write(chunk);
			}
			res.end(rawHtml`${CLIENT_BOOT}</body></html>`);
			return;
		}
		res.writeHead(404).end("Not Found");
	});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const port = Number(process.env.PORT || 3000);
	createServer().listen(port, () => {
		console.log(`http://localhost:${port}/`);
	});
}
