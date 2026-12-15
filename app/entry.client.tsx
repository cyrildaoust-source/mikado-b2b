import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";
import { asLang, loadDictionary } from "./i18n/core";

// Point d'entrée du navigateur, celui de React Router, avec une étape de plus
// (14/12/2026) : le dictionnaire de la langue de la page est chargé avant
// l'affichage, pour que l'écran hydraté parle la langue rendue par le serveur.
// En français, rien à charger.
const lang = asLang(document.documentElement.lang.slice(0, 2));
loadDictionary(lang)
  .catch(() => {})
  .then(() => {
    startTransition(() => {
      hydrateRoot(
        document,
        <StrictMode>
          <HydratedRouter />
        </StrictMode>,
      );
    });
  });
