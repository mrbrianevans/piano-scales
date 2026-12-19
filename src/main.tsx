import { render } from "preact";
import { App } from "./app/App.tsx";
import { init } from "./app/state.ts";

render(<App />, document.getElementById("app")!);
await init();
