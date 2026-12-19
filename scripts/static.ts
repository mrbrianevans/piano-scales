// Static files that live outside the bundle, shared by the dev server and the build.
import { join, normalize } from "node:path";

const root = join(import.meta.dir, "..");

/** Directories copied verbatim into the build, keyed by their URL prefix. */
export const staticDirs: Record<string, string> = {
  "/icons/": join(root, "public", "icons"),
  // The microphone transcription model, fetched on first use and cached for offline use.
  "/model/": join(root, "node_modules", "@spotify", "basic-pitch", "model"),
};

export async function staticFile(pathname: string): Promise<Response | undefined> {
  for (const [prefix, dir] of Object.entries(staticDirs)) {
    if (!pathname.startsWith(prefix)) continue;
    const rel = normalize(decodeURIComponent(pathname.slice(prefix.length)));
    if (rel.startsWith("..")) return undefined;
    const file = Bun.file(join(dir, rel));
    if (await file.exists()) return new Response(file);
  }
  return undefined;
}
