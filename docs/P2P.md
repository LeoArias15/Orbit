# Películas por P2P

Orbit reproduce torrents **solo de obras con autor y licencia comprobados**. Viene apagado y se enciende en Add-ons, después de un aviso.

## La regla

- Un torrent se reproduce si su hash exacto está en el catálogo de `crates/orbit-p2p/catalogo`. El hash identifica el contenido: otro archivo tendría otro hash.
- Que un Add-on diga que su contenido tiene licencia no basta. Los torrents de cualquier Add-on que no estén en el catálogo, incluidos los de Torrentio, no se abren, y Orbit dice por qué.
- No hay ajuste, modo de desarrollo ni botón que se la salte, ni forma de abrir un enlace magnet o un archivo `.torrent`.

La regla vive en el módulo de Rust, no en la interfaz. El módulo recibe un hash, lo busca en el catálogo que lleva dentro y usa su propio `.torrent`. Si no lo encuentra, no abre ninguna conexión. Las pruebas de `engine.rs` y `tests/process.rs` lo comprueban.

## Cómo funciona

```
Interfaz ── hash ──> Orbit ── proceso aparte ──> crates/orbit-p2p
                                                    │ catálogo → descarga en orden
Reproductor de siempre <── http://127.0.0.1:… ──────┘
```

El reproductor recibe un enlace HTTP, igual que con las demás fuentes, y no cambió. La descarga la hace [librqbit](https://github.com/ikatson/rqbit), que revisa cada parte contra el torrent y desecha la que no coincide.

| Límite | Valor |
| --- | --- |
| Subida | 200 KB por segundo. Se puede elegir entre 50 KB y 1 MB. |
| Personas conectadas a la vez | 40. Orbit solo se conecta hacia fuera. |
| Espacio | 2 GB. Se puede elegir entre 500 MB y 5 GB. Una película más grande no se abre. |
| Espera | Si en 60 segundos nadie comparte la película, Orbit lo dice y prueba otra fuente. |
| Archivos | Solo el video que indica el catálogo. Los subtítulos llegan por el Add-on. |

- **Proceso aislado.** No puede leer los archivos de la persona y solo escribe en su carpeta temporal (Landlock, solo en Linux; en Windows va en un proceso aparte, sin este aislamiento de archivos). Se cierra al salir del video, al cambiar de fuente, al apagar P2P o si Orbit se cae.
- **Lo descargado se borra** al salir del video y, si hubo un apagón, al volver a abrir Orbit. Volver a ver la película la descarga otra vez. Junto al video quedan trozos de los archivos vecinos del torrent, porque comparten partes con él; no se abren.
- **La dirección local** cambia cada vez, es secreta y solo funciona dentro de la computadora.
- **Los enlaces directos van antes** si no se traban, porque no enseñan la dirección de internet a otras personas.
- Orbit no busca a nadie hasta que se da a Ver. Por eso la ficha no sabe si alguien comparte la película.

## Lo que hay que saber antes de activarlo

- Las demás personas que comparten la película ven tu dirección de internet.
- Mientras la ves también subes partes de ella, o sea que la distribuyes. Por eso la licencia tiene que permitir compartirla.

## El catálogo

Cada obra son dos archivos con el mismo nombre: la ficha `.json` y el `.torrent`. Todos los datos de la ficha son obligatorios. Al arrancar, el módulo comprueba que el hash, el archivo y el tamaño de la ficha sean los del `.torrent`; si no coinciden, la obra queda fuera.

| Obra | Autor | Licencia | Dónde se comprobó |
| --- | --- | --- | --- |
| Big Buck Bunny | Blender Foundation | CC BY 3.0 | <https://peach.blender.org/about/> |
| Cosmos Laundromat | Blender Foundation | CC BY 4.0 | Créditos finales de la película y <https://gooseberry.blender.org/about/> |
| Sintel | Blender Foundation | CC BY 3.0 | <https://durian.blender.org/sharing/> |
| Tears of Steel | Blender Foundation | CC BY 3.0 | <https://mango.blender.org/about/> |

Los cuatro torrents los publica [WebTorrent](https://webtorrent.io/free-torrents). El 26 de diciembre de 2026 se descargó cada video y se comprobaron todas sus partes contra el torrent.

Las películas que son de dominio público solo en Estados Unidos, como La noche de los muertos vivientes, no están: en otros países pueden seguir protegidas, y por P2P también se distribuyen.

### Aceptar a alguien nuevo que publica

1. **Quién es.** Tiene que publicar el torrent en un sitio propio y reconocible. Si no es el autor, la licencia debe permitir que otros compartan la obra.
2. **La licencia, en la página del autor.** No vale lo que diga el Add-on, el propio torrent o una página de terceros. Se aceptan CC0, CC BY y CC BY-SA. Añadir otra exige cambiar el código (`License`) y revisarlo.
3. **El contenido.** Se descarga la película, se comprueban sus partes contra el torrent y se mira que sea esa obra, con sus créditos.
4. **La ficha.** Se añaden los dos archivos y el nombre a la lista de `catalogue.rs`. `cargo test -p orbit-p2p` revisa que cuadren.
5. **Revisión.** Entra con una petición de cambios que enlaza la prueba de la licencia.

### Retirar una obra o un catálogo

Se retira si el autor lo pide, si la licencia resulta falsa o si la prueba desaparece y no se puede confirmar.

1. Se borran sus dos archivos y su nombre de la lista de `catalogue.rs`. Para retirar a alguien que publica, se hace con todas sus obras.
2. Se publica una versión nueva de Orbit con el motivo en las notas.

Con el catálogo dentro de la aplicación, la retirada llega a cada persona cuando actualiza. Antes de abrir Orbit a la comunidad hace falta un catálogo firmado que se actualice solo, para que llegue a todos el mismo día.
