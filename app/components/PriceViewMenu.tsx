import { useRef } from "react";
import { useLocation, useRouteLoaderData, useSubmit } from "react-router";
import type { PriceView, ProPricing } from "../domain/pro";

type AppData =
  | {
      pro?: ProPricing | null;
      view?: PriceView;
      canQuote?: boolean;
      embedded?: boolean;
      presentation?: boolean;
    }
  | undefined;

/**
 * Prix affichés : HTVA, pro (statut de l'architecte) ou TVAC. Un réglage de
 * l'appareil, sans effet sur les devis ni les PDF. Un menu déroulant posé là
 * où les prix se lisent (catalogue, fiche, sélection, catalogue du devis) :
 * il quitte le menu du compte, où il n'avait pas sa place (Cyril, 07/12/2026).
 * Pas de formulaire : le menu se pose aussi à l'intérieur d'un formulaire
 * (fiche produit), et un formulaire dans un autre n'est pas permis.
 */
export function PriceViewMenu({ className = "" }: { className?: string }) {
  const data = useRouteLoaderData("routes/app") as AppData;
  const { pathname, search } = useLocation();
  const submit = useSubmit();
  const menu = useRef<HTMLDetailsElement>(null);
  if (!data || data.embedded || data.presentation || !data.canQuote) return null;
  const pro = data.pro ?? null;
  const view = data.view ?? "htva";
  const current = !pro && view === "pro" ? "htva" : view;
  const choices: { value: PriceView; label: string; hint: string }[] = [
    { value: "htva", label: "Prix public HTVA", hint: "Tarif boutique, hors TVA" },
    ...(pro
      ? [
          {
            value: "pro" as const,
            label: "Votre prix pro HTVA",
            hint:
              pro.discount === null
                ? "Statut à confirmer par Mikado Deco"
                : `${pro.className} · ${pro.discount} % de remise`,
          },
        ]
      : []),
    { value: "tvac", label: "Prix public TVAC", hint: "TVA de 21 % comprise" },
  ];
  const chosen = choices.find((c) => c.value === current) ?? choices[0];
  const send = (fields: Record<string, string>, action: string) => {
    // Le choix fait, le menu se referme.
    if (menu.current) menu.current.open = false;
    submit(
      { ...fields, next: pathname + search },
      { method: "post", action, preventScrollReset: true },
    );
  };
  return (
    <div className={`price-view ${className}`.trim()}>
      <details ref={menu} className="action-menu price-view-menu">
        <summary>
          <span className="price-view-kicker">Prix affichés</span>
          <span className="price-view-current">{chosen.label}</span>
        </summary>
        <div className="price-view-list" role="group" aria-label="Prix affichés">
          {choices.map((c) => (
            <button
              key={c.value}
              type="button"
              aria-pressed={current === c.value}
              onClick={() => send({ view: c.value }, "/app/prix-pro")}
            >
              <span>{c.label}</span>
              <small>{c.hint}</small>
            </button>
          ))}
          {/* Constat 13 : devant un client, tout masquer d'un coup. */}
          <button
            type="button"
            className="price-view-presentation"
            onClick={() => send({ mode: "on" }, "/app/presentation")}
          >
            <span>Mode présentation</span>
            <small>Prix publics seulement</small>
          </button>
        </div>
      </details>
    </div>
  );
}
