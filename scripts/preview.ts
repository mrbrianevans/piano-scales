// Serves the production build from dist/, as static hosting would.
import { join, normalize } from "node:path";

const dist = join(import.meta.dir, "..", "dist");

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4173),
  async fetch(req) {
    let path = normalize(decodeURIComponent(new URL(req.url).pathname));
    if (path.endsWith("/") || path.endsWith("\\")) path += "index.html";
    const file = Bun.file(join(dist, path));
    return (await file.exists()) ? new Response(file) : new Response("Not found", { status: 404 });
  },
});

console.log(`Previewing dist/ at ${server.url}`);
