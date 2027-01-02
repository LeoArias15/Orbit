# Orbit: especificación

Orbit es un Stremio nuevo y con más funciones: buscas algo, Orbit pregunta a los Add-ons que instalaste y lo ves ahí mismo.

**Orbit funciona en Ubuntu y en Windows 10 y 11.** La computadora de Fabian, donde se prueba, tiene Ubuntu y una pantalla de 1366x768.

Cada punto lleva su estado: **Aprobado** por Fabian, **Decisión técnica** tomada durante la implementación, o **Pendiente**.

## Alcance

### Fase 1: que reproduzca

| Tarea | Se da por buena cuando |
| --- | --- |
| Aplicación de escritorio | Se instala en Ubuntu y abre una ventana con el icono de Orbit. |
| Motor de reproducción | Reproduce un video con pausa, avance, volumen, pista de audio, subtítulos y pantalla completa. |
| Instalar un Add-on | Se pega un enlace con formato de Stremio, se ve qué es y se instala. Sigue ahí al reabrir Orbit. |
| Ver el catálogo | Aparecen sus títulos, su ficha y, en las series, sus episodios. |
| Elegir y ver | Se elige una fuente con enlace directo y se reproduce dentro de Orbit. |
| Errores | Un Add-on caído o un video roto muestra un mensaje claro y no afecta a los demás. |

**La fase termina cuando Fabian instala un Add-on en su computadora y ve una película completa dentro de Orbit.**

### Fase 2: tu Orbit

| Tarea | Se da por buena cuando |
| --- | --- |
| Búsqueda | Una sola búsqueda pregunta a todos los Add-ons que la admiten. |
| Biblioteca | Se guardan títulos y listas, y siguen ahí al reabrir. |
| Historial | Una película a medias continúa donde se quedó. |
| Calificaciones | Se califica un título y se puede cambiar después. |
| Mejor fuente automática | Orbit elige según la pantalla, lo que el equipo decodifica, el idioma y la calidad, y explica por qué. |
| Solo fuentes que abren | Orbit comprueba los enlaces antes de ofrecerlos y, si uno falla al reproducirlo, sigue con otro. |
| Saber qué se puede ver | Buscar dice qué títulos se pueden ver y permite quedarse solo con esos. |
| Diseño propio | Las pantallas siguen los bocetos aprobados. |

### Fuera de estas fases

- **Pegar un magnet o abrir un `.torrent` propio.** Los torrents que traen los Add-ons se reproducen si P2P está activado; las obras con autor y licencia comprobados se señalan como tales. Ver [P2P.md](P2P.md).
- Videos de YouTube y enlaces que abren otra página.
- Cuenta, sincronización con Trakt, Jellyfin y Plex (fase 3).
- Formato propio de Add-ons y catálogo oficial (fase 4).
- Cualquier otro dispositivo: otros sistemas, teléfono, navegador o tele.

#### Cómo elige la fuente

**Aprobado** que Orbit elija según el equipo, el idioma y la calidad. Las reglas concretas son **decisión técnica** y se pueden cambiar. Descarta en este orden:

1. **Que se vea bien aquí.** Van al final las que trabarían la computadora, las que saldrían con otros colores (Dolby Vision sin HDR10) y las grabadas en el cine.
2. **El idioma.** Primero audio en el idioma elegido, luego subtítulos, luego las que dicen traer varios idiomas.
3. **La calidad que la pantalla aprovecha.** En una de 1366x768 es 1080p: 720p se ve casi igual y 4K solo gasta datos.
4. **El orden del Add-on**, si todo lo demás empata.

Los Add-ons describen sus fuentes con texto libre, así que Orbit lee lo que dicen de sí mismas. Si una miente o no dice nada, puede equivocarse: por eso la ficha explica el motivo y deja cambiarla a mano.

Al reproducir, el audio y los subtítulos salen en ese idioma si existen.

#### Cómo comprueba las fuentes

**Aprobado** que Orbit deje de mostrar fuentes que no puede usar. Las reglas concretas son **decisión técnica**:

- Abre el principio de cada enlace, de la mejor fuente a la peor, hasta reunir 4 que sirvan o haber abierto 12. Si quedan más, la ficha ofrece seguir.
- Descarta los que no responden, los que piden permiso, los que tienen protección contra copia y los que llevan a una página. No intenta rodear nada.
- No abre direcciones de la red de casa que dé un Add-on de fuera: esas se ofrecen sin comprobar.
- Que un enlace abra no asegura que el video se reproduzca. Si falla, Orbit sigue con la siguiente fuente desde el mismo minuto, hasta 3 intentos seguidos. Un video que termina más de un minuto antes de su final cuenta como fallo: se cortó la conexión.
- Los motivos quedan en la ficha, dentro de «Fuentes que Orbit dejó fuera».

#### Cómo reconoce una misma película

Un Add-on puede usar sus propios identificadores y no los de IMDb. Orbit las une si comparten identificador de IMDb o, cuando a alguna le falta, si coinciden el nombre y el año, con uno de margen. Solo se hace con películas.

En Buscar, una serie se da por disponible según su primer episodio. Si un Add-on no responde, la tarjeta no afirma nada.

## Límite de contenido

Orbit es un reproductor neutral. No crea, incluye, preconfigura ni promociona Add-ons de contenido sin autorización. El único Add-on que viene con la aplicación es el de prueba, con cine de dominio público y cine abierto, y no se instala solo.

## Cómo está hecho

```
Interfaz (TypeScript + React)
   │  packages/addons: formato de Stremio
   │  órdenes y avisos
Aplicación de escritorio (Tauri 2, Rust)
   │  pide los datos a los Add-ons y dibuja el video
crates/orbit-player: motor de reproducción (Rust sobre libmpv)
crates/orbit-p2p: películas por P2P, en un proceso aparte (Rust)
```

### Decisiones técnicas

**Aplicación de escritorio con Tauri.** Da la interfaz en TypeScript y el motor en Rust que ya estaban aprobados, y usa el navegador que Ubuntu ya trae, así que la instalación es pequeña. Electron pesaría mucho más y dibujar en él un video de libmpv es más difícil.

**Reproducción con libmpv.** Los navegadores no reproducen bien MKV, HEVC, AC3, DTS o subtítulos ASS. libmpv sí, con aceleración de video en Intel, AMD y NVIDIA. Escribir los decodificadores en Rust llevaría años y saldría peor. En Rust está lo nuestro: el control del reproductor, sus límites de seguridad y el dibujo.

**El video se dibuja dentro de la ventana, debajo de la interfaz.** La forma habitual de incrustar mpv (entregarle una ventana) no funciona en Wayland, que es lo que usa Ubuntu. Orbit usa la salida OpenGL de libmpv, que funciona en Wayland y en X11.

**En Windows sí se le entrega una ventana a mpv**, hija de la de Orbit y por debajo de la interfaz. mpv dibuja en ella con Direct3D, que es lo que mejor llevan las tarjetas en Windows, y decodifica por D3D11. El reproductor de Linux no cambia.

**Los datos de los Add-ons los pide Rust, no la interfaz.** Así se limita el tamaño, el tiempo y el tipo de dirección, y un Add-on mal configurado no deja de funcionar por las reglas del navegador.

**Sin servidor por ahora.** Lo aprobado para la plataforma (Fastify, Next.js, PostgreSQL) sirve para cuentas y sincronización, que llegan en la fase 3. Hasta entonces todo se guarda en la computadora y no hay servidor que mantener. El formato de Add-ons vive en un paquete de TypeScript aparte para poder usarlo después en el servidor.

**La biblioteca es un archivo en la computadora** (`library.json`, junto a los demás datos de Orbit). Se escribe aparte y luego se sustituye, para no perderla si se va la luz. Si no se puede leer, Orbit avisa y no la toca. Qué contiene lo decide `packages/library`, que no depende de la aplicación para poder sincronizarla en la fase 3.

**Lo que la tarjeta decodifica se pregunta por VA-API**, lo mismo que usa mpv en Intel y AMD. Si no responde, Orbit cuenta solo con el procesador y evita lo que pase de 1080p.

**El vidrio no usa `backdrop-filter`.** En una prueba con WebKitGTK bajaba los cuadros por segundo a la mitad. Cada panel lleva una copia pequeña y ya desenfocada de la imagen que tiene detrás, que no se recalcula al moverse. Sobre el video no hay desenfoque: el vidrio es ahumado.

**Piezas de la interfaz:** Embla para los carruseles, Base UI para los menús y Lucide para los iconos. Las flechas del teclado las mueve código propio, porque Norigin pide un sistema de foco aparte y aquí basta con el del navegador.

**Del código de Stremio se toman ideas, no se sustituye el motor.** Qué se tomó y con qué licencia está en [CREDITOS.md](CREDITOS.md).

**La clave de TMDB se pone al compilar** y solo la conoce la parte de Rust, que pide los datos. No está en el código ni en su historial. Aun así, quien tenga el instalador podría sacarla: esconderla del todo pide un servidor, que llega con las cuentas. Los datos de TMDB se guardan solo en la memoria, una hora.

**Fuera de Orbit, los enlaces exactos salen de los Add-ons.** TMDB dice en qué plataforma está un título, pero no da el enlace: solo su propia página. Si ningún Add-on lo trae, Orbit abre el buscador de la plataforma y lo dice. Esos enlaces nunca cuentan como fuente.

**Las actualizaciones salen de las versiones publicadas en GitHub.** Orbit pregunta por la última al abrirse y cada 3 horas. No descarga ni instala nada hasta que la persona lo pide, y espera su clic para reiniciar.

- El instalador va firmado (minisign, con `tauri signer`). La llave pública está en `apps/desktop/src-tauri/actualizaciones.pub`. La privada está en la computadora de Fabian y en el secreto `TAURI_SIGNING_PRIVATE_KEY` de GitHub, que solo firma lo que ya está en `main`.
- Orbit comprueba la firma y que el paquete sea la versión anunciada antes de pedir permiso al sistema. La contraseña la pide Ubuntu con `pkexec`: Orbit no la ve.
- En Windows, el instalador es para una sola persona y no pide permisos de administrador. Orbit comprueba la firma y la versión, lo abre y se cierra para que lo sustituya. No lleva certificado de Microsoft, así que la primera vez Windows avisa de que no conoce al autor.
- En Windows, una versión que todavía no tiene instalador de Windows no se ofrece ni da error.
- Cada versión publicada lleva dos archivos por sistema; en Ubuntu, `Orbit_X_amd64.deb` y `Orbit_X_amd64.deb.sig`, y en Windows `Orbit_X_x64-setup.exe` y `Orbit_X_x64-setup.exe.sig`. Sin el segundo, Orbit no la ofrece.
- Sin la llave privada, las copias instaladas no aceptan más actualizaciones: habría que instalar a mano una versión con una llave nueva.

### Seguridad

- De un Add-on solo se aceptan datos, nunca código.
- Los videos y subtítulos solo pueden ser direcciones `http` o `https`: un Add-on no puede abrir archivos de la computadora.
- Hacia el navegador solo salen direcciones `https`: ni archivos, ni magnets, ni otros programas.
- libmpv arranca sin configuración del usuario, sin scripts y sin programas externos.
- La interfaz solo puede llamar a las órdenes que Orbit define.

## Pendiente

- Licencia del proyecto. libmpv es GPL o LGPL según cómo se compile (la de Ubuntu es GPL), y eso cuenta al elegir.
- Un catálogo P2P firmado que se actualice sin publicar otra versión: ver [P2P.md](P2P.md).
