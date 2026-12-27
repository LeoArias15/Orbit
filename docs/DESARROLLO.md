# Desarrollo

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

`python3 scripts/fluidez/medir.py` abre el Orbit instalado con datos de prueba, lo recorre solo y dice si algo se traba. Con `--orbit` mide otra copia, para comparar antes y después.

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
