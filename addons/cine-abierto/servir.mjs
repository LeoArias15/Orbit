// Sirve este Add-on en http://127.0.0.1:7000/manifest.json, para probar la
// instalación por enlace.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 7000);

createServer(async (request, response) => {
  const { pathname } = new URL(request.url, "http://localhost");
  try {
    // Solo rutas simples: así no se puede salir de esta carpeta.
    if (!/^(\/[\w-]+)+\.json$/.test(pathname)) throw new Error("ruta no válida");
    const body = await readFile(new URL(`.${pathname}`, import.meta.url));
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Add-on de prueba: http://127.0.0.1:${port}/manifest.json`);
});
