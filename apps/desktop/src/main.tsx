import "@fontsource-variable/figtree";
import "@fontsource-variable/outfit";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadCalm } from "./lib/calm";
import { loadLocale } from "./lib/i18n";
import { loadNotices } from "./lib/notices";
import { loadPlayback } from "./lib/playback";
import "./styles.css";

void Promise.all([loadLocale(), loadPlayback(), loadNotices(), loadCalm()]).then(() =>
  createRoot(document.getElementById("root")!).render(<App />),
);
