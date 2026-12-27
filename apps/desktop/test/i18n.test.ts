import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { plural, setLocale, t, translateError } from "../src/lib/i18n";
import { en } from "../src/lib/i18n/en";
import { pt } from "../src/lib/i18n/pt";

const root = join(import.meta.dirname, "../../..");
const slots = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

/** Los mensajes que Rust o Kotlin pueden enseñar: están entre comillas y acaban en punto. */
function nativeMessages(folder: string): string[] {
  return readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(rs|kt)$/.test(file))
    .flatMap((file) => {
      const code = readFileSync(join(root, folder, file), "utf8").split("#[cfg(test)]")[0]!;
      return [...code.matchAll(/"([A-ZÁÉÍÓÚ¿][^"\n]* [^"\n]*\.)"/g)].map((found) => found[1]!);
    })
    .map((text) => {
      // `{}` de Rust y `$x` de Kotlin son huecos: se comparan por la posición.
      let slot = 0;
      return text.replace(/\{\w*\}|\$\w+|\$\{[^}]*\}/g, () => `{${slot++}}`);
    });
}

const unnamed = (text: string) => {
  let slot = 0;
  return text.replace(/\{\w+\}/g, () => `{${slot++}}`);
};

describe("traducciones", () => {
  beforeAll(() => {
    vi.stubGlobal("document", { documentElement: {} });
    vi.spyOn(console, "error").mockImplementation(() => {});
    setLocale("en");
  });

  it("conservan los huecos de cada texto", () => {
    for (const [message, text] of [...Object.entries(en), ...Object.entries(pt)]) {
      expect(slots(text), message).toEqual(slots(message));
    }
  });

  it("incluyen todos los errores que escriben Rust y Kotlin", () => {
    const known = new Set(Object.keys(en).map(unnamed));
    const rust = [...nativeMessages("apps/desktop/src-tauri/src"), ...nativeMessages("crates")];
    const kotlin = nativeMessages("apps/tv/app/src/main");
    expect(rust.length).toBeGreaterThan(30);
    expect(kotlin.length).toBeGreaterThan(20);
    expect([...rust, ...kotlin].filter((text) => !known.has(text))).toEqual([]);
  });

  it("traducen un texto, un plural y un error ya rellenado", () => {
    expect(t("Ver en {platform}", { platform: "Netflix" })).toBe("Watch on Netflix");
    expect(plural(1, "{count} resultado", "{count} resultados")).toBe("1 result");
    expect(translateError("TMDB respondió con un error (500).")).toBe(
      "TMDB responded with an error (500).",
    );
    expect(translateError("loading failed")).toBe("loading failed");
  });
});
