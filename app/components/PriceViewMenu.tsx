import { useEffect, useRef, useState } from "react";
import { useLocation, useRouteLoaderData, useSubmit } from "react-router";
import type { PriceView } from "../domain/pro";
import { useT } from "../i18n/react";
import { useCloseOffscreen } from "./useCloseOffscreen";

type AppLoader = typeof import("../routes/app").loader;

/**
 * Prix affichés : HTVA, pro (statut de l'architecte) ou TVAC. Un réglage de
 * l'appareil, sans effet sur les devis ni les PDF. Un menu déroulant posé là
 * où les prix se lisent (catalogue, fiche, sélection, catalogue du devis) :
 * il quitte le menu du compte, où il n'avait pas sa place (Cyril, 07/12/2026).
 * Pas de formulaire : le menu se pose aussi à l'intérieur d'un formulaire
 * (fiche produit), et un formulaire dans un autre n'est pas permis.
 */
export function PriceViewMenu({
  className = "",
  inQuote = false,
  returnTo,
}: {
  className?: string;
  /** Catalogue du devis : les lignes restent en prix public HTVA (constat 17). */
  inQuote?: boolean;
  returnTo?: () => string;
}) {
  const { t } = useT();
  const data = useRouteLoaderData<AppLoader>("routes/app");
  const { pathname, search } = useLocation();
  const submit = useSubmit();
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  useCloseOffscreen(menu, open);
  useEffect(() => {
    const trigger = menu.current;
    const page = trigger?.closest("main");
    const panel = trigger?.querySelector(".price-view-list");
    if (!open || !panel || !page) return;
    // Seules les commandes sous la liste perdent leur cible tactile.
    const controls = page.querySelectorAll<HTMLElement>(
      ".catalogue-shelves > :not([inert]), .catalogue-filters > :not([inert]), .product-values > :not([inert])",
    );
    const cover = () => {
      const box = panel.getBoundingClientRect();
      for (const control of controls) {
        const target = control.querySelector(':scope > input[type="checkbox"]') ?? control;
        const rect = target.getBoundingClientRect();
        // Une bande de 24 px suffit pour atteindre une cible (WCAG 2.5.8).
        const visible = Math.max(box.left - rect.left, rect.right - box.right,
          box.top - rect.top, rect.bottom - box.bottom);
        control.inert = visible < 24 && rect.left < box.right && rect.right > box.left &&
          rect.top < box.bottom && rect.bottom > box.top;
      }
    };
    cover();
    window.addEventListener("resize", cover);
    return () => {
      window.removeEventListener("resize", cover);
      controls.forEach((element) => { element.inert = false; });
    };
  }, [open]);
  if (!data?.canQuote) return null;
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
    if (menu.current) menu.current.open = false;
    submit(
      { ...fields, next: returnTo?.() ?? pathname + search },
      // Un tarif est un réglage de la page. Un seul retour doit suffire
      // pour retrouver la carte, même après plusieurs changements de prix.
      { method: "post", action, replace: true, preventScrollReset: true },
    );
  };
  return (
    <div className={`price-view ${className}`.trim()}>
      <details
        ref={menu}
        className="action-menu price-view-menu"
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary>
          <span className="price-view-label">{t("Prix affichés")}</span>
          <span className="price-view-current">
            <span>{chosen.label}</span>
            {choices.map((c) => (
              <span key={c.value} aria-hidden="true">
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
      {inQuote && (
        <small className="price-view-note" aria-hidden={current === "htva"}>{t("Le devis reste en prix public HTVA.")}</small>
      )}
    </div>
  );
}
