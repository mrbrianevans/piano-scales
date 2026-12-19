// Production build: bundles index.html into dist/, copies static files and
// generates a service worker that precaches everything for offline use.
import { cp, readdir, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { staticDirs } from "./static.ts";

const root = join(import.meta.dir, "..");
const outdir = join(root, "dist");
await rm(outdir, { recursive: true, force: true });

function check(result: Bun.BuildOutput): void {
  if (result.success) return;
  for (const log of result.logs) console.error(log);
  process.exit(1);
}

const app = await Bun.build({
  entrypoints: [join(root, "index.html")],
  outdir,
  target: "browser",
  splitting: true,
  minify: true,
  sourcemap: "linked",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
check(app);

for (const [prefix, dir] of Object.entries(staticDirs)) {
  await cp(dir, join(outdir, prefix), { recursive: true });
}

/** Every file in dist/ the app may need offline, as paths relative to the scope. */
async function precacheList(): Promise<string[]> {
  const files = await readdir(outdir, { recursive: true, withFileTypes: true });
  return files
    .filter((f) => f.isFile() && !f.name.endsWith(".map") && f.name !== "index.html")
    .map((f) => relative(outdir, join(f.parentPath, f.name)).split(sep).join("/"))
    .sort()
    .concat("./");
}

const precache = await precacheList();
const hasher = new Bun.CryptoHasher("sha256");
for (const output of app.outputs) hasher.update(await output.arrayBuffer());
const version = hasher.digest("hex").slice(0, 12);

const sw = await Bun.build({
  entrypoints: [join(root, "src", "sw.ts")],
  outdir,
  target: "browser",
  minify: true,
  naming: "sw.js",
  define: {
    __BUILD_VERSION__: JSON.stringify(version),
    __PRECACHE__: JSON.stringify(precache),
  },
});
check(sw);

for (const output of [...app.outputs, ...sw.outputs]) {
  if (output.path.endsWith(".map")) continue;
  console.log(`${relative(outdir, output.path).padEnd(40)} ${(output.size / 1024).toFixed(1)} KB`);
}
console.log(`Service worker ${version} precaches ${precache.length} files.`);
