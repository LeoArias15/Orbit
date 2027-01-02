# Estado de Orbit

27 de diciembre de 2026, versión 0.15.5. Fase 2 cerrada, fase 3 en curso.

## Qué funciona hoy

- Los Add-ons de información con formato de Stremio, como Cinemeta: catálogos, búsqueda y fichas.
- Las fuentes con enlace directo por HTTP que estén abiertas: archivos de video, HLS y DASH.
- Los subtítulos que ofrecen los Add-ons, con su tamaño y su retraso ajustables durante el video. En Ajustes se escogen su idioma, color, contorno y fondo, además del idioma del audio, el siguiente capítulo automático, los segundos de salto y el uso de la tarjeta gráfica.
- En Ajustes se apagan el aviso de capítulos nuevos y el aviso de versiones nuevas.
- También en Ajustes: plataformas que salen en Inicio, «Menos animaciones», copia de la biblioteca en Descargas y restaurarla, borrar el historial, atajos del reproductor y Acerca de.
- Cambiar de fuente sin salir del video. Si la conexión se corta antes del final, Orbit sigue con otra.
- El Add-on de prueba, Cine abierto, con películas de dominio público y cine abierto.
- El diseño de vidrio y carruseles, con ratón o con las flechas del teclado. A Fabian le gustó. El punto azul da una vuelta de 8 segundos a la portada del destacado y al terminar pasa al siguiente. Se detiene mientras se usa.
- Películas por P2P desde los Add-ons, si se activa. Viene apagado. Las obras con autor y licencia comprobados se señalan. Ver [P2P.md](P2P.md).
- Las plataformas en Inicio, cada una con su página de películas y series. Los datos son de TMDB y JustWatch, para el país que escoge la persona. Sirven para descubrir: Netflix y las demás no dejan ver su contenido en otras apps.
- En cada ficha, «Fuera de Orbit»: abre el título en su plataforma y las páginas web que ofrecen los Add-ons.
- La ficha toma los colores de la portada.
- Al terminar un episodio, el punto azul cuenta 10 segundos y empieza el siguiente. En los créditos se puede saltar antes. Los especiales y lo que no se ha estrenado no cuentan.
- «¿Qué veo hoy?»: propone tres títulos según el tiempo, el humor, las calificaciones y el historial. Se decide en la computadora; a TMDB solo se le piden títulos por género y duración.
- Calendario de las series que se siguen, con aviso al abrir Orbit cuando salió un episodio. Las fechas son las de los Add-ons. Con Orbit cerrado avisa el sistema: un temporizador (`orbit-avisos.timer`) pregunta cada 3 horas a los mismos Add-ons. Se enciende al abrir Orbit una vez, y la computadora tiene que estar prendida.
- Tu año: horas, meses, géneros y mejor calificadas, con lo que guarda el historial. Lo visto dos veces cuenta una.
- Las teclas multimedia, los audífonos y el panel de Ubuntu pausan, adelantan y pasan de capítulo.
- «Saltar intro», en los episodios que alguien haya marcado en IntroDB o SkipDB. Orbit les dice qué episodio es y cuánto dura, nada más. Las series que no usan identificadores de IMDb no lo tienen.
- Importar de Letterboxd, en Ajustes: con el .zip que descarga la persona, trae lo visto, lo calificado y lo que está por ver. No cambia lo que ya había en Orbit. Lo visto sin fecha en su diario va al historial, pero no cuenta en «Tu año».
- Enviar a la tele, a un Chromecast o una tele con Google TV de la misma red. La tele abre el enlace por su cuenta y Orbit queda como control remoto. Si la fuente pide cabeceras, es por P2P o lleva subtítulos, el video pasa por la computadora, que tiene que seguir encendida. No se envían las listas HLS o DASH que piden cabeceras ni los subtítulos que vienen dentro del archivo. Probado con un Chromecast simulado; falta probarlo con uno real.
- Ver juntos: abre la película en [Cinito](https://cinito.vercel.app), una página que la muestra en el navegador de esta computadora y se la transmite a otra persona, que solo escribe un código. El video se convierte mientras se ve a H.264 y AAC, hasta 1080p y con los subtítulos dibujados, con el mismo libmpv y sin otro programa. El servidor solo responde en esta computadora y a esa página. Los videos HDR se ven deslavados, porque no se convierten sus colores. Probado en Linux con dos navegadores; falta probarlo en Windows y con una película real.
- Quitar un título de «Seguir viendo» sin borrar su historial.
- Buscar por descripción: «carros en Tokio» da títulos relacionados, aparte de la búsqueda por título. Entiende un vocabulario fijo de temas, lugares, géneros y países (`packages/platforms/src/topics.ts`), que se interpreta en la computadora: a TMDB solo le llegan palabras clave. No entiende tramas ni matices, y depende de cómo la gente etiquetó cada título en TMDB.
- Actualizaciones desde la app: Orbit busca versiones nuevas al abrirse y cada 3 horas, avisa en la barra y las instala con un clic y la contraseña del sistema. La primera que lo trae, la 0.9.0, se instala a mano.
- Biblioteca, historial, calificaciones y listas, guardados en la computadora.
- La interfaz en español, inglés o portugués, a elección en Ajustes, junto con el idioma para ver y el país. Los títulos y sinopsis de TMDB salen en el idioma elegido; lo que escriben los Add-ons, en el suyo. Las traducciones están en apps/desktop/src/lib/i18n. Las novedades de cada versión siguen en español.

## Qué no se reproduce

- Pegar un magnet o abrir un archivo `.torrent` propio, por ahora.
- Los videos de YouTube y los enlaces que abren otra página, como los de WatchHub: esos se abren en el navegador.
- Lo que pide una cuenta o tiene protección contra copia.

En la medición hecha con la versión 0.1.1 en la computadora de Fabian, de 2070 fuentes solo 4 eran enlaces directos, todas de Cine abierto. Desde la 0.3.0 Orbit ya no ofrece las demás, pero no aumenta la cantidad de títulos que se pueden ver: eso depende de los Add-ons instalados.

## Acuerdo de Fabian

Del 26 de diciembre de 2026, en sus palabras:

- «El reproductor HTTP existente no se modifica.»
- «No implementamos BitTorrent todavía.»
- «Torrentio no queda descartado definitivamente, pero tampoco está aprobado para implementación.»
- «Conservamos la posibilidad de incorporar un módulo P2P independiente en el futuro.»
- «No quiero limitar ORBIT exclusivamente al cine libre, aunque tampoco quiero asumir que cualquier fuente externa tiene autorización para distribuir contenido.»
- «Cuando terminemos la fase 2, quiero volver a evaluar el módulo P2P y las integraciones compatibles con el ecosistema de Stremio.»

Después, el mismo día: «constuye a la app con esas modificaciones usa la repo de stremio para construir el reproductor de fuentes». Las modificaciones son el diseño nuevo. Lo que se tomó de Stremio está en [CREDITOS.md](CREDITOS.md); su parte de torrents quedó fuera.

Al cerrar la fase 2, Fabian eligió empezar la fase 3 por el «Módulo P2P autorizado»: «Reproduce torrents solo de fuentes con autor y licencia identificados. No incluye Torrentio.» El reproductor HTTP sigue sin cambios.

## Por comprobar del módulo P2P

- En un sistema con IPv6 desactivado por completo, el módulo no arranca y Orbit lo dice.

## Lo que sigue en la fase 3

Videos propios y Jellyfin, catálogo de cine libre, y cuenta con Trakt. Falta elegir el orden.
