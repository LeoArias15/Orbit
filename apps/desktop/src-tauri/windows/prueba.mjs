// Prueba Orbit ya instalado en Windows: instala un Add-on desde la interfaz, abre una
// película y comprueba que el video se ve debajo de los controles.
//
//   node prueba.mjs ruta\de\orbit.exe ruta\del\instalador.exe carpeta-de-capturas
//
// Necesita ffmpeg y una sesión con pantalla. Borra los datos de Orbit: es para máquinas
// de prueba, no para la computadora de nadie.
import { execFileSync, spawn } from "node:child_process";
import { createReadStream, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createSecureServer } from "node:https";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const [program, installer, shots] = process.argv.slice(2);
if (!process.env.CI) throw new Error("Solo para máquinas de prueba.");
mkdirSync(shots, { recursive: true });

const data = join(process.env.APPDATA, "io.github.leoarias15.orbit");
rmSync(data, { recursive: true, force: true });
mkdirSync(data, { recursive: true });
writeFileSync(join(data, "settings.json"), JSON.stringify({ locale: "es", language: "es" }));

const video = join(shots, "video.mkv");
execFileSync("ffmpeg", [
  ..."-y -loglevel error -f lavfi -i testsrc2=size=1280x720:rate=30".split(" "),
  ..."-f lavfi -i sine=440 -t 90 -c:v libx264 -preset ultrafast -pix_fmt yuv420p".split(" "),
  ..."-c:a aac".split(" "),
  video,
]);

const port = 7300;
const base = `http://127.0.0.1:${port}`;
const film = { id: "prueba-1", type: "movie", name: "Película de prueba" };
const answers = {
  "/manifest.json": {
    id: "orbit.prueba",
    version: "1.0.0",
    name: "Prueba",
    description: "Una película hecha con ffmpeg.",
    types: ["movie"],
    resources: ["catalog", "meta", "stream"],
    catalogs: [{ type: "movie", id: "prueba", name: "Pruebas" }],
  },
  "/catalog/movie/prueba.json": { metas: [film] },
  "/meta/movie/prueba-1.json": { meta: film },
  "/stream/movie/prueba-1.json": { streams: [{ url: `${base}/video.mkv`, name: "720p" }] },
};
createServer((request, response) => {
  if (request.url === "/video.mkv") {
    const { size } = statSync(video);
    const [, from = "0", to] = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? "") ?? [];
    const end = to ? Number(to) : size - 1;
    response.writeHead(206, {
      "Content-Type": "video/x-matroska",
      "Accept-Ranges": "bytes",
      "Content-Length": end - Number(from) + 1,
      "Content-Range": `bytes ${from}-${end}/${size}`,
    });
    if (request.method === "HEAD") return response.end();
    return createReadStream(video, { start: Number(from), end })
      .on("error", () => response.destroy())
      .pipe(response);
  }
  const answer = answers[request.url];
  response.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" });
  response.end(JSON.stringify(answer ?? {}));
}).listen(port, "127.0.0.1");

// El mismo video con un certificado que no firma nadie.
const secure = port + 1;
const [key, cert] = [join(data, "falso.key"), join(data, "falso.pem")];
execFileSync("openssl", [
  ..."req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost".split(" "),
  ..."-addext subjectAltName=DNS:localhost".split(" "),
  ...["-keyout", key, "-out", cert],
], { stdio: "ignore", env: { ...process.env, MSYS_NO_PATHCONV: "1", MSYS2_ARG_CONV_EXCL: "*" } });
createSecureServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_, response) => {
  createReadStream(video).on("error", () => response.destroy()).pipe(response);
}).listen(secure, "127.0.0.1");

// Con permisos de administrador, como en GitHub, WebView2 no hace caso a la variable de
// entorno para esto: solo a la política del sistema.
execFileSync("reg", [
  ...["add", String.raw`HKLM\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments`],
  ...["/v", "orbit.exe", "/t", "REG_SZ", "/d", "--remote-debugging-port=9222", "/f"],
]);
const app = spawn(program, [], {
  env: { ...process.env, RUST_LOG: "info" },
  stdio: ["ignore", "inherit", "pipe"],
});
let log = "";
app.stderr.on("data", (text) => {
  log += text;
  process.stderr.write(text);
});
let closed = false;
app.on("exit", (code) => {
  closed = true;
  console.log(`Orbit terminó con el código ${code}`);
});

async function until(what, attempt, seconds = 30) {
  const deadline = Date.now() + seconds * 1000;
  let last;
  while (Date.now() < deadline) {
    if (closed) throw new Error(`Orbit se cerró antes de: ${what}`);
    try {
      const value = await attempt();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(250);
  }
  throw new Error(`No pasó a tiempo: ${what}. ${last ?? ""}`);
}

let socket;
let next = 0;
const waiting = new Map();
/** Ejecuta código en la interfaz y devuelve su resultado. */
async function run(expression) {
  const id = ++next;
  const answer = new Promise((resolve) => waiting.set(id, resolve));
  const params = { expression, awaitPromise: true, returnByValue: true, userGesture: true };
  socket.send(JSON.stringify({ id, method: "Runtime.evaluate", params }));
  const { result, exceptionDetails } = await answer;
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description ?? result?.value ?? exceptionDetails.text);
  }
  return result.value;
}
const click = (selector, text = "") =>
  until(`pulsar ${selector} ${text}`, () =>
    run(`(() => {
      const found = [...document.querySelectorAll(${JSON.stringify(selector)})]
        .find((it) => !it.disabled && it.textContent.includes(${JSON.stringify(text)}));
      found?.click();
      return Boolean(found);
    })()`),
  );

/** Guarda lo que se ve de verdad en la pantalla y devuelve cuánto color tiene. */
function capture(name) {
  const file = join(shots, `${name}.jpg`);
  const script = `
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $full = New-Object System.Drawing.Bitmap $screen.Width, $screen.Height
    [System.Drawing.Graphics]::FromImage($full).CopyFromScreen(0, 0, 0, 0, $full.Size)
    $small = New-Object System.Drawing.Bitmap $full, 960, ([int](960 * $screen.Height / $screen.Width))
    $small.Save('${file}', [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $vivid = 0; $total = 0
    for ($x = 200; $x -lt 760; $x += 10) { for ($y = 150; $y -lt $small.Height - 250; $y += 10) {
      $total++; if ($small.GetPixel($x, $y).GetSaturation() -gt 0.5 -and $small.GetPixel($x, $y).GetBrightness() -gt 0.3) { $vivid++ }
    } }
    [int](100 * $vivid / $total)`;
  const color = Number(execFileSync("powershell", ["-NoProfile", "-Command", script]));
  console.log(`${name}: ${color} % de color`);
  if (process.env.ORBIT_PRINT_SHOTS) {
    const image = execFileSync("base64", ["-w0", file], { encoding: "utf8" });
    for (let at = 0; at < image.length; at += 4000) {
      console.log(`IMG ${name} ${image.slice(at, at + 4000)}`);
    }
  }
  return color;
}
const check = (fact, what) => {
  if (!fact) throw new Error(`Falló: ${what}`);
  console.log(`Bien: ${what}`);
};

try {
  const page = await until("abrir la ventana", async () => {
    const pages = await (await fetch("http://127.0.0.1:9222/json")).json();
    return pages.find(({ type }) => type === "page");
  }, 60);
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  socket.onmessage = ({ data: text }) => {
    const { id, result } = JSON.parse(text);
    waiting.get(id)?.(result);
  };

  await until("mostrar la interfaz", () => run(`Boolean(document.querySelector("nav"))`));
  await sleep(3000);
  capture("inicio");

  await click("nav button", "Add-ons");
  await until("mostrar el campo", () => run(`Boolean(document.querySelector(".link-field input"))`));
  await run(`(() => {
    const field = document.querySelector(".link-field input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${base}/manifest.json");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await click(".link-field button");
  await click(".panel button.primary");
  await until("instalar el Add-on", () =>
    run(`[...document.querySelectorAll(".addons li")].some((it) => it.textContent.includes("Prueba"))`),
  );
  capture("addons");

  // Lo que llega del reproductor.
  await run(`(() => {
    window.seen = {};
    const listener = window.__TAURI_INTERNALS__.transformCallback(({ payload }) => {
      if (payload.type === "state") window.seen.state = payload.state;
      else window.seen.end = payload;
    });
    return window.__TAURI_INTERNALS__.invoke("plugin:event|listen", {
      event: "player", target: { kind: "Any" }, handler: listener,
    });
  })()`);

  await click("nav button", "Inicio");
  await click("button", film.name);
  await click("button", "Ver ahora");
  const playing = (after) =>
    until(`reproducir más allá de ${after} s`, () =>
      run(`window.seen.state?.status === "ready" && window.seen.state.position > ${after}`),
    );
  await playing(3);
  // Mover el ratón enseña los controles.
  await run(`document.querySelector("main, #root").dispatchEvent(new PointerEvent("pointermove", { bubbles: true }))`);
  await sleep(500);
  const color = capture("video");
  check(color > 40, "el video se ve debajo de la interfaz");
  check(await run(`Boolean(document.querySelector('[aria-label="Pausar"]'))`), "hay controles");

  const controls = execFileSync("powershell", ["-NoProfile", "-File", join(import.meta.dirname, "controles.ps1")], {
    encoding: "utf8",
  });
  console.log(controls);
  check(controls.includes(film.name), "Windows enseña el título en sus controles");
  await until("pausar desde Windows", () => run("window.seen.state.paused"));
  check(true, "los controles de Windows pausan el video");
  await click('[aria-label="Reproducir"]');

  await click('[aria-label="Pantalla completa"]');
  await sleep(2500);
  check(capture("pantalla-completa") > 40, "el video se ve a pantalla completa");
  await click('[aria-label="Pantalla completa"], [aria-label="Salir de pantalla completa"]');
  await sleep(1000);

  // Otra vez Orbit: se queda la ventana que ya está abierta.
  execFileSync(program, [], { timeout: 15_000 });
  check(!closed, "abrir Orbit otra vez no abre otra ventana");

  await click('[aria-label="Volver"]');
  await sleep(1500);
  check(capture("al-volver") < 40, "el video desaparece al salir");

  const device = await run(`window.__TAURI_INTERNALS__.invoke("device_info")`);
  console.log(JSON.stringify(device));
  check(device.screen.width > 0, "reconoce la pantalla");

  // Por https y con el certificado comprobado, como las fuentes reales.
  await run(`window.seen = {}; window.__TAURI_INTERNALS__.invoke("player_load", {
    url: "https://archive.org/download/Sintel/sintel-2048-stereo.mp4",
    headers: {}, start: 30, languages: [], subtitleLanguages: [],
  })`);
  await until("reproducir por https", async () => {
    const { state, end } = await run("window.seen");
    if (end) throw new Error(JSON.stringify(end));
    return state?.status === "ready" && state.position > 31;
  }, 60);
  check(true, "reproduce por https");
  await run(`window.__TAURI_INTERNALS__.invoke("player_load", {
    url: "https://localhost:${secure}/video.mkv", headers: {}, start: 0, languages: [], subtitleLanguages: [],
  })`);
  await until("rechazar un certificado falso", () => run(`window.seen.end?.type === "failed"`));
  check(/certificate/i.test(log), "rechaza un certificado falso");

  const task = execFileSync("schtasks", ["/Query", "/TN", "Orbit avisos", "/FO", "LIST"], { encoding: "utf8" });
  check(task.includes("Orbit avisos"), "los avisos quedan programados");

  // Como al actualizar: el instalador cierra Orbit, lo sustituye y lo vuelve a abrir.
  spawn(installer, ["/P", "/R", "/UPDATE"], { detached: true, stdio: "ignore" }).unref();
  for (let i = 0; i < 120 && !closed; i++) await sleep(500);
  check(closed, "el instalador cierra Orbit");
  const running = () => execFileSync("tasklist", ["/FI", "IMAGENAME eq orbit.exe", "/NH"], { encoding: "utf8" });
  closed = false;
  await until("abrir Orbit después de actualizar", () => running().includes("orbit.exe"), 60);
  check(true, "al actualizar se vuelve a abrir");
  await sleep(4000);
  capture("actualizado");
  execFileSync("taskkill", ["/F", "/IM", "orbit.exe"]);

  // Un episodio nuevo con Orbit cerrado.
  const day = 24 * 60 * 60 * 1000;
  const released = new Date(Date.now() - day).toISOString();
  answers["/meta/series/serie-1.json"] = {
    meta: { id: "serie-1", videos: [{ id: "serie-1:1:2", season: 1, episode: 2, released }] },
  };
  const since = new Date(Date.now() - 2 * day).toISOString();
  const show = { key: "serie-1", name: "Serie de prueba", urls: [`${base}/meta/series/serie-1.json`], since, seen: [] };
  writeFileSync(join(data, "followed.json"), JSON.stringify([show]));
  writeFileSync(join(data, "settings.json"), JSON.stringify({ locale: "es" }));
  const notices = spawn(program, ["--avisos"], { env: { ...process.env, RUST_LOG: "info" }, stdio: ["ignore", "inherit", "inherit"] });
  await sleep(4000);
  capture("aviso");
  const shown = execFileSync("powershell", ["-NoProfile", "-Command", `
    $manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $manager::History.GetHistory("io.github.leoarias15.orbit") | ForEach-Object { $_.Content.GetXml() }`], { encoding: "utf8" });
  console.log(`En el centro de notificaciones: ${shown}`);
  check(shown.includes(show.name), "avisa de un episodio nuevo con Orbit cerrado");
  // La ventanita dura unos 5 segundos; después se puede pulsar en el centro.
  await sleep(8000);
  check(notices.exitCode === null, "sigue esperando el clic");
  notices.kill();
} catch (error) {
  console.error(error);
  capture("error");
  process.exitCode = 1;
}
app.kill();
await sleep(1000);
process.exit();
