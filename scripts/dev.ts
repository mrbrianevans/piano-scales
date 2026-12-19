// Development server: bundles index.html on the fly with hot reloading.
import index from "../index.html";
import { staticFile } from "./static.ts";

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  development: { hmr: true, console: true },
  routes: { "/": index },
  async fetch(req) {
    return (
      (await staticFile(new URL(req.url).pathname)) ?? new Response("Not found", { status: 404 })
    );
  },
});

console.log(`Piano Scales dev server: ${server.url}`);
