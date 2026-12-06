import { createContext, useContext } from "react";

/** Jeton aléatoire de la réponse, porté par les scripts de la page (constat 98). */
export const NonceContext = createContext<string | undefined>(undefined);
export const useNonce = () => useContext(NonceContext);
