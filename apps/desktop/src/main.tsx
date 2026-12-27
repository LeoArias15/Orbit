import "@fontsource-variable/figtree";
import "@fontsource-variable/outfit";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadLocale } from "./lib/i18n";
import { loadPlayback } from "./lib/playback";
import "./styles.css";

void Promise.all([loadLocale(), loadPlayback()]).then(() =>
  createRoot(document.getElementById("root")!).render(<App />),
);
