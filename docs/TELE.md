# Orbit para la tele

Es la misma interfaz de la app de escritorio, compilada para Android TV y Google TV, con otro reproductor. Está en `apps/tv`.

## Cómo se maneja

Sigue las [guías de Google para tele](https://developer.android.com/training/tv/playback/controls) y lo que hacen Netflix y HBO Max.

- Siempre hay algo enfocado y se llega a todo con las flechas. Atrás vuelve, y desde Inicio sale sin preguntar.
- En el video, izquierda y derecha lo mueven, OK lo pausa, y arriba o abajo enseñan los controles sin pausar. La barra va en su propia fila; los botones de audio y subtítulos, debajo.
- El banner de Inicio cambia solo aunque tenga el foco, menos justo después de pulsar una tecla o al elegir en las miniaturas.
- Buscar trae su teclado, que ocupa un lado. «Hablar» usa el dictado de la tele, y «Usar el celular» abre el teclado de Android, que es el que se conecta con el del teléfono.
- OK en un episodio lo reproduce. «Ver todo» es la última tarjeta de la fila.

## Cómo está hecha

| Pieza | Qué es |
| --- | --- |
| La interfaz | `apps/desktop`, compilada con `pnpm build:tv`. Lo propio de la tele está en `src/tv` y detrás de `ON_TV` |
| La ventana | Una actividad de Android con el video abajo, los subtítulos encima y la interfaz arriba, en un WebView transparente |
| El reproductor | ExoPlayer (Media3), con FFmpeg para el sonido que la tele no entienda, como DTS |
| Las órdenes | `Bridge.kt` atiende los mismos nombres que registra `src-tauri/src/main.rs` |

No se usó Tauri para Android. El reproductor de escritorio es libmpv dibujado con GTK, así que en la tele había que hacer otro de todas formas, y el resto de la parte nativa es poca.

Pide Android 7 o posterior y un WebView de la versión 105 o posterior, que se actualiza en la tienda de la tele.

## Qué no tiene

- El módulo P2P, los avisos con Orbit cerrado, enviar a otra tele e importar de Letterboxd.
- La biblioteca y los Add-ons de la computadora: cada aparato guarda los suyos. La tele empieza con los de `lib/starterAddons.ts`; cada uno se pone una sola vez, así que quitarlo es definitivo. Ahí no va ninguno con clave de nadie: el APK es público.
- El grosor del contorno de los subtítulos: solo se puede poner o quitar.

## Compilar

Hacen falta Node, pnpm, Java 21 y el SDK de Android.

```bash
cd apps/tv
./gradlew testDebugUnitTest assembleDebug
```

Con `TMDB_API_KEY=…` delante salen las plataformas.

## Publicar

- La versión está en `apps/tv/app/build.gradle.kts` y va aparte de la de escritorio.
- El APK firmado sale de GitHub Actions, del flujo «App para la tele», al llegar los cambios a `main` o a la rama `tele`, que sirve para publicar sin esperar a `main`.
- Un commit en `tele` con `[release]` en el mensaje publica la versión. Las notas son `apps/tv/novedades/X.Y.Z.md`. Ese commit tiene que cambiar algo de `apps/tv` o de la interfaz: si no, el flujo no corre.
- La etiqueta es `tv-vX.Y.Z` y el archivo se llama siempre `Orbit-TV.apk`: así lo busca la app para actualizarse.
- **La release nunca debe quedar como «latest»**: la app de Ubuntu busca sus versiones en la «latest».
- La llave es el secreto `ORBIT_TV_LLAVE`: la llave privada y su certificado, en PEM. Si se pierde, las teles que ya tienen Orbit no aceptan versiones nuevas y hay que desinstalar y perder la biblioteca.

## Verificación de desarrolladores de Google

Google empezó a pedir que las apps vengan de un desarrollador registrado. A finales de 2026 se aplica en Brasil, Indonesia, Singapur y Tailandia, y [solo en celulares y tabletas](https://developer.android.com/developer-verification/guides/faq). En 2027 llega a todo el mundo, y Google no ha dicho cuándo a las teles. Hay una [cuenta gratuita](https://support.google.com/android-developer-console/answer/16561738) para repartir una app hasta en 50 aparatos.
