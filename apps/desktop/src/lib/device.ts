/** Orbit para la tele: la misma interfaz, con control remoto y otro reproductor. */
export const ON_TV = import.meta.env.MODE === "tv";

/** En la tele, el teclado tapa media pantalla: sale al pulsar OK, no al pasar por el campo. */
export const TEXT_FIELD = ON_TV ? ({ inputMode: "none" } as const) : {};
