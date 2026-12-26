# Estado de Orbit

26 de diciembre de 2026, versión 0.4.1. Fase 2 en curso.

## Qué funciona hoy

- Los Add-ons de información con formato de Stremio, como Cinemeta: catálogos, búsqueda y fichas.
- Las fuentes con enlace directo por HTTP que estén abiertas: archivos de video, HLS y DASH.
- Los subtítulos que ofrecen los Add-ons, con su tamaño y su retraso ajustables durante el video.
- Cambiar de fuente sin salir del video. Si la conexión se corta antes del final, Orbit sigue con otra.
- El Add-on de prueba, Cine abierto, con películas de dominio público y cine abierto.
- El diseño de vidrio y carruseles, con ratón o con las flechas del teclado. A Fabian le gustó. Los destacados de Inicio cambian solos cada 8 segundos y se detienen mientras se usan.
- Biblioteca, historial, calificaciones y listas, guardados en la computadora.

## Qué no se reproduce

- Las fuentes BitTorrent, y por tanto las de Torrentio.
- Los videos de YouTube y los enlaces que abren otra página, como los de WatchHub.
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

Aparte de ese acuerdo, Claude, que escribe el código, ha dicho que no construirá la reproducción de Torrentio.

## Para cerrar la fase 2

- Que Fabian pruebe la 0.4.1 con sus Add-ons.
- Confirmar en su computadora que el video se ve fluido y que la pantalla no se apaga.

Después toca la evaluación que pidió Fabian. No hay otra línea de desarrollo abierta.
