import { errorMessage } from "@orbit/addons";
import { translateError } from "./i18n";

/** Lo que falló, en el idioma de la interfaz. */
export const errorText = (reason: unknown) => translateError(errorMessage(reason));
