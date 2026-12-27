# Orbit

**Everything connected.** Un Stremio nuevo y con más funciones: buscas algo, Orbit pregunta a los Add-ons que instalaste y lo ves ahí mismo.

Está en la fase 3. Ya instala Add-ons con formato de Stremio, busca en todos a la vez, elige la fuente que más le conviene a tu computadora y la reproduce si es de enlace directo. También recuerda por dónde ibas, tus calificaciones y tus listas. Antes de ofrecer una fuente comprueba que abra, y si falla sigue con otra. Si lo activas, también reproduce por P2P películas con autor y licencia comprobados: ver [docs/P2P.md](docs/P2P.md).

Qué funciona hoy y qué no está en [docs/ESTADO.md](docs/ESTADO.md); el plan completo, en [docs/ESPECIFICACION.md](docs/ESPECIFICACION.md). Lo que Orbit usa de otros proyectos, en [docs/CREDITOS.md](docs/CREDITOS.md).

Por ahora funciona solo en Ubuntu.

## Instalar

```bash
sudo apt install ./Orbit_0.9.0_amd64.deb
```

Desde la 0.9.0, Orbit avisa cuando hay una versión nueva y la instala desde la propia app.

Para probarlo, abre Orbit, entra en Add-ons y elige «Usa el Add-on de prueba».

## Teclas del reproductor

| Tecla | Acción |
| --- | --- |
| Espacio o K | Pausar y seguir |
| ← → | Retroceder o avanzar 10 segundos |
| ↑ ↓ | Volumen |
| M | Silenciar |
| F o doble clic | Pantalla completa |
| Esc | Salir de pantalla completa o volver |

En las demás pantallas, las flechas mueven la selección, Intro abre y Esc vuelve.

## Desarrollo

Hacen falta Node 22 o posterior, pnpm, Rust estable y estos paquetes:

```bash
sudo apt install build-essential pkg-config ffmpeg libmpv-dev libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev
```

| Orden | Qué hace |
| --- | --- |
| `pnpm install` | Instala las dependencias |
| `pnpm dev` | Abre Orbit en modo de desarrollo |
| `pnpm build` | Crea el instalador en `target/release/bundle/deb/` |
| `pnpm typecheck && pnpm test` | Comprueba la parte de TypeScript |
| `cargo test --workspace` | Comprueba la parte de Rust, con videos reales creados por ffmpeg |
| `pnpm addon:prueba` | Sirve el Add-on de prueba en `http://127.0.0.1:7000/manifest.json` |

Las plataformas necesitan una clave de TMDB al compilar: `TMDB_API_KEY=… pnpm build`. Sin ella, Orbit funciona igual y no las muestra. En GitHub está guardada como secreto del repositorio; nunca va en el código.

Con `RUST_LOG=debug orbit` se ve todo lo que cuenta el reproductor.

| Carpeta | Contenido |
| --- | --- |
| `apps/desktop` | Interfaz (React) y aplicación de escritorio (`src-tauri`) |
| `crates/orbit-player` | Motor de reproducción en Rust |
| `crates/orbit-p2p` | Módulo P2P y su catálogo de obras comprobadas |
| `packages/addons` | Formato de Add-ons de Stremio y elección de la mejor fuente |
| `packages/platforms` | Qué hay en cada plataforma, con datos de TMDB |
| `packages/library` | Biblioteca: por ver, historial, calificaciones y listas |
| `addons/cine-abierto` | Add-on de prueba |
| `brand` | Logo, icono y colores |

En una máquina sin tarjeta de video, el video puede verse negro por un fallo del controlador llvmpipe que también afecta a mpv solo. Con `GALLIUM_DRIVER=softpipe` se ve bien, aunque muy lento.
