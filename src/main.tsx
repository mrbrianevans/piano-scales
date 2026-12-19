import { render } from "preact";
import { App } from "./app/App.tsx";
import { registerServiceWorker } from "./app/pwa.ts";
import { init } from "./app/state.ts";

render(<App />, document.getElementById("app")!);
void registerServiceWorker();
await init();
