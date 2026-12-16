import { startTransition, StrictMode } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";
import { NonceContext } from "./lib/nonce";
import { asLang, loadDictionary } from "./i18n/core";

const nonce = document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce;
const lang = asLang(document.documentElement.lang);
loadDictionary(lang)
  .catch(() => {})
  .then(() => {
    startTransition(() => {
      hydrateRoot(
        document,
        <StrictMode>
          <NonceContext.Provider value={nonce}>
            <HydratedRouter />
          </NonceContext.Provider>
        </StrictMode>,
      );
    });
  });
