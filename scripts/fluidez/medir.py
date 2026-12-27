#!/usr/bin/env python3
"""Mide si Orbit va fluido en esta computadora.

    python3 scripts/fluidez/medir.py [--orbit /usr/bin/orbit] [--nombre antes]

Abre Orbit con una biblioteca de prueba en una carpeta temporal, lo recorre solo
durante un minuto y escribe una tabla. No toca la biblioteca ni los ajustes de
verdad, y no enciende P2P. Necesita gcc y Python 3.
"""

import argparse
import http.server
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
CINEMETA = "https://v3-cinemeta.strem.io/manifest.json"
VIDEO = "https://archive.org/download/Sintel/sintel-2048-stereo.mp4"
# Para llenar «Seguir viendo». Solo el primero se reproduce.
STARTED = ["tt1727587", "tt0017136", "tt0013442", "tt0063350", "tt0017925", "tt1254207"]
TICKS = os.sysconf("SC_CLK_TCK")
LIMIT = 180


def video_addon(video):
    """Add-on con una sola fuente, para que el video no dependa de otros."""
    manifest = {
        "id": "prueba.fluidez", "name": "Prueba", "version": "1.0.0", "types": ["movie"],
        "resources": [{"name": "stream", "types": ["movie"], "idPrefixes": ["tt"]}],
        "catalogs": [],
    }

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            stream = {"name": "1080p", "title": "Sintel 1080p", "url": video}
            streams = [stream] if STARTED[0] in self.path else []
            body = json.dumps(manifest if "manifest" in self.path else {"streams": streams})
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *_):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return {"manifestUrl": f"http://127.0.0.1:{server.server_port}/manifest.json",
            "manifest": manifest}


def read_json(url):
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def with_objects(manifest):
    """Orbit guarda los recursos siempre en su forma larga."""
    plain = {"types": manifest["types"], "idPrefixes": manifest.get("idPrefixes")}
    manifest["resources"] = [
        {key: value for key, value in {"name": it, **plain}.items() if value}
        if isinstance(it, str) else it
        for it in manifest["resources"]
    ]
    return manifest


def sample_data(video):
    entries = {}
    for index, id in enumerate(STARTED):
        images = "https://images.metahub.space"
        entries[f"movie {id}"] = {
            "title": {"id": id, "type": "movie", "name": f"Título {index + 1}",
                      "poster": f"{images}/poster/medium/{id}/img",
                      "background": f"{images}/background/medium/{id}/img"},
            "viewings": [{"videoId": id, "position": 200 + index, "duration": 888,
                          "finished": False, "at": f"2026-12-{20 - index}T03:00:00.000Z"}],
        }
    addons = [{"manifestUrl": CINEMETA, "manifest": with_objects(read_json(CINEMETA))},
              video_addon(video)]
    return {"addons": addons, "lib": {"version": 1, "entries": entries, "lists": []}}


def tree(root):
    """Procesos de Orbit, con los de WebKit."""
    parents = {}
    for name in os.listdir("/proc"):
        if name.isdigit():
            try:
                stat = Path(f"/proc/{name}/stat").read_text()
                parents[int(name)] = int(stat.rsplit(")", 1)[1].split()[1])
            except OSError:
                pass
    found = {root}
    while True:
        more = {pid for pid, parent in parents.items() if parent in found} - found
        if not more:
            return found
        found |= more


def usage(root):
    """Segundos de procesador por hilo y de tarjeta gráfica (Intel y AMD)."""
    threads, engines = {}, {}
    for pid in tree(root):
        try:
            for task in os.listdir(f"/proc/{pid}/task"):
                stat = Path(f"/proc/{pid}/task/{task}/stat").read_text()
                name = stat[stat.index("(") + 1:stat.rindex(")")]
                if name.startswith("llvmpipe"):
                    name = "sin tarjeta"
                fields = stat.rsplit(")", 1)[1].split()
                if task == str(pid):
                    name = "ventana" if pid == root else "página" if name.startswith("WebKitWeb") else name
                seconds = (int(fields[11]) + int(fields[12])) / TICKS
                threads[name] = threads.get(name, 0) + seconds
            for file in os.listdir(f"/proc/{pid}/fdinfo"):
                lines = Path(f"/proc/{pid}/fdinfo/{file}").read_text().splitlines()
                info = dict(line.split(":", 1) for line in lines if ":" in line)
                client = info.get("drm-client-id")
                for key, value in info.items():
                    if client and key.startswith("drm-engine-") and value.endswith("ns"):
                        name = key.removeprefix("drm-engine-")
                        engines[(client, name)] = int(value.split()[0]) / 1e9
        except OSError:
            pass
    total = {}
    for (_, name), seconds in engines.items():
        total[name] = total.get(name, 0) + seconds
    return threads, total


def percent(after, before, seconds):
    used = {name: (value - before.get(name, 0)) / seconds * 100 for name, value in after.items()}
    return {name: value for name, value in used.items() if value >= 1}


def main():
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--orbit", default="/usr/bin/orbit")
    options.add_argument("--nombre", default="")
    options.add_argument("--video", default=VIDEO)
    options.add_argument("--datos", help="dirección que da los datos de prueba, sin internet")
    options.add_argument("--json", help="archivo donde guardar también los números")
    options.add_argument("--corto", action="store_true", help="solo el recorrido por las listas")
    options.add_argument("--estilo", action="append", metavar="NOMBRE=CSS",
                         help="mide también con este CSS añadido; se puede repetir")
    options.add_argument("--vueltas", type=int, default=1)
    args = options.parse_args()

    styles = [(args.nombre, "")] + [tuple(it.split("=", 1)) for it in args.estilo or []]
    results = [{"nombre": name, "vuelta": turn, "tramos": measure(args, name, css)}
               for turn in range(args.vueltas) for name, css in styles]
    if args.json:
        Path(args.json).write_text(json.dumps(results, indent=1))


def measure(args, name, css):
    folder = Path(tempfile.mkdtemp(prefix="orbit-fluidez-"))
    library = folder / "inyectar.so"
    subprocess.run(["gcc", "-shared", "-fPIC", "-O1", "-o", library, HERE / "inyectar.c", "-ldl"],
                   check=True)
    data = read_json(args.datos) if args.datos else sample_data(args.video)
    profile = folder / "data" / "io.github.leoarias15.orbit"
    profile.mkdir(parents=True)
    settings = {"language": "es", "country": "MX", "notifyEpisodes": False, "notifyUpdates": False}
    for file, content in [("addons.json", {"addons": data["addons"]}),
                          ("library.json", data["lib"]), ("settings.json", settings)]:
        (profile / file).write_text(json.dumps(content))
    walk = folder / "recorrido.js"
    wanted = json.dumps({"style": css, "short": args.corto})
    walk.write_text(f"globalThis.ORBIT_PRUEBA = {wanted};\n{(HERE / 'recorrido.js').read_text()}")
    environment = {
        **os.environ,
        "LD_PRELOAD": str(library), "ORBIT_RECORRIDO": str(walk),
        "XDG_DATA_HOME": str(folder / "data"), "XDG_CACHE_HOME": str(folder / "cache"),
        "XDG_CONFIG_HOME": str(folder / "config"),
    }
    orbit = subprocess.Popen([args.orbit], env=environment, stdout=subprocess.PIPE,
                             stderr=subprocess.DEVNULL, text=True, start_new_session=True)
    stop = threading.Timer(LIMIT, lambda: os.killpg(orbit.pid, signal.SIGKILL))
    stop.start()
    results, before, video = [], None, {}
    try:
        for line in orbit.stdout:
            kind, _, text = line.partition(" ")
            if kind == "VIDEO":
                video = json.loads(text)
            if kind != "TRAMO":
                continue
            message = json.loads(text)
            if message["event"] == "start":
                before = (time.monotonic(), *usage(orbit.pid))
            elif message["event"] == "end":
                start, threads, engines = before
                now_threads, now_engines = usage(orbit.pid)
                seconds = time.monotonic() - start
                message["cpu"] = percent(now_threads, threads, seconds)
                message["gpu"] = percent(now_engines, engines, seconds)
                if video["imagenes"]:
                    message["video"] = {**video, "por_segundo": video["imagenes"] / seconds}
                results.append(message)
                show(name, message)
            elif message["event"] == "error":
                print("Error:", message["error"], file=sys.stderr)
            else:
                break
    finally:
        stop.cancel()
        try:
            os.killpg(orbit.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        orbit.wait()
        time.sleep(1)
        shutil.rmtree(folder, ignore_errors=True)
    return results


def show(label, result):
    def top(values):
        ordered = sorted(values.items(), key=lambda it: -it[1])[:5]
        return " ".join(f"{name}={value:.0f}" for name, value in ordered) or "-"

    print(f"{label:7} {result['name']:20} {result['fps']:5.1f} cuadros/s  lentos {result['slow']:3} "
          f"p95 {result['p95']:4.0f} ms  peor {result['max']:5.0f} ms  "
          f"cpu {sum(result['cpu'].values()):4.0f} % [{top(result['cpu'])}]  "
          f"gráfica % [{top(result['gpu'])}]", flush=True)
    if "video" in result:
        print(f"{'':8}video {json.dumps(result['video'])}", flush=True)
    if result.get("error"):
        print(f"{'':8}{result['error']}", flush=True)


if __name__ == "__main__":
    main()
