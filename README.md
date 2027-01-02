<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/orbit-wordmark-dark.svg">
    <img src="brand/orbit-wordmark-light.svg" alt="Orbit" width="280">
  </picture>
</p>

<p align="center"><strong>Everything connected.</strong><br>Películas y series de tus Add-ons, en un solo lugar y con tu biblioteca.</p>

![Inicio de Orbit, con una película destacada y la fila de plataformas](docs/capturas/inicio.webp)

Orbit es una aplicación para Ubuntu, con una versión para Android TV. Buscas algo, Orbit pregunta a los Add-ons que instalaste, elige la mejor fuente para tu computadora y la reproduce ahí mismo. También puedes describir lo que quieres, como «carros en Tokio». Entiende los Add-ons con formato de Stremio.

## Qué hace

- **Elige por ti.** Comprueba que cada fuente abra antes de ofrecerla, y prefiere la que mejor va con tu pantalla, tu computadora y tu idioma. Si una falla, sigue con otra.
- **A tu gusto.** Subtítulos, saltos, siguiente capítulo y avisos se escogen en Ajustes.
- **En tu idioma.** Español, inglés o portugués, a elegir en Ajustes.
- **Siguiente capítulo solo.** Al terminar un episodio, el punto azul da una vuelta y empieza el que sigue.
- **Saltar intro.** En los episodios donde alguien ya marcó la entrada.
- **Controles de Ubuntu.** Pausa, adelanta y pasa de capítulo con las teclas multimedia, los audífonos o el panel del sistema.
- **¿Qué veo hoy?** Le dices cuánto tiempo tienes y de qué humor estás, y te propone tres títulos según tus calificaciones.
- **Calendario.** Sigue una serie y Orbit te avisa cuando sale un episodio nuevo, también si está cerrado.
- **Tu biblioteca.** Por ver, historial, calificaciones, listas y el resumen de tu año. Todo se guarda en tu computadora. Puedes traer lo que tenías en Letterboxd.
- **Plataformas.** Qué hay en Netflix, Prime Video, Disney+ y otras en tu país, con un botón para abrirlo en tu navegador.

| | |
| --- | --- |
| ![Ficha de una serie, teñida con los colores de su portada](docs/capturas/ficha.webp) | ![¿Qué veo hoy? con tres propuestas](docs/capturas/que-veo-hoy.webp) |
| ![Calendario con los episodios del mes](docs/capturas/calendario.webp) | ![Resumen del año, con horas, meses y géneros](docs/capturas/tu-ano.webp) |

Las capturas son de la aplicación real con datos de muestra. Las portadas se dibujaron para ellas.

## Instalar

1. Descarga el archivo `.deb` de la [última versión](https://github.com/LeoArias15/Orbit/releases/latest).
2. Ábrelo desde la terminal, en la carpeta donde lo guardaste:

```bash
sudo apt install ./Orbit_*_amd64.deb
```

### En Android TV

1. Instala **Downloader** desde la tienda de la tele y dale permiso para instalar apps desconocidas.
2. Escribe en Downloader `github.com/LeoArias15/Orbit/releases/download/tv-v0.1.2/Orbit-TV.apk`. Después, Orbit se actualiza desde la propia app.

La tele guarda su propia biblioteca y sus propios Add-ons. Ya trae tres, que puedes quitar: Cinemeta, OpenSubtitles v3 y Cine abierto. Lo que cambia frente a la de escritorio está en [docs/TELE.md](docs/TELE.md).

## Actualizar

Orbit busca versiones nuevas y te avisa en la barra de arriba. Con «Actualizar» se instala sola: tu sistema te pide la contraseña y luego reinicias Orbit. Si tienes una versión anterior a la 0.9.0, instala la nueva una vez con los pasos de arriba.

## Agregar Add-ons

Orbit no trae películas ni series: las muestran y ofrecen los Add-ons que tú instales.

1. Entra en **Add-ons**.
2. Pega el enlace del Add-on, que termina en `manifest.json`, y pulsa **Instalar**.

Para probar sin buscar ninguno, elige **Usa el Add-on de prueba**: trae películas de dominio público y de cine abierto.

Cualquiera puede crear Add-ons, publicarlos e instalarlos. Cada uno es de su autor, que elige su licencia y responde por lo que ofrece.

## Qué se reproduce y qué no

| Se ve en Orbit | No se ve en Orbit |
| --- | --- |
| Enlaces directos a archivos de video, HLS y DASH | Netflix y las demás plataformas: se abren en tu navegador |
| Películas por P2P con autor y licencia comprobados, si lo activas ([cómo funciona](docs/P2P.md)) | Cualquier otro torrent |
| Subtítulos de la fuente y de tus Add-ons | YouTube, y lo que pide una cuenta o tiene protección contra copia |

El detalle está en [docs/ESTADO.md](docs/ESTADO.md).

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

Orbit está hecho con Rust, Tauri, React y libmpv. Cómo compilarlo y qué hay en cada carpeta: [docs/DESARROLLO.md](docs/DESARROLLO.md). El plan y las decisiones: [docs/ESPECIFICACION.md](docs/ESPECIFICACION.md).

## Créditos

Este producto usa la API de TMDB, pero TMDB no lo avala ni lo certifica. La disponibilidad en cada plataforma viene de [JustWatch](https://www.justwatch.com), a través de [TMDB](https://www.themoviedb.org). Los demás proyectos que Orbit usa están en [docs/CREDITOS.md](docs/CREDITOS.md).

## Licencia

Orbit es software libre. Copyright © 2026 LeoArias15.

Puedes usarlo, estudiarlo, modificarlo y compartirlo según la [GNU General Public License](LICENSE), versión 3 o cualquier versión posterior. Se entrega sin ninguna garantía.

El nombre Orbit y su logo no son parte de esa licencia: una versión modificada debe usar otros. Los Add-ons tampoco: cada autor elige la suya.
