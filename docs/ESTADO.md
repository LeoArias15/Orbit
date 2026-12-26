# Estado de Orbit

26 de diciembre de 2026, versión 0.3.0. Fase 2 en curso.

## Qué funciona hoy

- Los Add-ons de información con formato de Stremio, como Cinemeta: catálogos, búsqueda y fichas.
- Las fuentes con enlace directo por HTTP que estén abiertas: archivos de video, HLS y DASH.
- Los subtítulos que ofrecen los Add-ons.
- El Add-on de prueba, Cine abierto, con películas de dominio público y cine abierto.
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

Aparte de ese acuerdo, Claude, que escribe el código, ha dicho que no construirá la reproducción de Torrentio.

## Para cerrar la fase 2

- Que Fabian pruebe la 0.3.0 con sus Add-ons.
- Confirmar en su computadora que el video se ve fluido y que la pantalla no se apaga.
- El diseño nuevo de las pantallas: Fabian pidió acercarlo a Apple TV y se están rehaciendo los bocetos.

Después toca la evaluación que pidió Fabian. No hay otra línea de desarrollo abierta.
