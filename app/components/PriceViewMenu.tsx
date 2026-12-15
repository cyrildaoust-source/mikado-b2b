import { useRef } from "react";
import { useLocation, useRouteLoaderData, useSubmit } from "react-router";
import type { PriceView, ProPricing } from "../domain/pro";
import { useT } from "../i18n/react";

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
  const { t } = useT();
  const data = useRouteLoaderData("routes/app") as AppData;
  const { pathname, search } = useLocation();
  const submit = useSubmit();
  const menu = useRef<HTMLDetailsElement>(null);
  if (!data || data.embedded || data.presentation || !data.canQuote) return null;
  const pro = data.pro ?? null;
  const view = data.view ?? "htva";
  const current = !pro && view === "pro" ? "htva" : view;
  const choices: { value: PriceView; label: string; hint: string }[] = [
    { value: "htva", label: t("Prix public HTVA"), hint: t("Tarif boutique, hors TVA") },
    ...(pro
      ? [
          {
            value: "pro" as const,
            label: t("Votre prix pro HTVA"),
            hint:
              pro.discount === null
                ? t("Statut à confirmer par Mikado Pro")
                : t("{name} · {discount} % de remise", { name: pro.className ?? "", discount: pro.discount }),
          },
        ]
      : []),
    { value: "tvac", label: t("Prix public TVAC"), hint: t("TVA de 21 % comprise") },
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
          <span className="price-view-kicker">{t("Prix affichés")}</span>
          {/* Les autres libellés, invisibles sous le choix, gardent la
              largeur du bouton : changer de prix ne fait plus passer
              l'en-tête sur deux lignes (14/12/2026). */}
          <span className="price-view-current">
            <span>{chosen.label}</span>
            {choices.map((c) => (
              <span key={c.value} className="price-view-ghost" aria-hidden="true" style={{ visibility: "hidden" }}>
                {c.label}
              </span>
            ))}
          </span>
        </summary>
        <div className="price-view-list" role="group" aria-label={t("Prix affichés")}>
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
        </div>
      </details>
    </div>
  );
}
