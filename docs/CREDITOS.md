# Créditos

## Stremio

Orbit entiende el formato de Add-ons de Stremio. Del código que Stremio publica con licencia MIT se tomaron estas ideas, escritas de nuevo para Orbit:

| Qué hace Orbit | De dónde viene |
| --- | --- |
| Si un video «termina» más de un minuto antes de su final, lo trata como una conexión cortada. | `@stremio/stremio-video` 0.5.0, `ShellVideo.js` |
| Tamaño, retraso y altura de los subtítulos con los ajustes de mpv. | `@stremio/stremio-video` 0.5.0, `ShellVideo.js` |
| Dice al Add-on de subtítulos qué archivo se está viendo (`videoHash`, `videoSize` y `filename`). | `stremio-addon-sdk` 1.6.10, documentación del recurso `subtitles` |

No se usa nada de `stremio-web`, que es GPL-2.0, ni la parte de Stremio que reproduce torrents.

## Interfaz

| Pieza | Para qué | Licencia |
| --- | --- | --- |
| [Embla Carousel](https://github.com/davidjerleke/embla-carousel) | Carruseles | MIT |
| [embla-carousel-wheel-gestures](https://github.com/xiel/embla-carousel-wheel-gestures) | Carruseles con el panel táctil | MIT |
| [Base UI](https://github.com/mui/base-ui) | Menús y listas desplegables | MIT |
| [Lucide](https://github.com/lucide-icons/lucide) | Iconos | ISC |
| [fflate](https://github.com/101arrowz/fflate) | Abre el .zip de Letterboxd | MIT |
| Outfit y Figtree | Letra | SIL OFL 1.1 |

## Datos de plataformas

Este producto usa la API de TMDB, pero TMDB no lo avala ni lo certifica. La disponibilidad en cada plataforma viene de [JustWatch](https://www.justwatch.com), a través de [TMDB](https://www.themoviedb.org). Orbit muestra este crédito y el logo de TMDB en la página de cada plataforma.

Los nombres de las plataformas son marcas de sus dueños. Orbit los escribe con texto y no usa sus logos.

## Entradas de los episodios

Los tiempos de «Saltar intro» los marca la gente en [IntroDB](https://introdb.app) y [SkipDB](https://skipdb.tv), que los publican con la licencia [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Orbit pregunta por un episodio cuando se reproduce y no guarda ni publica copias.

## Controles del sistema

[mpris-server](https://github.com/SeaDve/mpris-server), con licencia MPL 2.0, comunica a Orbit con el escritorio de Ubuntu. En Windows se usa [windows-rs](https://github.com/microsoft/windows-rs), con licencia MIT o Apache 2.0.

## Enviar a la tele

[mdns-sd](https://github.com/keepsimple1/mdns-sd), con licencia MIT o Apache 2.0, encuentra las teles de la red. La conversación con el Chromecast está escrita para Orbit. Chromecast y Google TV son marcas de Google.

## P2P

| Pieza | Para qué | Licencia |
| --- | --- | --- |
| [librqbit](https://github.com/ikatson/rqbit) | Descarga por BitTorrent | Apache 2.0 |
| [rust-landlock](https://github.com/landlock-lsm/rust-landlock) | Aísla el proceso | MIT o Apache 2.0 |

Las películas del catálogo y sus autores están en [P2P.md](P2P.md).

## Reproducción

El video lo reproduce [libmpv](https://mpv.io), que es GPL o LGPL según cómo se compile. En Ubuntu, Orbit usa la del sistema, que se instala aparte.

En Windows, el instalador lleva dentro dos archivos ajenos, sin cambios:

| Archivo | De dónde viene | Licencia |
| --- | --- | --- |
| `libmpv-2.dll` | [mpv-winbuild-cmake](https://github.com/shinchiro/mpv-winbuild-cmake), que compila [mpv](https://github.com/mpv-player/mpv) con FFmpeg y sus demás piezas, y publica cómo hacerlo | GPL |
| `vulkan-1.dll` | [Cargador de Vulkan](https://github.com/KhronosGroup/Vulkan-Loader), de [LunarG](https://vulkan.lunarg.com) | Apache 2.0, en `VulkanRT-License.txt` |

La versión exacta de cada uno está en `apps/desktop/src-tauri/windows/libmpv.sh`.

## Licencias

Orbit es GPL-3.0 o posterior. El 27 de diciembre de 2026 se revisó la licencia que declara cada dependencia que se compila en Linux: son MIT, Apache 2.0, BSD, ISC, Zlib, Unicode, MPL 2.0, LGPL 2.1 y OFL, todas compatibles con la GPL 3. Cada una conserva la suya. Para repetir la revisión: `cargo metadata` y `pnpm licenses list --prod`.
