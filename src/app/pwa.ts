import { signal } from "@preact/signals";

/** Set when a new version has taken over and a reload would pick it up. */
export const updateReady = signal(false);

export async function registerServiceWorker(): Promise<void> {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) updateReady.value = true;
  });
  try {
    await navigator.serviceWorker.register("./sw.js");
  } catch (e) {
    console.warn("Service worker registration failed", e);
  }
}
