import "@fontsource-variable/figtree";
import "@fontsource-variable/outfit";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadLocale } from "./lib/i18n";
import "./styles.css";

void loadLocale().then(() => createRoot(document.getElementById("root")!).render(<App />));
