import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";

const types = { ".html": "text/html; charset=utf-8", ".wasm": "application/wasm",
  ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css",
  ".otf": "font/otf", ".json": "application/json", ".ttf": "font/ttf" };
export function siteServer(directory) {
  const site = resolve(directory);
  return createServer(async (request, response) => {
    const url = new URL(request.url, "http://localhost");
    const file = resolve(site, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
    try {
      if (!file.startsWith(site + sep)) throw Error("Outside site");
      const bytes = await readFile(file);
      response.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" });
      response.end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
}
