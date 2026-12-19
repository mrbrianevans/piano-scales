import iconUrl from "../../public/icons/icon.svg";
import { History } from "./History.tsx";
import { Practise } from "./Practise.tsx";
import { updateReady } from "./pwa.ts";
import { SettingsView } from "./SettingsView.tsx";
import { ready, type View, view } from "./state.ts";

const TABS: { id: View; label: string }[] = [
  { id: "practise", label: "Practise" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" },
];

export function App() {
  return (
    <>
      <header class="topbar">
        <h1 class="brand">
          <img src={iconUrl} alt="" width={28} height={28} />
          Piano Scales
        </h1>
        <nav class="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              class="tab"
              aria-current={view.value === t.id ? "page" : undefined}
              onClick={() => (view.value = t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>
      {updateReady.value && (
        <div class="banner" role="status">
          A new version is ready.
          <button type="button" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      )}
      <main class="content">
        {!ready.value ? (
          <p class="loading">Loading…</p>
        ) : view.value === "practise" ? (
          <Practise />
        ) : view.value === "history" ? (
          <History />
        ) : (
          <SettingsView />
        )}
      </main>
    </>
  );
}
