// Production build: bundles index.html into dist/ and copies static files.
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { staticDirs } from "./static.ts";

const outdir = join(import.meta.dir, "..", "dist");
await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [join(import.meta.dir, "..", "index.html")],
  outdir,
  target: "browser",
  splitting: true,
  minify: true,
  sourcemap: "linked",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});

if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

for (const [prefix, dir] of Object.entries(staticDirs)) {
  await cp(dir, join(outdir, prefix), { recursive: true });
}

for (const output of result.outputs) {
  console.log(
    `${output.path.slice(outdir.length + 1).padEnd(48)} ${(output.size / 1024).toFixed(1)} KB`,
  );
}
